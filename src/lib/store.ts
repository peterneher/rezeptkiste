// Zentraler App-Zustand, lokal in IndexedDB gespeichert, mit Abgleich verbundener Sammlungen.
import { useSyncExternalStore } from 'react'
import { get, set, del, delMany, clear } from 'idb-keyval'
import type { Collection, PlanEntry, Recipe, ShoppingItem } from './model.ts'
import { newId, today } from './model.ts'
import { emptyMeta, rebase, syncCollection, type CollectionData, type ImageStore, type SyncMeta, type SyncResult } from './sync/engine.ts'
import { GitHubBackend } from './sync/github.ts'
import { SyncError } from './sync/backend.ts'
import { THEME_KEY } from './theme.ts'
import { SORT_KEYS, toggleFilterValue, type FilterValue, type Filters, type SortKey } from './query.ts'
import { t } from './i18n.ts'
import { mergeShopping, norm, type NewShoppingItem } from './shop.ts'
import { cleanPantry } from './pantry.ts'
import {
  addPlanEntry as addPlan, insertPlanEntry as insertPlan, movePlanEntry as movePlan, removePlanEntry as removePlan,
  swapPlanEntries as swapPlan, updatePlanEntry as updatePlan, type PlanRef,
} from './plan.ts'
import { createSignal } from './signal.ts'
import { sameJson } from './json.ts'

export type { CollectionData, Filters, SortKey }
export { toggleIn } from './query.ts'

export type ViewMode = 'list' | 's' | 'm' | 'l'

export interface SyncStatus {
  state: 'syncing' | 'ok' | 'offline' | 'error'
  lastSync?: string
  message?: string
  conflicts?: string[]
  errors?: string[]
  pulled?: number
  pushed?: number
}

interface Persisted {
  version: 1
  view: ViewMode
  /** zuletzt gewählte Sortierung – Filter und Suche starten dagegen immer leer */
  sort?: SortKey
  collections: Collection[]
  /** Sammlung, die beim Start geöffnet wird und neue Rezepte aufnimmt */
  defaultCollection: string
  active: string
  data: Record<string, CollectionData>
}

export interface State extends Persisted {
  ready: boolean
  filters: Filters
  search: string
  sort: SortKey
  randomSeed: number
  sync: Record<string, SyncStatus>
}

const KEY = 'rezeptkiste-state'
const emptyFilters = (): Filters => ({ tags: [], diet: [], without: [] })
const emptyData = (): CollectionData => ({ recipes: [], plan: {}, shopping: [] })

/** Startsammlung jeder neuen Installation: nur auf dem Gerät, ohne Sicherung */
// Name und Kategorien in der Sprache beim ersten Start (danach normale Daten)
const DEFAULT_COLLECTION: Collection = {
  id: 'privat',
  name: t().defaultCollection.name,
  icon: '🔒',
  categories: [...t().defaultCollection.categories],
}

let state: State = {
  version: 1,
  view: 'm',
  ready: false,
  collections: [DEFAULT_COLLECTION],
  defaultCollection: DEFAULT_COLLECTION.id,
  active: DEFAULT_COLLECTION.id,
  data: { [DEFAULT_COLLECTION.id]: emptyData() },
  filters: emptyFilters(),
  search: '',
  sort: 'name',
  randomSeed: Math.random(),
  sync: {},
}

const changed = createSignal()
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** 'debounced': kurz sammeln (z.B. Abhaken), 'now': sofort (Import, neue Rezepte) */
function emit(persist: false | 'debounced' | 'now' = 'debounced') {
  changed.emit()
  if (!persist || !state.ready) return
  clearTimeout(saveTimer)
  if (persist === 'now') void save()
  else saveTimer = setTimeout(save, 250)
}

/** nach „Alle Daten löschen“ bis zum Neuladen nichts mehr speichern oder abgleichen */
let resetting = false

async function save() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  if (resetting) return
  const { version, view, sort, collections, defaultCollection, active, data } = state
  try {
    await set(KEY, { version, view, sort, collections, defaultCollection, active, data } satisfies Persisted)
  } catch (e) {
    console.error('Speichern fehlgeschlagen', e)
  }
}

// Ausstehendes sofort speichern, wenn die App in den Hintergrund geht oder geschlossen wird
const flush = () => saveTimer !== undefined && save()
addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flush()
  else syncAll()
})
addEventListener('online', () => syncAll())

export async function loadState() {
  try {
    const p = (await get(KEY)) as Persisted | undefined
    if (p?.version === 1) {
      // unbekannte Sortierung (z. B. aus einer neueren Version) → Standard
      state = { ...state, ...p, sort: p.sort && SORT_KEYS.includes(p.sort) ? p.sort : state.sort }
      // ältere Stände ohne Standard-Sammlung: erste Sammlung nehmen
      if (!state.collections.some((c) => c.id === state.defaultCollection)) state.defaultCollection = state.collections[0].id
      // beim Start die Standard-Sammlung zeigen – außer die App wurde auf einer Rezeptseite neu geladen
      // (z. B. im Kochmodus, nachdem das Handy sie aus dem Speicher geworfen hat): dann dessen Sammlung
      const rid = location.hash.match(/^#\/r\/([^/]+)/)?.[1]
      const owner = rid ? state.collections.find((c) => state.data[c.id]?.recipes.some((r) => r.id === rid)) : undefined
      state.active = owner?.id ?? state.defaultCollection
    }
  } catch (e) {
    console.error('Laden fehlgeschlagen', e)
  }
  // dauerhaften Speicher anfragen, damit der Browser nichts wegräumt
  navigator.storage?.persist?.().catch(() => {})
  state = { ...state, ready: true }
  emit(false)
  syncAll()
  setInterval(() => document.visibilityState === 'visible' && syncAll(), 60_000)
}

function update(fn: (s: State) => State, persist: false | 'debounced' | 'now' = 'debounced') {
  state = fn(state)
  emit(persist)
}

export const collectionById = (s: State, id: string) => s.collections.find((c) => c.id === id)
export const isReadOnly = (s: State, id = s.active) => collectionById(s, id)?.mode === 'read'

/** Änderung an einer Sammlung; in Nur-Ansehen-Sammlungen gesperrt (außer reinen Geräte-Infos) */
function updateData(id: string, fn: (d: CollectionData) => CollectionData, opts: { local?: boolean; persist?: 'debounced' | 'now' } = {}) {
  if (!opts.local && isReadOnly(state, id)) return
  update((s) => ({ ...s, data: { ...s.data, [id]: fn(s.data[id] ?? emptyData()) } }), opts.persist)
  if (!opts.local) scheduleSync(id)
}
const updateActive = (fn: (d: CollectionData) => CollectionData, opts?: { local?: boolean; persist?: 'debounced' | 'now' }) =>
  updateData(state.active, fn, opts)

export function useStore<T>(selector: (s: State) => T): T {
  return useSyncExternalStore(changed.subscribe, () => selector(state))
}

export const getState = () => state
export const activeData = (s: State) => s.data[s.active] ?? EMPTY
const EMPTY = emptyData()
export const activeCollection = (s: State) => s.collections.find((c) => c.id === s.active) ?? s.collections[0]
/** Rezept der geöffneten Sammlung */
export const recipeById = (s: State, id: string) => activeData(s).recipes.find((r) => r.id === id)

// ---------- Rezepte ----------

export function addRecipes(recipes: Recipe[], collectionId = state.active) {
  updateData(collectionId, (d) => ({ ...d, recipes: [...d.recipes, ...recipes] }), { persist: 'now' })
}

export function saveRecipe(recipe: Recipe) {
  const r = { ...recipe, updated: today() }
  // Bildänderungen sofort sichern: sonst verweist der Zustand nach schnellem Neuladen nicht auf das schon gespeicherte Bild
  const before = recipeById(state, r.id)
  const imagesChanged = before?.images.join() !== r.images.join()
  updateActive((d) => {
    const exists = d.recipes.some((x) => x.id === r.id)
    return { ...d, recipes: exists ? d.recipes.map((x) => (x.id === r.id ? r : x)) : [...d.recipes, r] }
  }, { persist: imagesChanged ? 'now' : 'debounced' })
}

export function deleteRecipe(id: string) {
  if (isReadOnly(state)) return
  recipeById(state, id)?.images.forEach((k) => deleteImage(k))
  updateActive((d) => ({ ...d, recipes: d.recipes.filter((x) => x.id !== id) }))
}

export function markCooked(id: string) {
  updateActive((d) => ({ ...d, recipes: d.recipes.map((x) => (x.id === id ? { ...x, lastCooked: new Date().toISOString() } : x)) }), { local: true })
}

/** Favorit an-/abwählen – gilt nur auf diesem Gerät und geht daher auch in Nur-Ansehen-Sammlungen */
export function toggleFavorite(id: string) {
  updateActive(
    (d) => ({ ...d, recipes: d.recipes.map((x) => (x.id === id ? { ...x, favorite: x.favorite ? undefined : true } : x)) }),
    { local: true, persist: 'now' },
  )
}

/**
 * Rezept der geöffneten Sammlung in eine andere Sammlung kopieren – mit eigenen Kopien der Bilder:
 * Beim Löschen eines Rezepts verschwinden seine Bilder aus dem Bildspeicher, und jede Sammlung
 * gleicht ihre Bilder selbst ab. Der Bildnachweis bleibt nur, wenn das Hauptbild mitkam.
 * Gibt die id der Kopie zurück und ob Bilder fehlen (z. B. noch nicht abgeglichen).
 */
export async function copyRecipeTo(id: string, collectionId: string): Promise<{ id: string; imagesFailed: boolean } | undefined> {
  const r = recipeById(state, id)
  if (!r || !collectionById(state, collectionId) || isReadOnly(state, collectionId)) return
  const images: string[] = []
  let imagesFailed = false
  let mainCopied = false
  for (const [i, k] of r.images.entries()) {
    const copy = await duplicateImage(k).catch(() => undefined)
    if (copy) images.push(copy)
    else imagesFailed = true
    if (i === 0 && copy) mainCopied = true
  }
  // Sammlung inzwischen entfernt (während die Bilder kopiert wurden): Kopien wieder wegräumen
  if (!collectionById(state, collectionId) || isReadOnly(state, collectionId)) {
    images.forEach((k) => void deleteImage(k))
    return
  }
  const copy: Recipe = {
    ...structuredClone(r), id: newId('r'), images, lastCooked: undefined, favorite: undefined,
    image_credit: mainCopied ? structuredClone(r.image_credit) : undefined,
  }
  addRecipes([copy], collectionId)
  return { id: copy.id, imagesFailed }
}

// ---------- Bilder ----------

const imgKey = (key: string) => 'img:' + key
const readBlob = (key: string) => get<Blob>(imgKey(key))

/** Bild unter einem neuen Schlüssel ablegen */
async function putImage(blob: Blob): Promise<string> {
  const key = newId('img')
  await set(imgKey(key), blob)
  return key
}

export async function storeImage(file: Blob): Promise<string> {
  return putImage(await downscale(file, IMAGE_MAX_PX))
}

/**
 * Bild als neues Bild kopieren. Der Abgleich legt nur ein *neues* Hauptbild als image.jpg ab – wird
 * ein schon abgeglichenes Bild zum Hauptbild, braucht es eine Kopie. Neu kodiert, damit sie eigene
 * Bytes hat: Andere Geräte ordnen Bilder nach dem Inhalt zu (z. B. nach einer Ordner-Umbenennung).
 */
export async function duplicateImage(key: string): Promise<string | undefined> {
  const blob = await readBlob(key)
  return blob ? storeImage(blob) : undefined
}

/** fertige Objekt-URLs der Bilder */
const imageUrls = new Map<string, string>()
/** laufende und fertige Abfragen – gleichzeitige Aufrufe lesen ein Bild nur einmal */
const imageLoads = new Map<string, Promise<string | undefined>>()

export function imageUrl(key: string): Promise<string | undefined> {
  const loading = imageLoads.get(key)
  if (loading) return loading
  const p: Promise<string | undefined> = readBlob(key).then((blob) => {
    // inzwischen gelöscht (deleteImage hat die Abfrage vergessen): keine Adresse mehr anlegen
    if (!blob || imageLoads.get(key) !== p) return undefined
    const url = URL.createObjectURL(blob)
    imageUrls.set(key, url)
    return url
  })
  imageLoads.set(key, p)
  // fehlt das Bild (noch, z. B. bis zum Abgleich) oder klappt das Lesen nicht: beim nächsten Mal neu nachsehen
  const forget = () => imageLoads.get(key) === p && imageLoads.delete(key)
  p.then((url) => url ?? forget(), forget)
  return p
}

/** schon geladene Adresse eines Bilds, sonst undefined (z. B. als Startwert, damit kein Platzhalter aufblitzt) */
export const peekImageUrl = (key: string): string | undefined => imageUrls.get(key)

/** Objekt-URL eines gelöschten Bilds freigeben */
function forgetImageUrl(key: string) {
  const url = imageUrls.get(key)
  if (url) URL.revokeObjectURL(url)
  imageUrls.delete(key)
  imageLoads.delete(key)
}

export async function deleteImage(key: string) {
  await del(imgKey(key))
  forgetImageUrl(key)
}

const IMAGE_MAX_PX = 1600
const IMAGE_MAX_BYTES = 1_000_000

/** Bild aus dem Repo: als verkleinertes JPEG zurückgeben, wenn es kein JPEG, zu groß oder zu schwer ist */
async function normalizeImage(bytes: Uint8Array): Promise<Uint8Array | undefined> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(new Blob([bytes as BlobPart]))
  } catch {
    return undefined // nicht lesbar – unverändert lassen
  }
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
  if (isJpeg && bytes.length <= IMAGE_MAX_BYTES && Math.max(bmp.width, bmp.height) <= IMAGE_MAX_PX) {
    bmp.close()
    return undefined
  }
  return new Uint8Array(await (await toJpeg(bmp, IMAGE_MAX_PX)).arrayBuffer())
}

/** Bild als JPEG auf höchstens max Pixel Kantenlänge verkleinern (Ausrichtung aus den Kameradaten bleibt) */
export async function downscale(file: Blob, max: number): Promise<Blob> {
  return toJpeg(await createImageBitmap(file), max)
}

function toJpeg(bmp: ImageBitmap, max: number): Promise<Blob> {
  const f = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * f)
  canvas.height = Math.round(bmp.height * f)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error(t().errors.imageConvert))), 'image/jpeg', 0.82))
}

const imageStore: ImageStore = {
  read: async (key) => {
    const b = await readBlob(key)
    return b ? new Uint8Array(await b.arrayBuffer()) : undefined
  },
  store: (bytes) => putImage(new Blob([bytes as BlobPart], { type: 'image/jpeg' })),
  remove: deleteImage,
  normalize: normalizeImage,
}

/** Bild als Bytes (für den Export); undefined = nicht (mehr) im Bildspeicher */
export const readImageBytes = imageStore.read

// ---------- Filter, Suche, Sortierung ----------

export function setSearch(search: string) {
  update((s) => ({ ...s, search }), false)
}
export function setSort(sort: SortKey) {
  update((s) => ({ ...s, sort, randomSeed: sort === 'random' ? Math.random() : s.randomSeed }), 'now')
}
export function setFilters(fn: (f: Filters) => Filters) {
  update((s) => ({ ...s, filters: fn(s.filters) }), false)
}
/**
 * Filterwert an- bzw. abwählen: toggleFilter('tags', 'Schnell') ergänzt bzw. entfernt den Tag,
 * toggleFilter('maxTime', 30) setzt die Zeit – oder entfernt sie, wenn schon 30 gewählt ist.
 */
export function toggleFilter<K extends keyof Filters>(key: K, value: FilterValue<K>) {
  setFilters((f) => toggleFilterValue(f, key, value))
}
/** einzelnen Filter (Kategorie, Zeit, Schwierigkeit) entfernen */
export function removeFilter(key: 'category' | 'maxTime' | 'difficulty') {
  setFilters((f) => ({ ...f, [key]: undefined }))
}
export function clearFilters() {
  update((s) => ({ ...s, filters: emptyFilters(), search: '' }), false)
}
export const filterCount = (f: Filters) =>
  f.tags.length + f.diet.length + f.without.length + (f.category ? 1 : 0) + (f.difficulty ? 1 : 0) + (f.maxTime ? 1 : 0)

export function setView(view: ViewMode) {
  update((s) => ({ ...s, view }))
}

// ---------- Sammlungen ----------

export function setDefaultCollection(id: string) {
  update((s) => ({ ...s, defaultCollection: id }), 'now')
}

export function setActiveCollection(id: string) {
  update((s) => ({ ...s, active: id, filters: emptyFilters(), search: '' }))
}

export function addCollection(name: string, icon: string) {
  const c: Collection = { id: newId('c'), name, icon, categories: [...DEFAULT_COLLECTION.categories] }
  update((s) => ({ ...s, collections: [...s.collections, c], data: { ...s.data, [c.id]: emptyData() } }), 'now')
  return c.id
}

function patchCollection(id: string, patch: Partial<Collection>) {
  update((s) => ({ ...s, collections: s.collections.map((c) => (c.id === id ? { ...c, ...patch } : c)) }), 'now')
}

/** Sammlung löschen (nur auf diesem Gerät; ein verbundenes Repo bleibt unberührt) */
export async function removeCollection(id: string) {
  if (state.collections.length <= 1) return
  const images = (state.data[id]?.recipes ?? []).flatMap((r) => r.images)
  await delMany([...images.map(imgKey), secretKey(id), metaKey(id)])
  images.forEach(forgetImageUrl)
  update((s) => {
    const collections = s.collections.filter((c) => c.id !== id)
    const data = { ...s.data }
    delete data[id]
    const fallback = collections[0].id
    return {
      ...s, collections, data,
      active: s.active === id ? (s.defaultCollection === id ? fallback : s.defaultCollection) : s.active,
      defaultCollection: s.defaultCollection === id ? fallback : s.defaultCollection,
    }
  }, 'now')
}

// ---------- Abgleich mit GitHub ----------

const secretKey = (id: string) => 'secret:' + id
const metaKey = (id: string) => 'sync:' + id
const running = new Map<string, Promise<void>>()
const rerun = new Set<string>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()

function setSyncStatus(id: string, st: SyncStatus) {
  update((s) => ({ ...s, sync: { ...s.sync, [id]: st } }), false)
}

export interface ConnectOptions {
  repo: string
  token: string
  mode: 'write' | 'read'
  /** bestehende Sammlung verbinden; sonst wird eine neue angelegt */
  collectionId?: string
  name?: string
  icon?: string
  branch?: string
}

/** Sammlung mit einem Repo verbinden und gleich abgleichen. Wirft SyncError bei ungültigem Zugang. */
export async function connectCollection(o: ConnectOptions): Promise<string> {
  const info = await new GitHubBackend(o.repo, o.token, o.branch).info()
  let id = o.collectionId ?? state.collections.find((c) => c.repo?.toLowerCase() === info.fullName.toLowerCase())?.id
  if (!id) id = addCollection(o.name ?? info.fullName.split('/')[1], o.icon ?? '📚')
  const before = collectionById(state, id)
  await set(secretKey(id), o.token)
  if (before?.repo?.toLowerCase() !== info.fullName.toLowerCase()) await set(metaKey(id), emptyMeta())
  patchCollection(id, { repo: info.fullName, branch: info.branch, mode: o.mode })
  await syncNow(id)
  const st = state.sync[id]
  if (st?.state === 'error') throw new SyncError(st.message ?? t().sync.failed, 'other')
  return id
}

/** Verbindung trennen – die Rezepte bleiben auf dem Gerät */
export async function disconnectCollection(id: string) {
  await del(secretKey(id))
  await del(metaKey(id))
  patchCollection(id, { repo: undefined, branch: undefined, mode: undefined })
  update((s) => {
    const sync = { ...s.sync }
    delete sync[id]
    return { ...s, sync }
  }, false)
}

export const getToken = (id: string) => get(secretKey(id)) as Promise<string | undefined>

/** kurz nach einer Änderung abgleichen (mehrere Änderungen werden gesammelt) */
function scheduleSync(id: string, delay = 2500) {
  if (!collectionById(state, id)?.repo) return
  clearTimeout(timers.get(id))
  timers.set(id, setTimeout(() => void syncNow(id), delay))
}

export function syncAll() {
  for (const c of state.collections) if (c.repo) void syncNow(c.id)
}

export function syncNow(id: string): Promise<void> {
  clearTimeout(timers.get(id))
  const r = running.get(id)
  if (r) {
    rerun.add(id)
    return r
  }
  const p = runSync(id).finally(() => {
    running.delete(id)
    if (rerun.delete(id)) void syncNow(id)
  })
  running.set(id, p)
  return p
}

/** Name, Symbol und Kategorien wie im Abgleich-Ergebnis? */
function sameCollectionInfo(c: Collection, info: SyncResult['collection']) {
  return c.name === info.name && c.icon === info.icon && sameJson(c.categories, info.categories)
}

async function runSync(id: string) {
  const c = collectionById(state, id)
  if (!c?.repo || resetting) return
  const token = await getToken(id)
  const prev = state.sync[id]
  if (!token) return setSyncStatus(id, { state: 'error', message: t().errors.tokenMissing })
  const meta = ((await get(metaKey(id))) as SyncMeta | undefined) ?? emptyMeta()
  setSyncStatus(id, { ...prev, state: 'syncing', lastSync: prev?.lastSync ?? meta.lastSync })
  const snapshot = state.data[id] ?? emptyData()
  try {
    const res = await syncCollection({
      backend: new GitHubBackend(c.repo, token, c.branch), collection: c, data: snapshot, meta, readOnly: c.mode === 'read', images: imageStore,
    })
    const coll = collectionById(state, id)
    if (!coll?.repo || resetting) return // inzwischen getrennt bzw. alles gelöscht
    // Hat der Abgleich nichts geändert, bleiben Sammlung und Daten dieselben Objekte –
    // sonst zeichnen alle Ansichten nach jedem Abgleich neu, und gespeichert werden müsste auch nichts
    const current = state.data[id]
    const data = rebase(snapshot, res.data, current ?? emptyData())
    const collChanged = !sameCollectionInfo(coll, res.collection)
    if (data !== current || collChanged) {
      update((s) => ({
        ...s,
        collections: collChanged ? s.collections.map((x) => (x.id === id ? { ...x, ...res.collection } : x)) : s.collections,
        data: data === current ? s.data : { ...s.data, [id]: data },
      }), false)
      // erst die Daten sichern, dann den Abgleich-Stand – so geht bei einem Absturz nichts verloren
      await save()
      if (resetting) return
    }
    await set(metaKey(id), res.meta)
    setSyncStatus(id, {
      state: 'ok', lastSync: res.meta.lastSync, conflicts: res.conflicts, errors: res.errors, pulled: res.pulled, pushed: res.pushed,
    })
  } catch (e) {
    const err = e instanceof SyncError ? e : new SyncError((e as Error).message, 'other')
    setSyncStatus(id, { state: err.kind === 'offline' ? 'offline' : 'error', message: err.message, lastSync: meta.lastSync })
    if (!(e instanceof SyncError)) console.error(e)
  }
}

// ---------- Wochenplan ----------

export function addPlanEntry(date: string, entry: Omit<PlanEntry, 'id'>) {
  updateActive((d) => ({ ...d, plan: addPlan(d.plan, date, { ...entry, id: newId('p') }) }))
}
export function removePlanEntry(date: string, id: string) {
  updateActive((d) => ({ ...d, plan: removePlan(d.plan, { date, id }) }))
}
export function updatePlanEntry(date: string, id: string, patch: Partial<PlanEntry>) {
  updateActive((d) => ({ ...d, plan: updatePlan(d.plan, { date, id }, patch) }))
}
export function movePlanEntry(from: PlanRef, to: string) {
  updateActive((d) => ({ ...d, plan: movePlan(d.plan, from, to) }))
}
export function swapPlanEntries(a: PlanRef, b: PlanRef) {
  updateActive((d) => ({ ...d, plan: swapPlan(d.plan, a, b) }))
}
/** Drag & Drop: auf einen Tag ziehen, die anderen rücken nach (siehe plan.ts) */
export function insertPlanEntry(from: PlanRef, to: string) {
  updateActive((d) => ({ ...d, plan: insertPlan(d.plan, from, to) }))
}

// ---------- Einkaufsliste ----------

export function addToShopping(items: NewShoppingItem[]) {
  updateActive((d) => ({ ...d, shopping: mergeShopping(d.shopping, items, (it) => ({ ...it, id: newId('s'), done: false })) }))
}
/** Offener Eintrag, zu dem dieses Rezept die Zutat beigetragen hat */
export function findShoppingFor(list: ShoppingItem[], name: string, recipeId: string) {
  return list.find((x) => !x.done && norm(x.name) === norm(name) && (x.recipes ?? []).includes(recipeId))
}

/**
 * Zutat eines Rezepts wieder von der Liste nehmen. Stammt der Eintrag auch aus anderen
 * Rezepten, bleibt er stehen (die Mengen lassen sich nicht sauber auseinanderrechnen).
 */
export function unshopIngredient(name: string, recipeId: string): boolean {
  const item = findShoppingFor(activeData(getState()).shopping, name, recipeId)
  if (!item || (item.recipes ?? []).some((r) => r !== recipeId)) return false
  removeShopping(item.id)
  return true
}

/** Einträge abhaken – nicht umschalten: was inzwischen (z. B. per Abgleich) abgehakt wurde, bleibt es */
export function markShoppingDone(ids: string[]) {
  const done = new Set(ids)
  updateActive((d) => ({ ...d, shopping: d.shopping.map((x) => (done.has(x.id) ? { ...x, done: true } : x)) }))
}
export function toggleShopping(id: string) {
  updateActive((d) => ({ ...d, shopping: d.shopping.map((x) => (x.id === id ? { ...x, done: !x.done } : x)) }))
}
export function removeShopping(id: string) {
  updateActive((d) => ({ ...d, shopping: d.shopping.filter((x) => x.id !== id) }))
}
export function clearDoneShopping() {
  updateActive((d) => ({ ...d, shopping: d.shopping.filter((x) => !x.done) }))
}

// ---------- Immer im Haus ----------

/** Vorratsliste der aktiven Sammlung ersetzen (wird mit dem Repo abgeglichen) */
export function setPantry(list: string[]) {
  updateActive((d) => ({ ...d, pantry: cleanPantry(list) }), { persist: 'now' })
}

// ---------- Zurücksetzen ----------

export async function resetAll() {
  // laufende Abgleiche und verzögertes Speichern dürfen die gelöschten Daten nicht zurückschreiben
  resetting = true
  clearTimeout(saveTimer)
  saveTimer = undefined
  timers.forEach((timer) => clearTimeout(timer))
  try {
    await clear()
  } catch (e) {
    resetting = false
    throw e
  }
  try {
    localStorage.removeItem(THEME_KEY)
  } catch {
    // nicht verfügbar: dann gibt es auch nichts zu löschen
  }
  location.reload()
}
