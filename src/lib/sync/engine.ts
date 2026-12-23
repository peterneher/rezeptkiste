// Abgleich einer Sammlung mit ihrem Repo (Drei-Wege: letzter gemeinsamer Stand / Gerät / Repo)
import type { Collection, Plan, Recipe, ShoppingItem } from '../model.ts'
import { slugify } from '../model.ts'
import { collectionToYaml, FormatError, markdownToRecipe, recipeToMarkdown, uniqueName, yamlToCollection } from '../format.ts'
import { ConflictError, gitBlobSha, type Change, type RepoBackend } from './backend.ts'
import {
  COLLECTION_PATH, IMAGE_RE, imagePath, isEmptyShopping, isMainImage, PANTRY_PATH, pantryToText, parsePantry, parsePlanFile,
  parseShopping, PLAN_RE, planToFiles, RECIPE_RE, recipeFolder, recipePath, SHOPPING_PATH, shoppingToText,
} from './files.ts'
import { deviceFields, mergeById, mergeRecipe, mergeSet, type DeviceField } from './merge.ts'
import { t } from '../i18n.ts'

export interface CollectionData {
  recipes: Recipe[]
  plan: Plan
  shopping: ShoppingItem[]
  /** Immer im Haus (pantry.yaml); undefined = nie bearbeitet, es gilt die Standardliste */
  pantry?: string[]
}

/** Stand des letzten Abgleichs – die gemeinsame Basis für das Zusammenführen */
export interface SyncMeta {
  head: string | null
  recipes: Record<string, { path: string; sha: string; text: string }>
  files: Record<string, { sha: string; text: string }>
  images: Record<string, { sha: string; key: string }>
  lastSync?: string
}

export const emptyMeta = (): SyncMeta => ({ head: null, recipes: {}, files: {}, images: {} })

export interface ImageStore {
  read(key: string): Promise<Uint8Array | undefined>
  store(bytes: Uint8Array): Promise<string>
  remove(key: string): Promise<void>
  /** Bild aus dem Repo prüfen: liefert ein verkleinertes JPEG, wenn es kein JPEG oder zu groß ist, sonst undefined */
  normalize?(bytes: Uint8Array): Promise<Uint8Array | undefined>
}

export interface SyncInput {
  backend: RepoBackend
  collection: Collection
  data: CollectionData
  meta: SyncMeta
  readOnly?: boolean
  images: ImageStore
}

export interface SyncResult {
  data: CollectionData
  meta: SyncMeta
  collection: Pick<Collection, 'name' | 'icon' | 'categories'>
  pulled: number
  pushed: number
  conflicts: string[]
  errors: string[]
  committed: boolean
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/'))
const slugOf = (path: string) => path.split('/')[1]
const isPlan = (path: string) => PLAN_RE.test(path)

/** Ergebnis je Objekt merken – die Daten der App sind unveränderlich (Änderungen erzeugen neue Objekte) */
function cached<K extends object, V>(fn: (k: K) => V) {
  const cache = new WeakMap<K, V>()
  const get = (k: K): V => {
    if (!cache.has(k)) cache.set(k, fn(k))
    return cache.get(k)!
  }
  return Object.assign(get, { set: (k: K, v: V) => void cache.set(k, v) })
}

// Der Abgleich prüft jede Minute, ob sich auf dem Gerät etwas geändert hat: Text nur für neue Objekte erzeugen
const recipeText = cached(recipeToMarkdown)
const planFiles = cached(planToFiles)
const shoppingText = cached(shoppingToText)

/** Kopie mit anderem Ordner bzw. anderen Geräte-Feldern – beides steht nicht in recipe.md, der Text wird übernommen */
function copy(r: Recipe, patch: Partial<Pick<Recipe, 'slug' | DeviceField>> = {}): Recipe {
  const out = { ...r, ...patch }
  recipeText.set(out, recipeText(r))
  return out
}

/** Abgleich mit Wiederholung, falls während des Abgleichs jemand anderes ins Repo geschrieben hat */
export async function syncCollection(input: SyncInput, attempts = 3): Promise<SyncResult> {
  for (let i = 1; ; i++) {
    try {
      return await syncOnce(input)
    } catch (e) {
      if (!(e instanceof ConflictError) || i >= attempts) throw e
    }
  }
}

/**
 * Ein Versuch mit aufgeschobenen Nebenwirkungen: Bilder werden erst gelöscht, wenn der Abgleich
 * (samt Commit) geklappt hat. Scheitert er, werden die schon heruntergeladenen Bilder wieder
 * entfernt – sonst verweisen Rezepte auf gelöschte Bilder bzw. bleiben verwaiste Bilder liegen.
 */
async function syncOnce(input: SyncInput): Promise<SyncResult> {
  const stored: string[] = []
  const removals: string[] = []
  const images: ImageStore = {
    ...input.images,
    store: async (bytes) => {
      const key = await input.images.store(bytes)
      stored.push(key)
      return key
    },
    remove: async (key) => {
      removals.push(key)
    },
  }
  let result: SyncResult
  try {
    result = await syncAttempt({ ...input, images })
  } catch (e) {
    await Promise.all(stored.map((key) => input.images.remove(key).catch(() => {})))
    throw e
  }
  await Promise.all([...new Set(removals)].map((key) => input.images.remove(key)))
  return result
}

async function syncAttempt({ backend, collection, data, meta, readOnly = false, images }: SyncInput): Promise<SyncResult> {
  const head = await backend.headCommit()
  // Repo inzwischen leer (z. B. neu angelegt), obwohl schon abgeglichen wurde: nicht alles als
  // „im Repo gelöscht“ werten, sondern wie beim ersten Abgleich neu hochladen.
  if (head === null && meta.head !== null) meta = { ...emptyMeta(), lastSync: meta.lastSync }
  const conflicts: string[] = []
  const errors: string[] = []
  let pulled = 0

  // Nichts Neues im Repo und lokal nichts geändert? Dann sind wir fertig (1 Anfrage).
  if (head !== null && head === meta.head && (readOnly || !hasLocalChanges(data, meta))) {
    return {
      data, meta: { ...meta, lastSync: new Date().toISOString() }, collection: pick(collection),
      pulled: 0, pushed: 0, conflicts, errors, committed: false,
    }
  }

  // ---------- Stand im Repo einlesen (nur Geändertes herunterladen) ----------
  /** Rezept im Repo; `recipe` wird erst bei Bedarf aus dem Text gelesen */
  type RemoteRecipe = { path: string; sha: string; text: string; readonly recipe: Recipe }
  /** im Repo unverändert seit dem letzten Abgleich */
  const fromBase = (b: SyncMeta['recipes'][string]): RemoteRecipe => {
    let recipe: Recipe | undefined
    return { ...b, get recipe() { return (recipe ??= markdownToRecipe(b.text, slugOf(b.path))) } }
  }
  const remoteRecipes = new Map<string, RemoteRecipe>()
  const remoteImages = new Map<string, string>()
  const remoteFiles = new Map<string, { sha: string; text: string }>()
  const brokenIds = new Set<string>()
  const brokenFiles = new Set<string>()
  const remoteAllPaths = new Set<string>()

  if (head === meta.head) {
    for (const [id, b] of Object.entries(meta.recipes)) remoteRecipes.set(id, fromBase(b))
    for (const [p, m] of Object.entries(meta.images)) remoteImages.set(p, m.sha)
    for (const [p, f] of Object.entries(meta.files)) remoteFiles.set(p, f)
    for (const p of [...Object.values(meta.recipes).map((r) => r.path), ...Object.keys(meta.images), ...Object.keys(meta.files)]) remoteAllPaths.add(p)
  } else if (head) {
    const tree = await backend.tree(head)
    const baseBySha = new Map(Object.entries(meta.recipes).map(([id, b]) => [`${b.sha}:${b.path}`, id]))
    const baseByPath = new Map(Object.entries(meta.recipes).map(([id, b]) => [b.path, id]))
    for (const { path, sha } of tree) {
      remoteAllPaths.add(path)
      const rm = path.match(RECIPE_RE)
      if (rm) {
        const knownId = baseBySha.get(`${sha}:${path}`)
        if (knownId) {
          remoteRecipes.set(knownId, fromBase(meta.recipes[knownId]))
          continue
        }
        try {
          const recipe = markdownToRecipe(await backend.readText(sha), rm[1])
          if (remoteRecipes.has(recipe.id)) {
            errors.push(t().errors.duplicateId(path, recipe.id))
            continue
          }
          remoteRecipes.set(recipe.id, { path, sha, text: recipeText(recipe), recipe })
        } catch (e) {
          if (!(e instanceof FormatError)) throw e
          errors.push(e.message)
          // kaputte Datei: so tun, als wäre sie unverändert – nichts löschen, nichts überschreiben
          const id = baseByPath.get(path)
          if (id) {
            brokenIds.add(id)
            remoteRecipes.set(id, fromBase(meta.recipes[id]))
          }
        }
        continue
      }
      if (IMAGE_RE.test(path)) {
        remoteImages.set(path, sha)
        continue
      }
      if (isPlan(path) || path === SHOPPING_PATH || path === PANTRY_PATH || path === COLLECTION_PATH) {
        const known = meta.files[path]
        if (known?.sha === sha) remoteFiles.set(path, known)
        else {
          try {
            remoteFiles.set(path, { sha, text: normalizeFile(path, await backend.readText(sha)) })
          } catch (e) {
            errors.push(`${path}: ${(e as Error).message}`)
            // kaputte Datei: wie unverändert behandeln und nicht überschreiben (wie bei Rezepten)
            brokenFiles.add(path)
            if (known) remoteFiles.set(path, known)
          }
        }
      }
    }
  }

  // Bilder im Repo je Rezeptordner
  const remoteImagesByFolder = new Map<string, string[]>()
  for (const p of remoteImages.keys()) {
    const list = remoteImagesByFolder.get(folderOf(p))
    if (list) list.push(p)
    else remoteImagesByFolder.set(folderOf(p), [p])
  }
  const remoteImagesIn = (folder: string) => remoteImagesByFolder.get(folder) ?? []

  const changes: Change[] = []
  const newMeta: SyncMeta = { head, recipes: {}, files: {}, images: { ...meta.images }, lastSync: meta.lastSync }
  const textChanges = new Map<string, string>() // path -> geschriebener Text (für SHA-Berechnung)
  const deletePath = (p: string) => {
    if (remoteAllPaths.has(p) && !changes.some((c) => c.path === p)) changes.push({ path: p, delete: true })
  }
  /** Rezept samt Bildern im Repo löschen */
  const deleteFolder = (path: string) => {
    deletePath(path)
    for (const p of remoteImagesIn(folderOf(path))) deletePath(p)
  }
  const writeText = (p: string, text: string) => {
    changes.push({ path: p, text })
    textChanges.set(p, text)
  }

  // ---------- Rezepte ----------
  const localById = new Map(data.recipes.map((r) => [r.id, r]))
  const ids = [...new Set([...data.recipes.map((r) => r.id), ...remoteRecipes.keys(), ...Object.keys(meta.recipes)])]
  // Kopien: slug und images werden unten angepasst, der App-Zustand darf sich dabei nicht ändern
  const finalRecipes: Recipe[] = []
  const finalPath = new Map<string, string>()
  const usedFolders = new Set([...remoteRecipes.values()].map((r) => folderOf(r.path)))
  const removedLocally: Recipe[] = []

  for (const id of ids) {
    const b = meta.recipes[id]
    const l = localById.get(id)
    const r = remoteRecipes.get(id)
    const localChanged = !readOnly && !!l && recipeText(l) !== b?.text
    const remoteChanged = !!r && r.text !== b?.text

    if (!l && !r) continue
    if (l && !r) {
      if (b && !localChanged) {
        // im Repo gelöscht
        removedLocally.push(l)
        continue
      }
      // neu oder lokal geändert -> hochladen (in einer Nur-Ansehen-Sammlung bleibt es nur auf dem Gerät)
      finalRecipes.push(copy(l))
      continue
    }
    if (!l && r) {
      if (b && !remoteChanged && !readOnly) {
        // lokal gelöscht -> im Repo löschen
        deleteFolder(r.path)
        continue
      }
      if (b && remoteChanged && !readOnly) conflicts.push(t().errors.restored(r.recipe.name))
      finalRecipes.push(copy(r.recipe, { slug: slugOf(r.path), images: [] }))
      finalPath.set(id, r.path)
      pulled++
      continue
    }
    // beide vorhanden
    const lr = l!
    const rr = r!
    if (!localChanged && !remoteChanged) {
      finalRecipes.push(copy(lr, { slug: slugOf(rr.path) })) // Ordner evtl. im Repo umbenannt
      finalPath.set(id, rr.path)
    } else if (!localChanged) {
      finalRecipes.push(copy(rr.recipe, { slug: slugOf(rr.path), ...deviceFields(lr) }))
      finalPath.set(id, rr.path)
      pulled++
    } else if (!remoteChanged || brokenIds.has(id)) {
      finalRecipes.push(copy(lr))
      if (slugOf(rr.path) === lr.slug || (b && slugOf(b.path) === lr.slug)) finalPath.set(id, rr.path)
    } else {
      const base = b ? markdownToRecipe(b.text, slugOf(b.path)) : undefined
      const m = mergeRecipe(base, lr, rr.recipe)
      if (m.conflicts.length) conflicts.push(t().errors.bothChanged(lr.name, m.conflicts.join(', ')))
      finalRecipes.push(copy(m.value, { slug: slugOf(rr.path) }))
      finalPath.set(id, rr.path)
      pulled++
    }
  }

  // Pfade für neue/umbenannte Rezepte vergeben
  for (const rec of finalRecipes) {
    if (finalPath.has(rec.id)) continue
    rec.slug = uniqueName(rec.slug || slugify(rec.name), (s) => usedFolders.has(recipeFolder(s)))
    usedFolders.add(recipeFolder(rec.slug))
    finalPath.set(rec.id, recipePath(rec.slug))
  }

  // Schreiben + Metadaten
  for (const rec of finalRecipes) {
    const path = finalPath.get(rec.id)!
    const text = recipeText(rec)
    const r = remoteRecipes.get(rec.id)
    if (r && r.path !== path && !readOnly) deleteFolder(r.path) // umbenannt: alten Ordner entfernen
    if (brokenIds.has(rec.id)) {
      newMeta.recipes[rec.id] = meta.recipes[rec.id]
      continue
    }
    if (readOnly && !r) continue // nur lokal in einer Nur-Ansehen-Sammlung: nicht als gemeinsamer Stand merken
    const unchanged = !!r && r.path === path && r.text === text
    if (!readOnly && !unchanged) writeText(path, text)
    newMeta.recipes[rec.id] = { path, sha: unchanged ? r!.sha : '', text }
  }

  // ---------- Bilder ----------
  for (const rec of removedLocally) {
    for (const k of rec.images) await images.remove(k)
  }
  const finalFolders = new Set(finalRecipes.map((r) => folderOf(finalPath.get(r.id)!)))
  // Zuordnungen in nicht mehr existierenden Ordnern: bei Umbenennung (gleicher Inhalt im neuen Ordner) umziehen, sonst vergessen
  const mappedRemote = new Set(Object.keys(newMeta.images))
  for (const [p, m] of Object.entries(meta.images)) {
    if (finalFolders.has(folderOf(p))) continue
    delete newMeta.images[p]
    const moved = [...remoteImages].find(([q, sha]) => sha === m.sha && finalFolders.has(folderOf(q)) && !mappedRemote.has(q))
    if (moved) {
      newMeta.images[moved[0]] = { sha: moved[1], key: m.key }
      mappedRemote.add(moved[0])
    }
  }
  let pushedImages = 0
  for (const rec of finalRecipes) {
    const folder = folderOf(finalPath.get(rec.id)!)
    const remoteInFolder = remoteImagesIn(folder).filter((p) => !changes.some((c) => c.path === p && 'delete' in c))
    let keys = [...rec.images]
    // im Repo vorhandene Bilder
    for (const p of remoteInFolder) {
      const sha = remoteImages.get(p)!
      const m = newMeta.images[p]
      if (m && m.sha === sha) {
        if (!keys.includes(m.key) && !readOnly) {
          deletePath(p) // auf dem Gerät entfernt
          delete newMeta.images[p]
        } else if (!keys.includes(m.key)) {
          keys.push(m.key)
        }
        continue
      }
      // neu oder geändert im Repo -> herunterladen
      const bytes = await backend.readBinary(sha)
      // kein JPEG oder zu groß (z. B. PNG direkt aus ChatGPT): verkleinert übernehmen und im Repo ersetzen
      const fixed = await images.normalize?.(bytes)
      const key = await images.store(fixed ?? bytes)
      if (m) {
        keys = keys.filter((k) => k !== m.key)
        await images.remove(m.key)
      }
      if (isMainImage(p)) keys.unshift(key)
      else keys.push(key)
      if (fixed && !readOnly) {
        let target = p.replace(/\.[a-z]+$/i, '.jpg')
        if (target !== p) {
          // andere Endung: nächster freier Platz ab der bisherigen Nummer
          const used = (q: string) => remoteImages.has(q) || q in newMeta.images
          target = uniqueName(target, used, (n) => `${folder}/image-${n}.jpg`, Number(p.match(IMAGE_RE)?.[3] ?? 1) + 1)
          deletePath(p)
        }
        changes.push({ path: target, binary: fixed })
        newMeta.images[target] = { sha: await gitBlobSha(fixed), key }
        pushedImages++
      } else {
        newMeta.images[p] = { sha, key }
      }
      pulled++
    }
    // im Repo gelöschte Bilder
    const inFolder = Object.keys(newMeta.images).filter((p) => folderOf(p) === folder)
    for (const p of inFolder) {
      if (remoteImages.has(p) || changes.some((c) => c.path === p)) continue
      const m = newMeta.images[p]
      keys = keys.filter((k) => k !== m.key)
      await images.remove(m.key)
      delete newMeta.images[p]
    }
    // neue Bilder vom Gerät hochladen
    if (!readOnly) {
      const taken = new Set(inFolder.filter((p) => p in newMeta.images))
      const mapped = new Set([...taken].map((p) => newMeta.images[p].key))
      const freePath = () => {
        const p = uniqueName(imagePath(folder), (q) => taken.has(q) || remoteImages.has(q), (n) => imagePath(folder, n))
        taken.add(p)
        return p
      }
      // Neues Hauptbild vom Gerät muss image.jpg werden, sonst zeigen andere Geräte weiter das alte.
      // Das bisherige image.jpg rückt auf einen freien Platz (image-N.jpg) – oder wird einfach
      // überschrieben, wenn es auf dem Gerät entfernt wurde.
      const main = imagePath(folder)
      const first = keys[0]
      const holder = newMeta.images[main]
      const pending = changes.findIndex((c) => c.path === main)
      if (first && !mapped.has(first) && (holder || pending >= 0)) {
        const firstBytes = await images.read(first)
        const holderBytes = holder ? await images.read(holder.key) : undefined
        if (firstBytes && (!holder || holderBytes)) {
          if (holder && holderBytes) {
            const p = freePath()
            changes.push({ path: p, binary: holderBytes })
            newMeta.images[p] = { sha: await gitBlobSha(holderBytes), key: holder.key }
            pushedImages++
          }
          if (pending >= 0) changes.splice(pending, 1)
          changes.push({ path: main, binary: firstBytes })
          newMeta.images[main] = { sha: await gitBlobSha(firstBytes), key: first }
          mapped.add(first)
          taken.add(main)
          if (pending < 0 || !holder) pushedImages++
        }
      }
      const missing = new Set<string>()
      for (const key of keys) {
        if (mapped.has(key)) continue
        const bytes = await images.read(key)
        if (!bytes) {
          // Bild gibt es auf dem Gerät nicht mehr: Verweis entfernen, sonst gälte die Sammlung
          // bei jedem Abgleich als lokal geändert
          missing.add(key)
          continue
        }
        const p = freePath()
        changes.push({ path: p, binary: bytes })
        newMeta.images[p] = { sha: await gitBlobSha(bytes), key }
        pushedImages++
      }
      if (missing.size) keys = keys.filter((k) => !missing.has(k))
    }
    rec.images = keys
  }

  // ---------- Wochenplan, Einkaufsliste, Vorrat ----------
  /**
   * Datei drei-wege abgleichen und das Ergebnis zum Schreiben vormerken; undefined = Datei soll nicht existieren.
   * Nur ansehen: lokal gilt der letzte gemeinsame Stand – damit gewinnt immer das Repo.
   */
  const syncFile = (p: string, local: string | undefined, merge: MergeText) => {
    const base = meta.files[p]
    const remote = remoteFiles.get(p)
    const final = threeWayFile(base?.text, readOnly ? base?.text : local, remote?.text, merge)
    if (brokenFiles.has(p)) {
      // bis die Datei im Repo repariert ist: nichts schreiben, lokale Änderungen bleiben bis dahin auf dem Gerät
      if (base) newMeta.files[p] = base
      return final
    }
    if (!readOnly && final !== remote?.text) {
      if (final === undefined) deletePath(p)
      else writeText(p, final)
    }
    if (final !== undefined) newMeta.files[p] = { sha: remote?.text === final ? remote.sha : '', text: final }
    return final
  }

  const localPlan: Record<string, string> = readOnly ? {} : planFiles(data.plan)
  const planPaths = new Set([...Object.keys(meta.files).filter(isPlan), ...Object.keys(localPlan), ...[...remoteFiles.keys()].filter(isPlan)])
  const finalPlan: Plan = {}
  for (const p of planPaths) {
    const final = syncFile(p, localPlan[p], (b, l, r) => {
      const m = mergeById(planEntries(b), planEntries(l), planEntries(r))
      for (const c of m.conflicts) conflicts.push(`Wochenplan ${c}`)
      const plan: Plan = {}
      for (const { date, ...e } of m.value) (plan[date] ??= []).push(e)
      return planToFiles(plan)[p]
    })
    if (final) Object.assign(finalPlan, parsePlanFile(final))
  }

  const shopFinal = syncFile(SHOPPING_PATH, shoppingText(data.shopping), (b, l, r) => {
    const m = mergeById(parseShopping(b ?? ''), parseShopping(l ?? ''), parseShopping(r ?? ''))
    for (const c of m.conflicts) conflicts.push(`Einkaufsliste ${c}`)
    return shoppingToText(m.value)
  })
  const finalShopping = shopFinal ? parseShopping(shopFinal) : []

  const pantryFinal = syncFile(
    PANTRY_PATH,
    data.pantry && pantryToText(data.pantry),
    // fehlt die Datei auf einer Seite (gelöscht = zurück zur Standardliste), gewinnt die andere –
    // sonst würde „gelöscht“ als „alles entfernt“ gewertet
    (b, l, r) => (l === undefined || r === undefined ? (l ?? r) : pantryToText(mergeSet(parsePantry(b ?? ''), parsePantry(l), parsePantry(r)))),
  )
  const finalPantry = pantryFinal !== undefined ? parsePantry(pantryFinal) : undefined

  // ---------- collection.yaml ----------
  let coll = pick(collection)
  const remoteColl = remoteFiles.get(COLLECTION_PATH)
  if (remoteColl) {
    try {
      const c = yamlToCollection(remoteColl.text, collection.id)
      coll = { name: c.name, icon: c.icon, categories: c.categories.length ? c.categories : collection.categories }
    } catch (e) {
      // kaputte Datei im Repo: Abgleich nicht blockieren, bisherige Werte behalten
      errors.push(`${COLLECTION_PATH}: ${(e as Error).message}`)
    }
    newMeta.files[COLLECTION_PATH] = remoteColl
  } else if (!readOnly) {
    const text = collectionToYaml(collection)
    writeText(COLLECTION_PATH, text)
    newMeta.files[COLLECTION_PATH] = { sha: '', text }
  }

  // ---------- Commit ----------
  let committed = false
  if (changes.length && !readOnly) {
    newMeta.head = await backend.commit(head, changes, commitMessage(changes))
    committed = true
  }
  // SHAs der geschriebenen Dateien berechnen (spart eine Anfrage)
  const unhashed = [...Object.values(newMeta.recipes), ...Object.values(newMeta.files)].filter((f) => !f.sha)
  await Promise.all(unhashed.map(async (f) => { f.sha = await gitBlobSha(f.text) }))
  newMeta.lastSync = new Date().toISOString()

  return {
    data: { recipes: finalRecipes, plan: finalPlan, shopping: finalShopping, pantry: finalPantry },
    meta: newMeta,
    collection: coll,
    pulled: pulled + removedLocally.length,
    pushed: committed ? changes.filter((c) => RECIPE_RE.test(c.path) || 'delete' in c).length + pushedImages : 0,
    conflicts,
    errors,
    committed,
  }
}

type MergeText = (b?: string, l?: string, r?: string) => string | undefined

/** Datei drei-wege abgleichen; undefined = Datei soll nicht existieren (eine leere Einkaufsliste auch nicht) */
function threeWayFile(base: string | undefined, local: string | undefined, remote: string | undefined, merge: MergeText): string | undefined {
  const file = (text?: string) => (text === undefined || isEmptyShopping(text) ? undefined : text)
  const [b, l, r] = [file(base), file(local), file(remote)]
  if (l === r) return l
  if (l === b) return r
  if (r === b) return l
  return file(merge(b, l, r))
}

/** Einträge einer Wochendatei als eine Liste (mit Datum) – zum Zusammenführen */
const planEntries = (text?: string) =>
  Object.entries(parsePlanFile(text ?? '')).flatMap(([date, es]) => es.map((e) => ({ ...e, date })))

/** Datei aus dem Repo so schreiben, wie die App es täte – gleicher Inhalt ergibt gleichen Text */
function normalizeFile(path: string, text: string) {
  if (path === SHOPPING_PATH) return shoppingToText(parseShopping(text))
  if (path === COLLECTION_PATH) return text
  if (path === PANTRY_PATH) return pantryToText(parsePantry(text))
  const plan = parsePlanFile(text)
  return planToFiles(plan)[path] ?? ''
}

function hasLocalChanges(data: CollectionData, meta: SyncMeta) {
  const localText = new Map(data.recipes.map((r) => [r.id, recipeText(r)]))
  if (Object.keys(meta.recipes).length !== localText.size) return true
  for (const [id, text] of localText) if (meta.recipes[id]?.text !== text) return true
  const mappedKeys = new Set(Object.values(meta.images).map((m) => m.key))
  const localKeys = data.recipes.flatMap((r) => r.images)
  if (localKeys.length !== mappedKeys.size || localKeys.some((k) => !mappedKeys.has(k))) return true
  const plan = planFiles(data.plan)
  if (Object.keys(meta.files).filter(isPlan).length !== Object.keys(plan).length) return true
  for (const [p, text] of Object.entries(plan)) if (meta.files[p]?.text !== text) return true
  // keine Datei = leere Liste
  if ((meta.files[SHOPPING_PATH]?.text ?? shoppingToText([])) !== shoppingText(data.shopping)) return true
  if (data.pantry && meta.files[PANTRY_PATH]?.text !== pantryToText(data.pantry)) return true
  return !meta.files[COLLECTION_PATH]
}

function commitMessage(changes: Change[]) {
  const recipes = changes.filter((c) => RECIPE_RE.test(c.path))
  const parts: string[] = []
  const del = recipes.filter((c) => 'delete' in c).length
  const upd = recipes.length - del
  if (upd) parts.push(`${upd} Rezept${upd > 1 ? 'e' : ''} gespeichert`)
  if (del) parts.push(`${del} Rezept${del > 1 ? 'e' : ''} gelöscht`)
  if (changes.some((c) => IMAGE_RE.test(c.path) && !('delete' in c))) parts.push('Fotos')
  if (changes.some((c) => isPlan(c.path))) parts.push('Wochenplan')
  if (changes.some((c) => c.path === SHOPPING_PATH)) parts.push('Einkaufsliste')
  if (changes.some((c) => c.path === PANTRY_PATH)) parts.push('Vorrat')
  return `Rezeptkiste: ${parts.join(', ') || 'Abgleich'}`
}

function pick(c: Collection) {
  return { name: c.name, icon: c.icon, categories: c.categories }
}

/**
 * Ergebnis eines Abgleichs auf den aktuellen Stand anwenden. Was während des Abgleichs
 * auf dem Gerät geändert wurde, bleibt erhalten (wird beim nächsten Abgleich hochgeladen).
 */
export function rebase(snapshot: CollectionData, synced: CollectionData, current: CollectionData): CollectionData {
  if (current === snapshot) return synced
  const snap = new Map(snapshot.recipes.map((r) => [r.id, r]))
  const cur = new Map(current.recipes.map((r) => [r.id, r]))
  const recipes: Recipe[] = []
  const sameContent = (a: Recipe, b: Recipe) => recipeText(a) === recipeText(b) && a.images.join() === b.images.join()
  for (const r of synced.recipes) {
    const c = cur.get(r.id)
    const s = snap.get(r.id)
    if (!s) recipes.push(r) // neu aus dem Repo
    else if (c === s) recipes.push(r) // unverändert während des Abgleichs
    else if (c && sameContent(c, s)) recipes.push(copy(r, { lastCooked: c.lastCooked, favorite: c.favorite })) // nur Geräte-Infos geändert
    else if (c) recipes.push(c) // während des Abgleichs bearbeitet
  }
  for (const c of current.recipes) if (!snap.has(c.id) && !recipes.some((r) => r.id === c.id)) recipes.push(c)

  let plan = synced.plan
  if (current.plan !== snapshot.plan) {
    plan = { ...synced.plan }
    for (const d of new Set([...Object.keys(current.plan), ...Object.keys(snapshot.plan)])) {
      if (current.plan[d] === snapshot.plan[d]) continue
      if (current.plan[d]) plan[d] = current.plan[d]
      else delete plan[d]
    }
  }
  const shopping = current.shopping === snapshot.shopping ? synced.shopping : current.shopping
  const pantry = current.pantry === snapshot.pantry ? synced.pantry : current.pantry
  return { recipes, plan, shopping, pantry }
}
