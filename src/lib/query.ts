// Suche, Filter und Sortierung der Rezeptliste (Galerie)
import type { Allergen, Diet, Difficulty, Recipe } from './model.ts'

export interface Filters {
  category?: string
  tags: string[]
  diet: Diet[]
  without: Allergen[]
  difficulty?: Difficulty
  maxTime?: number
}

/** Reihenfolge im Sortier-Menü; Namen: messages (labels.sort) */
export const SORT_KEYS = ['name', 'group', 'newest', 'time', 'difficulty', 'cooked', 'random'] as const
export type SortKey = (typeof SORT_KEYS)[number]

export function toggleIn<T>(list: T[], v: T) {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

/** Wert eines Filters: bei Listen (Tags, Ernährung, ohne Allergene) ein Eintrag, sonst der Wert selbst */
export type FilterValue<K extends keyof Filters> = NonNullable<Filters[K]> extends readonly (infer V)[] ? V : NonNullable<Filters[K]>

/** Filterwert an- bzw. abwählen: in Listen ergänzen/entfernen, sonst setzen – oder entfernen, wenn er schon gesetzt ist */
export function toggleFilterValue<K extends keyof Filters>(f: Filters, key: K, value: FilterValue<K>): Filters {
  const cur: unknown = f[key]
  return { ...f, [key]: Array.isArray(cur) ? toggleIn(cur, value) : cur === value ? undefined : value }
}

const fold = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')

// Rezepte werden nie verändert, nur ersetzt – der Suchtext lässt sich daher pro Objekt merken
const haystacks = new WeakMap<Recipe, string>()

function haystack(r: Recipe) {
  let h = haystacks.get(r)
  if (h === undefined) {
    h = fold(
      [r.name, r.description ?? '', r.category ?? '', ...r.tags, ...r.ingredients.flatMap((s) => s.items.map((i) => i.name))].join(' '),
    )
    haystacks.set(r, h)
  }
  return h
}

// Beim Filtern einer Liste ist die Suche für alle Rezepte dieselbe: nur einmal zerlegen
let lastSearch = ''
let lastTerms: string[] = []

function searchTerms(search: string) {
  if (search !== lastSearch) {
    lastSearch = search
    lastTerms = fold(search).split(/\s+/).filter(Boolean)
  }
  return lastTerms
}

export function matches(r: Recipe, f: Filters, search: string) {
  if (f.category && r.category !== f.category) return false
  if (f.tags.some((t) => !r.tags.includes(t))) return false
  if (f.diet.some((d) => !r.diet.includes(d))) return false
  if (f.without.some((a) => r.allergens.includes(a))) return false
  if (f.difficulty && (r.difficulty ?? 99) > f.difficulty) return false
  if (f.maxTime && (r.time_min ?? Infinity) > f.maxTime) return false
  const terms = searchTerms(search)
  if (terms.length) {
    const h = haystack(r)
    if (!terms.every((t) => h.includes(t))) return false
  }
  return true
}

function hash(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

const last = (v: number | undefined) => v ?? Number.POSITIVE_INFINITY

/** Rezepte sortieren; Favoriten stehen bei jeder Sortierung vorn (untereinander in derselben Reihenfolge) */
export function sortRecipes(list: Recipe[], sort: SortKey, seed: number) {
  const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name, 'de')
  const cmp: Record<SortKey, (a: Recipe, b: Recipe) => number> = {
    name: byName,
    // die Gruppen selbst bildet groupRecipes (lib/groups.ts); innerhalb einer Gruppe A–Z
    group: byName,
    newest: (a, b) => b.created.localeCompare(a.created) || byName(a, b),
    time: (a, b) => last(a.time_min) - last(b.time_min) || byName(a, b),
    difficulty: (a, b) => last(a.difficulty) - last(b.difficulty) || byName(a, b),
    cooked: (a, b) => (b.lastCooked ?? '').localeCompare(a.lastCooked ?? '') || byName(a, b),
    random: (a, b) => hash(a.id + seed) - hash(b.id + seed),
  }
  return [...list].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite) || cmp[sort](a, b))
}

/** alle Tags einer Rezeptliste, nach Häufigkeit */
export function tagCounts(recipes: Recipe[]) {
  const m = new Map<string, number>()
  recipes.forEach((r) => r.tags.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)))
  return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
}
