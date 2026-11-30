// „Fehlende Angaben vorschlagen“: Der Worker (/ai/details) schätzt Schwierigkeit, Zeit, Kategorie,
// Stichwörter, Ernährungsformen und Allergene und ordnet jede Zutat einem Lebensmittel der
// Schweizer Nährwertdatenbank zu. Die Nährwerte pro Portion rechnet die App daraus selbst.
// Übernommen wird nur in Felder, die noch leer sind.
import type { BringLink } from './bring.ts'
import { numText, type RecipeDraft } from './edit.ts'
import type { EditableFields } from './edit.ts'
import { ingredientLine } from './export.ts'
import { ALLERGENS, DIETS, type Allergen, type Diet, type Difficulty, type Ingredient, type Nutrition } from './model.ts'
import { candidates, knownGrams, loadFoods, nutritionPerServing, type Food } from './nutrition.ts'
import { ImportError, workerFetch } from './recipeImport.ts'
import { t } from './i18n.ts'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** so viele Lebensmittel pro Zutat bekommt die KI zur Auswahl */
const CANDIDATES = 8
const MAX_GRAMS = 20_000

export interface IngredientMatch {
  line: string
  food?: Food
  /** Gewicht der Zutat im ganzen Rezept */
  grams?: number
  /** Gewicht aus Menge und Einheit berechnet (g, ml …) statt von der KI geschätzt */
  exact: boolean
}

export interface Suggestions {
  difficulty?: Difficulty
  time_min?: number
  category?: string
  tags: string[]
  diet: Diet[]
  allergens: Allergen[]
  /** pro Portion, aus den Zuordnungen berechnet */
  nutrition?: Nutrition
  matches: IngredientMatch[]
  /** Quellenangabe der Nährwerttabelle */
  source: string
}

/** Felder, die vorgeschlagen werden können */
export const SUGGEST_KEYS = ['difficulty', 'time', 'category', 'tags', 'diet', 'allergens', 'nutrition'] as const
export type SuggestKey = (typeof SUGGEST_KEYS)[number]

/** welche dieser Felder im Formular noch leer sind */
export function missingKeys(d: RecipeDraft): SuggestKey[] {
  const empty: Record<SuggestKey, boolean> = {
    difficulty: d.difficulty == null,
    time: !d.time.trim(),
    category: !d.category.trim(),
    tags: !d.tags.trim(),
    diet: d.diet.length === 0,
    allergens: d.allergens.length === 0,
    nutrition: ![d.kcal, d.fat, d.carbs, d.protein].some((x) => x.trim()),
  }
  return SUGGEST_KEYS.filter((k) => empty[k])
}

/** was die App an den Worker schickt (pro Zutat die Auswahl aus der Nährwerttabelle) */
export function detailsRequest(fields: EditableFields, foods: Food[], categories: string[]) {
  const items = fields.ingredients.flatMap((s) => s.items)
  const cands = items.map((i) => candidates(foods, i.name, CANDIDATES))
  return {
    items,
    cands,
    body: {
      name: fields.name,
      servings: `${fields.servings.amount} ${fields.servings.unit}`,
      ...(fields.description ? { description: fields.description } : {}),
      ingredients: items.map((it, k) => ({ line: ingredientLine(it), candidates: cands[k].map((f) => [f.id, f.name]) })),
      steps: fields.steps.flatMap((s) => s.steps),
      categories,
    },
  }
}

const positive = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined)

/** Antwort des Workers prüfen und mit der Nährwerttabelle verrechnen */
export function parseDetails(
  d: unknown, items: Ingredient[], cands: Food[][], servings: number, categories: string[], source: string,
): Suggestions {
  if (!isObj(d)) throw new ImportError(t().aiImport.badOutput)
  const difficulty = typeof d.difficulty === 'number' && [1, 2, 3, 4].includes(d.difficulty) ? (d.difficulty as Difficulty) : undefined
  // erst runden, dann prüfen: 0,3 min wäre sonst ein leerer Vorschlag
  const time = positive(typeof d.time_min === 'number' ? Math.round(d.time_min) : undefined, 60 * 24 * 14)
  const wanted = typeof d.category === 'string' ? d.category.trim().toLowerCase() : ''
  const category = wanted ? categories.find((c) => c.toLowerCase() === wanted) : undefined
  const tags = [...new Set(arr(d.tags).flatMap((x) => (typeof x === 'string' && x.trim() && x.trim().length <= 30 ? [x.trim()] : [])))].slice(0, 5)
  const diet = DIETS.filter((x) => arr(d.diet).includes(x))
  const allergens = ALLERGENS.filter((x) => arr(d.allergens).includes(x))

  const byIndex = new Map<number, Json>()
  for (const e of arr(d.ingredients)) if (isObj(e) && typeof e.i === 'number') byIndex.set(e.i, e)
  const matches: IngredientMatch[] = items.map((it, k) => {
    const e = byIndex.get(k + 1)
    // nur Lebensmittel aus der eigenen Auswahl – keine erfundenen IDs
    const food = cands[k].find((f) => f.id === e?.food)
    const exact = knownGrams(it, food)
    // 0 g ist eine Antwort (Wasser, kaum der Rede wert) – nicht dasselbe wie „keine Schätzung“
    const estimate = typeof e?.grams === 'number' && e.grams >= 0 && e.grams <= MAX_GRAMS ? e.grams : undefined
    const grams = exact ?? estimate
    return { line: ingredientLine(it), ...(food ? { food } : {}), ...(grams != null ? { grams } : {}), exact: exact != null }
  })
  const rows = matches.flatMap((m) => (m.food && m.grams ? [{ food: m.food, grams: m.grams }] : []))
  const nutrition = nutritionPerServing(rows, servings)
  return {
    ...(difficulty ? { difficulty } : {}),
    ...(time ? { time_min: time } : {}),
    ...(category ? { category } : {}),
    tags, diet, allergens,
    ...(nutrition ? { nutrition } : {}),
    matches,
    source,
  }
}

/**
 * Zutaten, die in den Nährwerten fehlen: ohne passendes Lebensmittel (bei nennenswerter Menge) oder
 * ohne Gewicht. 0 g (Wasser, laut KI nicht der Rede wert) und Kleinstmengen bleiben ungenannt.
 */
export const unmatched = (s: Suggestions) => s.matches.filter((m) =>
  m.grams !== 0 && (m.food ? m.grams == null : m.grams == null || m.grams >= 5))

/** Vorschläge über den Worker holen */
export async function suggestDetails(link: BringLink, fields: EditableFields, categories: string[], signal?: AbortSignal): Promise<Suggestions> {
  const { foods, source } = await loadFoods()
  const { items, cands, body } = detailsRequest(fields, foods, categories)
  const res = await workerFetch(link, '/ai/details', signal, body)
  const data = (await res.json().catch(() => ({}))) as { details?: unknown }
  return parseDetails(data.details, items, cands, fields.servings.amount, categories, source)
}

/** welche Vorschläge es für die leeren Felder überhaupt gibt */
export function availableKeys(s: Suggestions, missing: SuggestKey[]): SuggestKey[] {
  const has: Record<SuggestKey, boolean> = {
    difficulty: s.difficulty != null,
    time: s.time_min != null,
    category: !!s.category,
    tags: s.tags.length > 0,
    diet: s.diet.length > 0,
    allergens: s.allergens.length > 0,
    nutrition: !!s.nutrition,
  }
  return missing.filter((k) => has[k])
}

/** gewählte Vorschläge in den Entwurf übernehmen – nur in Felder, die noch leer sind */
export function applySuggestions(d: RecipeDraft, s: Suggestions, keys: Iterable<SuggestKey>): RecipeDraft {
  const missing = new Set(missingKeys(d))
  const next = { ...d }
  for (const k of keys) {
    if (!missing.has(k)) continue
    if (k === 'difficulty' && s.difficulty) next.difficulty = s.difficulty
    if (k === 'time' && s.time_min) next.time = numText(s.time_min)
    if (k === 'category' && s.category) next.category = s.category
    if (k === 'tags' && s.tags.length) next.tags = s.tags.join(', ')
    if (k === 'diet' && s.diet.length) next.diet = [...s.diet]
    if (k === 'allergens' && s.allergens.length) next.allergens = [...s.allergens]
    if (k === 'nutrition' && s.nutrition) {
      next.kcal = numText(s.nutrition.kcal)
      next.fat = numText(s.nutrition.fat)
      next.carbs = numText(s.nutrition.carbs)
      next.protein = numText(s.nutrition.protein)
    }
  }
  return next
}
