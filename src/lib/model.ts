// Datenmodell der App. Entspricht docs/FORMAT.md, aber normalisiert:
// Zutaten und Schritte liegen immer als Abschnitte vor (title '' = ohne Überschrift).

export const DIETS = ['vegan', 'vegetarian', 'pescetarian', 'gluten-free', 'lactose-free', 'sugar-free', 'low-carb'] as const
export type Diet = (typeof DIETS)[number]

export const ALLERGENS = [
  'gluten', 'crustaceans', 'egg', 'fish', 'peanuts', 'soy', 'milk',
  'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs',
] as const
export type Allergen = (typeof ALLERGENS)[number]

export type Difficulty = 1 | 2 | 3 | 4

export interface Ingredient {
  amount?: number
  unit?: string
  name: string
  note?: string
}

export interface IngredientSection {
  title: string
  items: Ingredient[]
}

export interface StepSection {
  title: string
  steps: string[]
}

export interface Nutrition {
  kcal?: number
  fat?: number
  carbs?: number
  protein?: number
}

/** Bildnachweis für das Hauptbild (z. B. aus der Online-Bildsuche) */
export interface ImageCredit {
  author?: string
  license?: string
  /** Seite, von der das Bild stammt */
  url?: string
}

export interface Recipe {
  id: string
  slug: string
  name: string
  description?: string
  category?: string
  servings: { amount: number; unit: string }
  time_min?: number
  difficulty?: Difficulty
  tags: string[]
  diet: Diet[]
  allergens: Allergen[]
  nutrition_per_serving?: Nutrition
  source?: string
  created: string
  updated: string
  ingredients: IngredientSection[]
  steps: StepSection[]
  tips?: string
  /** Nachweis für das Hauptbild (images[0]), wenn es aus einer fremden Quelle stammt */
  image_credit?: ImageCredit
  /** Schlüssel der Bilder im Bildspeicher, erstes = Hauptbild */
  images: string[]
  /** lokal: wann zuletzt im Kochmodus geöffnet */
  lastCooked?: string
  /** lokal: Favorit, steht in der Galerie immer vorn */
  favorite?: boolean
}

export interface Collection {
  id: string
  name: string
  icon: string
  categories: string[]
  /** z.B. "benutzername/meine-rezepte" – noch nicht verbunden: undefined */
  repo?: string
  branch?: string
  /** 'read' = nur ansehen: Änderungen sind auf dem Gerät gesperrt und werden nie hochgeladen */
  mode?: 'write' | 'read'
}

export interface PlanEntry {
  id: string
  meal: string
  recipe?: string
  text?: string
  servings?: number
}

/** Schlüssel: ISO-Datum YYYY-MM-DD */
export type Plan = Record<string, PlanEntry[]>

export interface ShoppingItem {
  id: string
  name: string
  amount?: number
  unit?: string
  done: boolean
  recipes?: string[]
}

export const today = () => new Date().toISOString().slice(0, 10)

export function newId(prefix: string) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return prefix + '-' + Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .normalize('NFKD').replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'rezept'
  )
}

export const allIngredients = (r: Pick<Recipe, 'ingredients'>) => r.ingredients.flatMap((s) => s.items)
export const allSteps = (r: Pick<Recipe, 'steps'>) => r.steps.flatMap((s) => s.steps)
