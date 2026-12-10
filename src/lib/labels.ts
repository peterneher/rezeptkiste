import type { Allergen, Diet, Difficulty } from './model.ts'
import { t } from './i18n.ts'

const DIET_ICONS: Record<Diet, string> = {
  vegan: '🌱', vegetarian: '🥗', pescetarian: '🐟', 'gluten-free': '🌾', 'lactose-free': '🥛', 'sugar-free': '🍭', 'low-carb': '🥦',
}

const ALLERGEN_ICONS: Record<Allergen, string> = {
  gluten: '🌾', crustaceans: '🦐', egg: '🥚', fish: '🐟', peanuts: '🥜', soy: '🫘', milk: '🥛',
  nuts: '🌰', celery: '🥬', mustard: '🟡', sesame: '🟤', sulphites: '🍷', lupin: '🌼', molluscs: '🐚',
}

/** Symbol und Name; der Name als Getter, damit er der aktuellen Sprache folgt */
const labelled = <K extends string>(icons: Record<K, string>, names: () => Record<K, string>) =>
  Object.fromEntries(
    (Object.keys(icons) as K[]).map((k) => [k, { icon: icons[k], get name() { return names()[k] } }]),
  ) as Record<K, { readonly name: string; readonly icon: string }>

export const DIET_LABELS = labelled(DIET_ICONS, () => t().labels.diets)
export const ALLERGEN_LABELS = labelled(ALLERGEN_ICONS, () => t().labels.allergens)

/** „🌱 Vegan“ – Symbol und Name */
export const dietLabel = (d: Diet) => `${DIET_LABELS[d].icon} ${DIET_LABELS[d].name}`
/** „🥜 Erdnüsse“ – Symbol und Name */
export const allergenLabel = (a: Allergen) => `${ALLERGEN_LABELS[a].icon} ${ALLERGEN_LABELS[a].name}`

export const difficultyLabel = (d: Difficulty) => t().labels.difficulty[d]

/** Name einer Mahlzeit im Wochenplan; gespeichert wird der deutsche Name (siehe docs/FORMAT.md) */
export const mealLabel = (meal: string) => t().labels.meals[meal] ?? meal
export const MEALS = ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack']
/** vorausgewählte Mahlzeit beim Planen */
export const DEFAULT_MEAL = 'Abendessen'
/** Reihenfolge der Mahlzeiten an einem Tag; unbekannte zuletzt */
export function mealOrder(meal: string) {
  const i = MEALS.indexOf(meal)
  return i < 0 ? 99 : i
}

export function formatTime(min?: number) {
  if (!min) return ''
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** Stichwort → Emoji; das erste passende gewinnt */
const EMOJI_RULES: [RegExp, string][] = [
  [/pizza/, '🍕'], [/burger/, '🍔'], [/sushi|japanisch/, '🍣'], [/pasta|nudel|lasagne|spaghetti/, '🍝'],
  [/curry|indisch/, '🍛'], [/suppe|eintopf/, '🍲'], [/salat/, '🥗'], [/fisch|lachs|meeresfr/, '🐟'],
  [/hähnchen|huhn|chicken/, '🍗'], [/rind|steak|lamm|wild/, '🥩'], [/hack|schwein/, '🍖'],
  [/käsekuchen|cheesecake|kuchen|torte/, '🍰'], [/brot|brötchen|bun|zopf|toast/, '🍞'],
  [/waffel|pfannkuchen|frühstück/, '🥞'], [/dessert|süß|schoko/, '🍮'], [/sauce|dip|pesto/, '🥣'],
  [/reis|bowl/, '🍚'], [/mexikan|taco|fajita/, '🌮'], [/kartoffel/, '🥔'], [/pilz/, '🍄'],
  [/ei\b|eier/, '🍳'], [/gemüse|vegan|vegetar/, '🥦'], [/snack/, '🥨'],
]

/** Emoji als Platzhalter-Bild, abgeleitet aus Tags/Kategorie */
export function recipeEmoji(r: { tags: string[]; category?: string; name: string }) {
  const hay = [...r.tags, r.category ?? '', r.name].join(' ').toLowerCase()
  return EMOJI_RULES.find(([re]) => re.test(hay))?.[1] ?? '🍽️'
}

/** stabile Farbton-Verschiebung pro Rezept (−30…30°) um den Grundton des Farbthemas (für Platzhalter) */
export function recipeHueShift(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360
  return (h % 61) - 30
}
