// Import des JSON-Exports der bisherigen Rezept-App (rezepte-stand-neu.json)
import type { Allergen, Diet, Difficulty, Ingredient, IngredientSection, Recipe, StepSection } from './model.ts'
import { newId, slugify, today } from './model.ts'

interface LegacyRecipe {
  name: string
  description?: string | null
  category_name?: string | null
  create_date?: string | null
  source_url?: string | null
  time?: string | null
  persons?: string | null
  difficulty_name?: string | null
  steps?: { order_no: number; description: string; section: string | null }[]
  ingredients?: { amount: string | null; order_no: number; section: string | null; unit_name: string | null; shortname: string }[]
  nutritionalValues?: { fat?: number; carbohydrates?: number; protein?: number; calories?: number } | null
  tags?: { display: string }[]
  labels?: { key: string; type: string }[]
}

const DIET_MAP: Record<string, Diet> = {
  vegan: 'vegan', vegetarian: 'vegetarian', pescetarian: 'pescetarian', gluten_free: 'gluten-free',
  lactose_free: 'lactose-free', sugar_free: 'sugar-free', low_carb: 'low-carb',
}
const ALLERGEN_MAP: Record<string, Allergen> = {
  contains_gluten: 'gluten', contains_crustaceans: 'crustaceans', contains_egg: 'egg', contains_fish: 'fish',
  contains_peanut: 'peanuts', contains_soy: 'soy', contains_milk: 'milk', contains_nuts: 'nuts',
  contains_celery: 'celery', contains_mustard: 'mustard', contains_sesame: 'sesame',
  contains_sulphite: 'sulphites', contains_lupin: 'lupin', contains_mollusc: 'molluscs',
}
const DIFFICULTY_MAP: Record<string, Difficulty> = { 'sehr leicht': 1, leicht: 2, 'geht so': 3, mittel: 3, schwer: 4 }

export function isLegacyExport(data: unknown): data is { recipes: LegacyRecipe[] } {
  return !!data && typeof data === 'object' && Array.isArray((data as { recipes?: unknown }).recipes) &&
    (data as { recipes: unknown[] }).recipes.every((r) => !!r && typeof r === 'object' && 'name' in r && 'ingredients' in r)
}

function splitNote(raw: string): { name: string; note?: string } {
  const m = raw.trim().match(/^(.+?)\s+\(([^()]+)\)$/)
  return m ? { name: m[1], note: m[2] } : { name: raw.trim() }
}

/** Aufeinanderfolgende Einträge mit gleichem Abschnitt zusammenfassen */
function group<T, U>(list: T[], sectionOf: (t: T) => string, map: (t: T) => U) {
  const out: { title: string; items: U[] }[] = []
  for (const t of list) {
    const title = sectionOf(t)
    const last = out[out.length - 1]
    if (last && last.title === title) last.items.push(map(t))
    else out.push({ title, items: [map(t)] })
  }
  return out
}

export function convertLegacy(lr: LegacyRecipe): Recipe {
  const persons = Number(lr.persons) || 4
  const category = lr.category_name ?? undefined
  // Gebäck: "Personen" sind in der alten App meist Stückzahlen
  const servingsUnit = category?.startsWith('Backen') && persons >= 8 ? 'Stück' : 'Portionen'

  const ingredients: IngredientSection[] = group(
    [...(lr.ingredients ?? [])].sort((a, b) => a.order_no - b.order_no),
    (i) => i.section?.trim() ?? '',
    (i): Ingredient => {
      const amount = i.amount != null && i.amount !== '' ? Number(i.amount) : undefined
      const unit = i.unit_name?.trim() || undefined
      return { ...(amount != null && !Number.isNaN(amount) ? { amount } : {}), ...(unit ? { unit } : {}), ...splitNote(i.shortname) }
    },
  )

  const steps: StepSection[] = group(
    [...(lr.steps ?? [])].sort((a, b) => a.order_no - b.order_no),
    (s) => s.section?.trim() ?? '',
    (s) => s.description.trim(),
  ).map((g) => ({ title: g.title, steps: g.items }))

  const nv = lr.nutritionalValues
  const created = lr.create_date?.slice(0, 10) ?? today()
  const labels = lr.labels ?? []

  return {
    id: newId('r'),
    slug: slugify(lr.name),
    name: lr.name.trim(),
    description: lr.description?.trim() || undefined,
    category,
    servings: { amount: persons, unit: servingsUnit },
    time_min: Number(lr.time) || undefined,
    difficulty: lr.difficulty_name ? DIFFICULTY_MAP[lr.difficulty_name] : undefined,
    tags: [...new Set((lr.tags ?? []).map((t) => t.display.trim()).filter(Boolean))],
    diet: labels.map((l) => DIET_MAP[l.key]).filter(Boolean),
    allergens: labels.map((l) => ALLERGEN_MAP[l.key]).filter(Boolean),
    nutrition_per_serving: nv && (nv.calories || nv.fat || nv.carbohydrates || nv.protein)
      ? { kcal: nv.calories, fat: nv.fat, carbs: nv.carbohydrates, protein: nv.protein }
      : undefined,
    source: lr.source_url || undefined,
    created,
    updated: created,
    ingredients: ingredients.map((g) => ({ title: g.title, items: g.items })),
    steps,
    images: [],
  }
}
