import type { Allergen, Diet, Difficulty } from './model.ts'

export const DIET_LABELS: Record<Diet, { name: string; icon: string }> = {
  vegan: { name: 'Vegan', icon: '🌱' },
  vegetarian: { name: 'Vegetarisch', icon: '🥗' },
  pescetarian: { name: 'Pescetarisch', icon: '🐟' },
  'gluten-free': { name: 'Glutenfrei', icon: '🌾' },
  'lactose-free': { name: 'Laktosefrei', icon: '🥛' },
  'sugar-free': { name: 'Zuckerfrei', icon: '🍭' },
  'low-carb': { name: 'Low Carb', icon: '🥦' },
}

export const ALLERGEN_LABELS: Record<Allergen, { name: string; icon: string }> = {
  gluten: { name: 'Gluten', icon: '🌾' },
  crustaceans: { name: 'Krebstiere', icon: '🦐' },
  egg: { name: 'Eier', icon: '🥚' },
  fish: { name: 'Fisch', icon: '🐟' },
  peanuts: { name: 'Erdnüsse', icon: '🥜' },
  soy: { name: 'Soja', icon: '🫘' },
  milk: { name: 'Milch', icon: '🥛' },
  nuts: { name: 'Nüsse', icon: '🌰' },
  celery: { name: 'Sellerie', icon: '🥬' },
  mustard: { name: 'Senf', icon: '🟡' },
  sesame: { name: 'Sesam', icon: '🟤' },
  sulphites: { name: 'Sulfite', icon: '🍷' },
  lupin: { name: 'Lupinen', icon: '🌼' },
  molluscs: { name: 'Weichtiere', icon: '🐚' },
}

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  1: 'sehr leicht',
  2: 'leicht',
  3: 'mittel',
  4: 'schwer',
}

export function formatTime(min?: number) {
  if (!min) return ''
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${m} min` : `${h} h`
}

/** Emoji als Platzhalter-Bild, abgeleitet aus Tags/Kategorie */
export function recipeEmoji(r: { tags: string[]; category?: string; name: string }) {
  const hay = [...r.tags, r.category ?? '', r.name].join(' ').toLowerCase()
  const map: [RegExp, string][] = [
    [/pizza/, '🍕'], [/burger/, '🍔'], [/sushi|japanisch/, '🍣'], [/pasta|nudel|lasagne|spaghetti/, '🍝'],
    [/curry|indisch/, '🍛'], [/suppe|eintopf/, '🍲'], [/salat/, '🥗'], [/fisch|lachs|meeresfr/, '🐟'],
    [/hähnchen|huhn|chicken/, '🍗'], [/rind|steak|lamm|wild/, '🥩'], [/hack|schwein/, '🍖'],
    [/käsekuchen|cheesecake|kuchen|torte/, '🍰'], [/brot|brötchen|bun|zopf|toast/, '🍞'],
    [/waffel|pfannkuchen|frühstück/, '🥞'], [/dessert|süß|schoko/, '🍮'], [/sauce|dip|pesto/, '🥣'],
    [/reis|bowl/, '🍚'], [/mexikan|taco|fajita/, '🌮'], [/kartoffel/, '🥔'], [/pilz/, '🍄'],
    [/ei\b|eier/, '🍳'], [/gemüse|vegan|vegetar/, '🥦'], [/snack/, '🥨'],
  ]
  return map.find(([re]) => re.test(hay))?.[1] ?? '🍽️'
}

/** stabile Farbton-Verschiebung pro Rezept (−30…30°) um den Grundton des Farbthemas (für Platzhalter) */
export function recipeHueShift(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360
  return (h % 61) - 30
}
