// Abgleich einer Sammlung mit ihrem Repo (Drei-Wege: letzter gemeinsamer Stand / Gerät / Repo)
import type { Collection, Plan, Recipe, ShoppingItem } from '../model.ts'
import { slugify } from '../model.ts'
import { collectionToYaml, FormatError, markdownToRecipe, recipeToMarkdown, yamlToCollection } from '../format.ts'
import { ConflictError, gitBlobSha, type Change, type RepoBackend } from './backend.ts'
import {
  COLLECTION_PATH, IMAGE_RE, PANTRY_PATH, pantryToText, parsePantry, parsePlanFile, parseShopping, PLAN_RE, planToFiles, RECIPE_RE,
  recipePath, SHOPPING_PATH, shoppingToText,
} from './files.ts'
import { mergeById, mergeRecipe, mergeSet } from './merge.ts'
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
const withoutLocal = (r: Recipe) => recipeToMarkdown(r)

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
    for (const key of stored) await input.images.remove(key).catch(() => {})
    throw e
  }
  for (const key of new Set(removals)) await input.images.remove(key)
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

  const localText = new Map(data.recipes.map((r) => [r.id, withoutLocal(r)]))

  // Nichts Neues im Repo und lokal nichts geändert? Dann sind wir fertig (1 Anfrage).
  if (head !== null && head === meta.head && (readOnly || !hasLocalChanges(data, localText, meta))) {
    return {
      data, meta: { ...meta, lastSync: new Date().toISOString() }, collection: pick(collection),
      pulled: 0, pushed: 0, conflicts, errors, committed: false,
    }
  }

  // ---------- Stand im Repo einlesen (nur Geändertes herunterladen) ----------
  type RemoteRecipe = { path: string; sha: string; text: string; recipe: Recipe }
  const remoteRecipes = new Map<string, RemoteRecipe>()
  const remoteImages = new Map<string, string>()
  const remoteFiles = new Map<string, { sha: string; text: string }>()
  const brokenIds = new Set<string>()
  const brokenFiles = new Set<string>()
  const remoteAllPaths = new Set<string>()

  if (head === meta.head) {
    for (const [id, b] of Object.entries(meta.recipes)) remoteRecipes.set(id, { ...b, recipe: markdownToRecipe(b.text, slugOf(b.path)) })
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
          const b = meta.recipes[knownId]
          remoteRecipes.set(knownId, { ...b, recipe: markdownToRecipe(b.text, rm[1]) })
          continue
        }
        try {
          const recipe = markdownToRecipe(await backend.readText(sha), rm[1])
          if (remoteRecipes.has(recipe.id)) {
            errors.push(t().errors.duplicateId(path, recipe.id))
            continue
          }
          remoteRecipes.set(recipe.id, { path, sha, text: recipeToMarkdown(recipe), recipe })
        } catch (e) {
          if (!(e instanceof FormatError)) throw e
          errors.push(e.message)
          // kaputte Datei: so tun, als wäre sie unverändert – nichts löschen, nichts überschreiben
          const id = baseByPath.get(path)
          if (id) {
            brokenIds.add(id)
            const b = meta.recipes[id]
            remoteRecipes.set(id, { ...b, recipe: markdownToRecipe(b.text, rm[1]) })
          }
        }
        continue
      }
      if (IMAGE_RE.test(path)) {
        remoteImages.set(path, sha)
        continue
      }
      if (PLAN_RE.test(path) || path === SHOPPING_PATH || path === PANTRY_PATH || path === COLLECTION_PATH) {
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

  const changes: Change[] = []
  const newMeta: SyncMeta = { head, recipes: {}, files: {}, images: { ...meta.images }, lastSync: meta.lastSync }
  const textChanges = new Map<string, string>() // path -> geschriebener Text (für SHA-Berechnung)
  const deletePath = (p: string) => {
    if (remoteAllPaths.has(p) && !changes.some((c) => c.path === p)) changes.push({ path: p, delete: true })
  }
  const writeText = (p: string, text: string) => {
    changes.push({ path: p, text })
    textChanges.set(p, text)
  }

  // ---------- Rezepte ----------
  const localById = new Map(data.recipes.map((r) => [r.id, r]))
  const ids = [...new Set([...data.recipes.map((r) => r.id), ...remoteRecipes.keys(), ...Object.keys(meta.recipes)])]
  const finalRecipes: Recipe[] = []
  const finalPath = new Map<string, string>()
  const usedFolders = new Set([...remoteRecipes.values()].map((r) => folderOf(r.path)))
  const removedLocally: Recipe[] = []

  for (const id of ids) {
    const b = meta.recipes[id]
    const l = localById.get(id)
    const r = remoteRecipes.get(id)
    const lt = readOnly ? b?.text : localText.get(id)
    const localChanged = !!l && lt !== b?.text && !readOnly
    const remoteChanged = !!r && r.text !== b?.text

    const keepLocalOnly = (rec: Recipe) => ({ ...rec, images: l?.images ?? [], lastCooked: l?.lastCooked })

    if (!l && !r) continue
    if (l && !r) {
      if (b && !localChanged) {
        // im Repo gelöscht
        removedLocally.push(l)
        continue
      }
      // Kopien: slug und images werden unten angepasst, der App-Zustand darf sich dabei nicht ändern
      if (readOnly) {
        finalRecipes.push({ ...l }) // nur lokal, wird nie hochgeladen
        continue
      }
      finalRecipes.push({ ...l }) // neu oder lokal geändert -> hochladen
      continue
    }
    if (!l && r) {
      if (b && !remoteChanged && !readOnly) {
        // lokal gelöscht -> im Repo löschen
        deletePath(r.path)
        for (const p of remoteImages.keys()) if (folderOf(p) === folderOf(r.path)) deletePath(p)
        continue
      }
      if (b && remoteChanged && !readOnly) conflicts.push(t().errors.restored(r.recipe.name))
      finalRecipes.push({ ...r.recipe, slug: slugOf(r.path), images: [] })
      finalPath.set(id, r.path)
      pulled++
      continue
    }
    // beide vorhanden
    const lr = l!
    const rr = r!
    if (!localChanged && !remoteChanged) {
      finalRecipes.push({ ...lr, slug: slugOf(rr.path) }) // Ordner evtl. im Repo umbenannt
      finalPath.set(id, rr.path)
    } else if (!localChanged) {
      finalRecipes.push(keepLocalOnly({ ...rr.recipe, slug: slugOf(rr.path) }))
      finalPath.set(id, rr.path)
      pulled++
    } else if (!remoteChanged || brokenIds.has(id)) {
      finalRecipes.push({ ...lr })
      if (slugOf(rr.path) === lr.slug || (b && slugOf(b.path) === lr.slug)) finalPath.set(id, rr.path)
    } else {
      const base = b ? markdownToRecipe(b.text, slugOf(b.path)) : undefined
      const m = mergeRecipe(base, lr, rr.recipe)
      if (m.conflicts.length) conflicts.push(t().errors.bothChanged(lr.name, m.conflicts.join(', ')))
      finalRecipes.push({ ...m.value, slug: slugOf(rr.path) })
      finalPath.set(id, rr.path)
      pulled++
    }
  }

  // Pfade für neue/umbenannte Rezepte vergeben
  for (const rec of finalRecipes) {
    if (finalPath.has(rec.id)) continue
    let slug = rec.slug || slugify(rec.name)
    for (let n = 2; usedFolders.has(`recipes/${slug}`); n++) slug = `${rec.slug || slugify(rec.name)}-${n}`
    usedFolders.add(`recipes/${slug}`)
    rec.slug = slug
    finalPath.set(rec.id, recipePath(slug))
  }

  // Schreiben + Metadaten
  for (const rec of finalRecipes) {
    const path = finalPath.get(rec.id)!
    const text = recipeToMarkdown(rec)
    const r = remoteRecipes.get(rec.id)
    if (r && r.path !== path && !readOnly) {
      // umbenannt: alten Ordner entfernen
      deletePath(r.path)
      for (const p of remoteImages.keys()) if (folderOf(p) === folderOf(r.path)) deletePath(p)
    }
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
    const remoteInFolder = [...remoteImages].filter(([p]) => folderOf(p) === folder && !changes.some((c) => c.path === p && 'delete' in c))
    let keys = [...rec.images]
    // im Repo vorhandene Bilder
    for (const [p, sha] of remoteInFolder) {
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
      if (/\/image\.[a-z]+$/i.test(p)) keys.unshift(key)
      else keys.push(key)
      if (fixed && !readOnly) {
        let target = p.replace(/\.[a-z]+$/i, '.jpg')
        if (target !== p) {
          let n = Number(p.match(IMAGE_RE)?.[3] ?? 1)
          const used = (q: string) => remoteImages.has(q) || q in newMeta.images
          while (used(target)) target = `${folder}/image-${++n}.jpg`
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
    for (const [p, m] of Object.entries(newMeta.images)) {
      if (folderOf(p) !== folder || remoteImages.has(p)) continue
      if (changes.some((c) => c.path === p)) continue
      keys = keys.filter((k) => k !== m.key)
      await images.remove(m.key)
      delete newMeta.images[p]
    }
    // neue Bilder vom Gerät hochladen
    if (!readOnly) {
      const mapped = new Set(Object.entries(newMeta.images).filter(([p]) => folderOf(p) === folder).map(([, m]) => m.key))
      const taken = new Set(Object.keys(newMeta.images).filter((p) => folderOf(p) === folder))
      const freePath = () => {
        let n = 1
        let p = `${folder}/image.jpg`
        while (taken.has(p) || remoteImages.has(p)) p = `${folder}/image-${++n}.jpg`
        taken.add(p)
        return p
      }
      // Neues Hauptbild vom Gerät muss image.jpg werden, sonst zeigen andere Geräte weiter das alte.
      // Das bisherige image.jpg rückt auf einen freien Platz (image-N.jpg) – oder wird einfach
      // überschrieben, wenn es auf dem Gerät entfernt wurde.
      const main = `${folder}/image.jpg`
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

  // ---------- Wochenplan ----------
  const localPlanFiles = readOnly ? {} : planToFiles(data.plan)
  const planPaths = new Set([
    ...Object.keys(meta.files).filter((p) => PLAN_RE.test(p)),
    ...Object.keys(localPlanFiles),
    ...[...remoteFiles.keys()].filter((p) => PLAN_RE.test(p)),
  ])
  let finalPlan: Plan = {}
  for (const p of planPaths) {
    const final = threeWayFile(p, meta.files[p]?.text, readOnly ? meta.files[p]?.text : localPlanFiles[p], remoteFiles.get(p)?.text, (b, l, r) => {
      const flat = (t?: string) => Object.entries(parsePlanFile(t ?? '')).flatMap(([date, es]) => es.map((e) => ({ ...e, date })))
      const m = mergeById(flat(b), flat(l), flat(r))
      m.conflicts.forEach((c) => conflicts.push(`Wochenplan ${c}`))
      const plan: Plan = {}
      for (const { date, ...e } of m.value) (plan[date] ??= []).push(e)
      return planToFiles(plan)[p]
    })
    applyFile(p, final)
    if (final) finalPlan = { ...finalPlan, ...parsePlanFile(final) }
  }

  // ---------- Einkaufsliste ----------
  const shopFinal = threeWayFile(
    SHOPPING_PATH,
    meta.files[SHOPPING_PATH]?.text,
    readOnly ? meta.files[SHOPPING_PATH]?.text : shoppingToText(data.shopping),
    remoteFiles.get(SHOPPING_PATH)?.text,
    (b, l, r) => {
      const m = mergeById(parseShopping(b ?? ''), parseShopping(l ?? ''), parseShopping(r ?? ''))
      m.conflicts.forEach((c) => conflicts.push(`Einkaufsliste ${c}`))
      return shoppingToText(m.value)
    },
  )
  applyFile(SHOPPING_PATH, shopFinal)
  const finalShopping = shopFinal ? parseShopping(shopFinal) : []

  // ---------- Immer im Haus ----------
  const pantryFinal = threeWayFile(
    PANTRY_PATH,
    meta.files[PANTRY_PATH]?.text,
    readOnly ? meta.files[PANTRY_PATH]?.text : data.pantry && pantryToText(data.pantry),
    remoteFiles.get(PANTRY_PATH)?.text,
    // fehlt die Datei auf einer Seite (gelöscht = zurück zur Standardliste), gewinnt die andere –
    // sonst würde „gelöscht“ als „alles entfernt“ gewertet
    (b, l, r) => (l === undefined || r === undefined ? (l ?? r) : pantryToText(mergeSet(parsePantry(b ?? ''), parsePantry(l), parsePantry(r)))),
  )
  applyFile(PANTRY_PATH, pantryFinal)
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

  function applyFile(p: string, final: string | undefined) {
    if (brokenFiles.has(p)) {
      // bis die Datei im Repo repariert ist: nichts schreiben, lokale Änderungen bleiben bis dahin auf dem Gerät
      if (meta.files[p]) newMeta.files[p] = meta.files[p]
      return
    }
    const remote = remoteFiles.get(p)
    if (!readOnly && final !== remote?.text) {
      if (final === undefined) deletePath(p)
      else writeText(p, final)
    }
    if (final !== undefined) newMeta.files[p] = { sha: remote?.text === final ? remote.sha : '', text: final }
  }

  // ---------- Commit ----------
  let committed = false
  if (changes.length && !readOnly) {
    newMeta.head = await backend.commit(head, changes, commitMessage(changes))
    committed = true
  }
  // SHAs der geschriebenen Dateien berechnen (spart eine Anfrage)
  for (const b of Object.values(newMeta.recipes)) if (!b.sha) b.sha = await gitBlobSha(b.text)
  for (const f of Object.values(newMeta.files)) if (!f.sha) f.sha = await gitBlobSha(f.text)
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

/** Datei drei-wege abgleichen; undefined = Datei soll nicht existieren */
function threeWayFile(
  _path: string,
  base: string | undefined,
  local: string | undefined,
  remote: string | undefined,
  merge: (b?: string, l?: string, r?: string) => string | undefined,
): string | undefined {
  const empty = (t?: string) => (t === undefined || /^items: \[\]\s*$/.test(t) ? undefined : t)
  const [b, l, r] = [empty(base), empty(local), empty(remote)]
  if (l === r) return l
  if (l === b) return r
  if (r === b) return l
  return empty(merge(b, l, r))
}

function normalizeFile(path: string, text: string) {
  if (path === SHOPPING_PATH) return shoppingToText(parseShopping(text))
  if (path === COLLECTION_PATH) return text
  if (path === PANTRY_PATH) return pantryToText(parsePantry(text))
  const plan = parsePlanFile(text)
  return planToFiles(plan)[path] ?? ''
}

function hasLocalChanges(data: CollectionData, localText: Map<string, string>, meta: SyncMeta) {
  const baseIds = Object.keys(meta.recipes)
  if (baseIds.length !== localText.size) return true
  for (const [id, t] of localText) if (meta.recipes[id]?.text !== t) return true
  const mappedKeys = new Set(Object.values(meta.images).map((m) => m.key))
  const localKeys = data.recipes.flatMap((r) => r.images)
  if (localKeys.length !== mappedKeys.size || localKeys.some((k) => !mappedKeys.has(k))) return true
  const planFiles = planToFiles(data.plan)
  const basePlans = Object.keys(meta.files).filter((p) => PLAN_RE.test(p))
  if (basePlans.length !== Object.keys(planFiles).length) return true
  for (const [p, t] of Object.entries(planFiles)) if (meta.files[p]?.text !== t) return true
  const shop = shoppingToText(data.shopping)
  if ((meta.files[SHOPPING_PATH]?.text ?? 'items: []\n') !== shop) return true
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
  if (changes.some((c) => PLAN_RE.test(c.path))) parts.push('Wochenplan')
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
  const sameContent = (a: Recipe, b: Recipe) =>
    recipeToMarkdown(a) === recipeToMarkdown(b) && a.images.join() === b.images.join()
  for (const r of synced.recipes) {
    const c = cur.get(r.id)
    const s = snap.get(r.id)
    if (!s) recipes.push(r) // neu aus dem Repo
    else if (c === s) recipes.push(r) // unverändert während des Abgleichs
    else if (c && sameContent(c, s)) recipes.push({ ...r, lastCooked: c.lastCooked }) // nur Geräte-Infos geändert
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
