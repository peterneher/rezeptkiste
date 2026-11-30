// Zentraler App-Zustand, lokal in IndexedDB gespeichert, mit Abgleich verbundener Sammlungen.
import { useSyncExternalStore } from 'react'
import { get, set, del, clear } from 'idb-keyval'
import type { Allergen, Collection, Diet, Difficulty, PlanEntry, Recipe, ShoppingItem } from './model.ts'
import { newId, today } from './model.ts'
import { emptyMeta, rebase, syncCollection, type CollectionData, type ImageStore, type SyncMeta } from './sync/engine.ts'
import { GitHubBackend } from './sync/github.ts'
import { SyncError } from './sync/backend.ts'
import { THEME_KEY } from './theme.ts'
import { SORT_KEYS } from './query.ts'
import { t } from './i18n.ts'
import { mergeShopping, norm, type NewShoppingItem } from './shop.ts'
import { cleanPantry } from './pantry.ts'
import { insertPlanEntry as insertPlan, movePlanEntry as movePlan, swapPlanEntries as swapPlan, type PlanRef } from './plan.ts'

export type { CollectionData }

export type SortKey = 'name' | 'group' | 'newest' | 'time' | 'difficulty' | 'cooked' | 'random'

export interface Filters {
  category?: string
  tags: string[]
  diet: Diet[]
  without: Allergen[]
  difficulty?: Difficulty
  maxTime?: number
}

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

const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** 'debounced': kurz sammeln (z.B. Abhaken), 'now': sofort (Import, neue Rezepte) */
function emit(persist: false | 'debounced' | 'now' = 'debounced') {
  listeners.forEach((l) => l())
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
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => selector(state),
  )
}

export const getState = () => state
export const activeData = (s: State) => s.data[s.active] ?? EMPTY
const EMPTY = emptyData()
export const activeCollection = (s: State) => s.collections.find((c) => c.id === s.active) ?? s.collections[0]

// ---------- Rezepte ----------

export function addRecipes(recipes: Recipe[], collectionId = state.active) {
  updateData(collectionId, (d) => ({ ...d, recipes: [...d.recipes, ...recipes] }), { persist: 'now' })
}

export function saveRecipe(recipe: Recipe) {
  const r = { ...recipe, updated: today() }
  // Bildänderungen sofort sichern: sonst verweist der Zustand nach schnellem Neuladen nicht auf das schon gespeicherte Bild
  const before = activeData(state).recipes.find((x) => x.id === r.id)
  const imagesChanged = before?.images.join() !== r.images.join()
  updateActive((d) => {
    const exists = d.recipes.some((x) => x.id === r.id)
    return { ...d, recipes: exists ? d.recipes.map((x) => (x.id === r.id ? r : x)) : [...d.recipes, r] }
  }, { persist: imagesChanged ? 'now' : 'debounced' })
}

export function deleteRecipe(id: string) {
  if (isReadOnly(state)) return
  const r = activeData(state).recipes.find((x) => x.id === id)
  r?.images.forEach((k) => deleteImage(k))
  updateActive((d) => ({ ...d, recipes: d.recipes.filter((x) => x.id !== id) }))
}

export function markCooked(id: string) {
  updateActive((d) => ({ ...d, recipes: d.recipes.map((x) => (x.id === id ? { ...x, lastCooked: new Date().toISOString() } : x)) }), { local: true })
}

export function copyRecipeTo(id: string, collectionId: string) {
  const r = activeData(state).recipes.find((x) => x.id === id)
  if (!r) return
  addRecipes([{ ...structuredClone(r), id: newId('r'), images: [], lastCooked: undefined }], collectionId)
}

// ---------- Bilder ----------

const imageUrls = new Map<string, string>()

export async function storeImage(file: Blob): Promise<string> {
  const blob = await downscale(file, IMAGE_MAX_PX)
  const key = newId('img')
  await set('img:' + key, blob)
  return key
}

/**
 * Bild als neues Bild kopieren. Der Abgleich legt nur ein *neues* Hauptbild als image.jpg ab – wird
 * ein schon abgeglichenes Bild zum Hauptbild, braucht es eine Kopie. Neu kodiert, damit sie eigene
 * Bytes hat: Andere Geräte ordnen Bilder nach dem Inhalt zu (z. B. nach einer Ordner-Umbenennung).
 */
export async function duplicateImage(key: string): Promise<string | undefined> {
  const blob = (await get('img:' + key)) as Blob | undefined
  return blob ? storeImage(blob) : undefined
}

export async function imageUrl(key: string): Promise<string | undefined> {
  if (imageUrls.has(key)) return imageUrls.get(key)
  const blob = (await get('img:' + key)) as Blob | undefined
  if (!blob) return undefined
  const url = URL.createObjectURL(blob)
  imageUrls.set(key, url)
  return url
}

export async function deleteImage(key: string) {
  await del('img:' + key)
  const url = imageUrls.get(key)
  if (url) URL.revokeObjectURL(url)
  imageUrls.delete(key)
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
    const b = (await get('img:' + key)) as Blob | undefined
    return b ? new Uint8Array(await b.arrayBuffer()) : undefined
  },
  store: async (bytes) => {
    const key = newId('img')
    await set('img:' + key, new Blob([bytes as BlobPart], { type: 'image/jpeg' }))
    return key
  },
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
export function clearFilters() {
  update((s) => ({ ...s, filters: emptyFilters(), search: '' }), false)
}
export function toggleIn<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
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
  for (const r of state.data[id]?.recipes ?? []) for (const k of r.images) await deleteImage(k)
  await del(secretKey(id))
  await del(metaKey(id))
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
    if (!collectionById(state, id)?.repo || resetting) return // inzwischen getrennt bzw. alles gelöscht
    // erst die Daten sichern, dann den Abgleich-Stand – so geht bei einem Absturz nichts verloren
    update((s) => ({
      ...s,
      collections: s.collections.map((x) => (x.id === id ? { ...x, ...res.collection } : x)),
      data: { ...s.data, [id]: rebase(snapshot, res.data, s.data[id] ?? emptyData()) },
    }), false)
    await save()
    if (resetting) return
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
  updateActive((d) => ({ ...d, plan: { ...d.plan, [date]: [...(d.plan[date] ?? []), { ...entry, id: newId('p') }] } }))
}
export function removePlanEntry(date: string, id: string) {
  updateActive((d) => {
    const list = (d.plan[date] ?? []).filter((e) => e.id !== id)
    const plan = { ...d.plan }
    if (list.length) plan[date] = list
    else delete plan[date]
    return { ...d, plan }
  })
}
export function updatePlanEntry(date: string, id: string, patch: Partial<PlanEntry>) {
  updateActive((d) => ({ ...d, plan: { ...d.plan, [date]: (d.plan[date] ?? []).map((e) => (e.id === id ? { ...e, ...patch } : e)) } }))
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
