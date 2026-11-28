// Zentraler App-Zustand, lokal in IndexedDB gespeichert.
// Der GitHub-Abgleich setzt später auf diesem Zustand auf.
import { useSyncExternalStore } from 'react'
import { get, set, del, clear } from 'idb-keyval'
import type { Allergen, Collection, Diet, Difficulty, Plan, PlanEntry, Recipe, ShoppingItem } from './model.ts'
import { newId, today } from './model.ts'

export interface CollectionData {
  recipes: Recipe[]
  plan: Plan
  shopping: ShoppingItem[]
}

export type SortKey = 'name' | 'newest' | 'time' | 'difficulty' | 'cooked' | 'random'

export interface Filters {
  category?: string
  tags: string[]
  diet: Diet[]
  without: Allergen[]
  difficulty?: Difficulty
  maxTime?: number
}

export type ViewMode = 'list' | 's' | 'm' | 'l'

interface Persisted {
  version: 1
  view: ViewMode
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
}

const KEY = 'rezeptkiste-state'
const emptyFilters = (): Filters => ({ tags: [], diet: [], without: [] })
const emptyData = (): CollectionData => ({ recipes: [], plan: {}, shopping: [] })

/** Startsammlung jeder neuen Installation: nur auf dem Gerät, ohne Sicherung */
const DEFAULT_COLLECTION: Collection = {
  id: 'privat',
  name: 'Privat',
  icon: '🔒',
  categories: ['Kochen & Braten', 'Backen & Süßspeisen', 'Saucen & Dips', 'Snacks'],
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
}

const listeners = new Set<() => void>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

/** 'debounced': kurz sammeln (z.B. Abhaken), 'now': sofort (Import, neue Rezepte) */
function emit(persist: false | 'debounced' | 'now' = 'debounced') {
  listeners.forEach((l) => l())
  if (!persist || !state.ready) return
  clearTimeout(saveTimer)
  if (persist === 'now') save()
  else saveTimer = setTimeout(save, 250)
}

async function save() {
  clearTimeout(saveTimer)
  saveTimer = undefined
  const { version, view, collections, defaultCollection, active, data } = state
  try {
    await set(KEY, { version, view, collections, defaultCollection, active, data } satisfies Persisted)
  } catch (e) {
    console.error('Speichern fehlgeschlagen', e)
  }
}

// Ausstehendes sofort speichern, wenn die App in den Hintergrund geht oder geschlossen wird
const flush = () => saveTimer !== undefined && save()
addEventListener('pagehide', flush)
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush())

export async function loadState() {
  try {
    const p = (await get(KEY)) as Persisted | undefined
    if (p?.version === 1) {
      state = { ...state, ...p }
      // ältere Stände ohne Standard-Sammlung: erste Sammlung nehmen
      if (!state.collections.some((c) => c.id === state.defaultCollection)) state.defaultCollection = state.collections[0].id
      // beim Start immer die Standard-Sammlung zeigen
      state.active = state.defaultCollection
    }
  } catch (e) {
    console.error('Laden fehlgeschlagen', e)
  }
  // dauerhaften Speicher anfragen, damit der Browser nichts wegräumt
  navigator.storage?.persist?.().catch(() => {})
  state = { ...state, ready: true }
  emit(false)
}

function update(fn: (s: State) => State, persist: false | 'debounced' | 'now' = 'debounced') {
  state = fn(state)
  emit(persist)
}

function updateActive(fn: (d: CollectionData) => CollectionData) {
  update((s) => ({ ...s, data: { ...s.data, [s.active]: fn(s.data[s.active] ?? emptyData()) } }))
}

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
  update((s) => {
    const d = s.data[collectionId] ?? emptyData()
    return { ...s, data: { ...s.data, [collectionId]: { ...d, recipes: [...d.recipes, ...recipes] } } }
  }, 'now')
}

export function saveRecipe(recipe: Recipe) {
  const r = { ...recipe, updated: today() }
  updateActive((d) => {
    const exists = d.recipes.some((x) => x.id === r.id)
    return { ...d, recipes: exists ? d.recipes.map((x) => (x.id === r.id ? r : x)) : [...d.recipes, r] }
  })
}

export function deleteRecipe(id: string) {
  const r = activeData(state).recipes.find((x) => x.id === id)
  r?.images.forEach((k) => deleteImage(k))
  updateActive((d) => ({ ...d, recipes: d.recipes.filter((x) => x.id !== id) }))
}

export function markCooked(id: string) {
  updateActive((d) => ({ ...d, recipes: d.recipes.map((x) => (x.id === id ? { ...x, lastCooked: new Date().toISOString() } : x)) }))
}

export function copyRecipeTo(id: string, collectionId: string) {
  const r = activeData(state).recipes.find((x) => x.id === id)
  if (!r) return
  addRecipes([{ ...structuredClone(r), id: newId('r'), lastCooked: undefined }], collectionId)
}

// ---------- Bilder ----------

const imageUrls = new Map<string, string>()

export async function storeImage(file: Blob): Promise<string> {
  const blob = await downscale(file, 1600)
  const key = newId('img')
  await set('img:' + key, blob)
  return key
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

async function downscale(file: Blob, max: number): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const f = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * f)
  canvas.height = Math.round(bmp.height * f)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  bmp.close()
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Bild konnte nicht umgewandelt werden'))), 'image/jpeg', 0.82))
}

// ---------- Filter, Suche, Sortierung ----------

export function setSearch(search: string) {
  update((s) => ({ ...s, search }), false)
}
export function setSort(sort: SortKey) {
  update((s) => ({ ...s, sort, randomSeed: sort === 'random' ? Math.random() : s.randomSeed }), false)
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
  update((s) => ({ ...s, collections: [...s.collections, c], data: { ...s.data, [c.id]: emptyData() } }))
  return c.id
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

// ---------- Einkaufsliste ----------

const norm = (s?: string) => (s ?? '').trim().toLowerCase()

/** kg -> g und l -> ml, damit sich gleiche Zutaten zusammenfassen lassen */
function baseUnit<T extends { amount?: number; unit?: string }>(it: T): T {
  const u = norm(it.unit)
  if (u === 'kg') return { ...it, unit: 'g', amount: it.amount != null ? it.amount * 1000 : undefined }
  if (u === 'l') return { ...it, unit: 'ml', amount: it.amount != null ? it.amount * 1000 : undefined }
  return it
}

export function addToShopping(items: Omit<ShoppingItem, 'id' | 'done'>[]) {
  updateActive((d) => {
    const list = [...d.shopping]
    for (const raw of items) {
      const it = baseUnit(raw)
      // gleiche, noch offene Zutat mit gleicher Einheit zusammenfassen
      const i = list.findIndex((x) => !x.done && norm(x.name) === norm(it.name) && norm(x.unit) === norm(it.unit))
      if (i >= 0) {
        const x = list[i]
        list[i] = {
          ...x,
          amount: x.amount != null && it.amount != null ? x.amount + it.amount : (x.amount ?? it.amount),
          recipes: [...new Set([...(x.recipes ?? []), ...(it.recipes ?? [])])],
        }
      } else list.push({ ...it, id: newId('s'), done: false })
    }
    return { ...d, shopping: list }
  })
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

// ---------- Zurücksetzen ----------

export async function resetAll() {
  await clear()
  location.reload()
}
