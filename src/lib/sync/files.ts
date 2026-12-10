// Wochenplan, Einkaufsliste und Vorrat <-> Dateien im Repo (docs/FORMAT.md)
import YAML from 'yaml'
import type { Plan, PlanEntry, ShoppingItem } from '../model.ts'
import { newId } from '../model.ts'
import { isoDate, isoWeek, parseDate } from '../dates.ts'
import { cleanPantry } from '../pantry.ts'

export const RECIPE_RE = /^recipes\/([^/]+)\/recipe\.md$/
export const IMAGE_RE = /^recipes\/([^/]+)\/(image(?:-(\d+))?\.(?:jpe?g|png|webp))$/i
export const PLAN_RE = /^plans\/(\d{4}-W\d{2})\.yaml$/
export const SHOPPING_PATH = 'shopping-list.yaml'
export const COLLECTION_PATH = 'collection.yaml'

export const recipeFolder = (slug: string) => `recipes/${slug}`
export const recipePath = (slug: string) => `${recipeFolder(slug)}/recipe.md`
/** Bild Nummer n in einem Rezeptordner: image.jpg (Hauptbild), image-2.jpg … */
export const imagePath = (folder: string, n = 1, ext = 'jpg') => `${folder}/${n > 1 ? `image-${n}` : 'image'}.${ext}`
/** Hauptbild (image.*) eines Rezepts? */
export const isMainImage = (path: string) => /\/image\.[a-z]+$/i.test(path)

/** jede Zeile einrücken (ohne Leerzeichen hinter dem letzten Zeilenumbruch) */
const indent = (text: string, pad: string) =>
  text.trimEnd().split('\n').map((l) => pad + l).join('\n') + '\n'

function flowItems(list: Record<string, unknown>[]) {
  // jede Zeile als { ... } – kompakt und gut diffbar
  const doc = new YAML.Document(list)
  YAML.visit(doc, { Map(_, node) { node.flow = true } })
  return doc.toString({ lineWidth: 0, flowCollectionPadding: true })
}

/** YAML-Inhalt als Objekt; alles andere (Liste, Text, leer) -> {} */
const asObject = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as Partial<T>

// ---------- Wochenplan ----------

export function weekKey(date: string) {
  const { year, week } = isoWeek(parseDate(date))
  return `${year}-W${String(week).padStart(2, '0')}`
}

export const planPath = (week: string) => `plans/${week}.yaml`

/** Plan in Wochendateien aufteilen */
export function planToFiles(plan: Plan): Record<string, string> {
  const weeks = new Map<string, Plan>()
  for (const [date, entries] of Object.entries(plan)) {
    if (!entries.length) continue
    const w = weekKey(date)
    if (!weeks.has(w)) weeks.set(w, {})
    weeks.get(w)![date] = entries
  }
  const out: Record<string, string> = {}
  for (const [w, days] of [...weeks].sort()) {
    let text = `week: ${w}\ndays:\n`
    for (const date of Object.keys(days).sort()) {
      const items = days[date].map((e) => clean({ id: e.id, meal: e.meal, recipe: e.recipe, text: e.text, servings: e.servings }))
      text += `  ${date}:\n` + indent(flowItems(items), '    ')
    }
    out[planPath(w)] = text
  }
  return out
}

export function parsePlanFile(text: string): Plan {
  const o = asObject(YAML.parse(text))
  const plan: Plan = {}
  for (const [rawDate, list] of Object.entries(asObject(o.days))) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : isoDate(new Date(rawDate))
    // unlesbares Datum überspringen – sonst entstünde eine Datei "plans/NaN-WNaN.yaml"
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(list)) continue
    const entries: PlanEntry[] = []
    for (const v of list) {
      if (!v || typeof v !== 'object') continue
      const e = v as Record<string, unknown>
      const recipe = typeof e.recipe === 'string' ? e.recipe : undefined
      const t = typeof e.text === 'string' ? e.text : undefined
      if (!recipe && !t) continue
      entries.push(clean({
        id: typeof e.id === 'string' ? e.id : newId('p'),
        meal: typeof e.meal === 'string' ? e.meal : 'Abendessen',
        recipe,
        text: t,
        servings: typeof e.servings === 'number' ? e.servings : undefined,
      }) as PlanEntry)
    }
    if (entries.length) plan[date] = entries
  }
  return plan
}

// ---------- Einkaufsliste ----------

export function shoppingToText(items: ShoppingItem[]): string {
  if (!items.length) return 'items: []\n'
  const rows = items.map((i) => clean({
    id: i.id, name: i.name, amount: i.amount != null ? Math.round(i.amount * 1000) / 1000 : undefined, unit: i.unit, done: i.done,
    recipes: i.recipes?.length ? i.recipes : undefined,
  }))
  return 'items:\n' + indent(flowItems(rows), '  ')
}

export function parseShopping(text: string): ShoppingItem[] {
  const o = asObject(YAML.parse(text))
  const out: ShoppingItem[] = []
  for (const v of Array.isArray(o.items) ? o.items : []) {
    if (!v || typeof v !== 'object') continue
    const i = v as Record<string, unknown>
    if (typeof i.name !== 'string' || !i.name.trim()) continue
    out.push(clean({
      id: typeof i.id === 'string' ? i.id : newId('s'),
      name: i.name.trim(),
      amount: typeof i.amount === 'number' ? i.amount : undefined,
      unit: typeof i.unit === 'string' ? i.unit : undefined,
      done: i.done === true,
      recipes: Array.isArray(i.recipes) ? i.recipes.filter((x): x is string => typeof x === 'string') : undefined,
    }) as ShoppingItem)
  }
  return out
}

/** leere Einkaufsliste (items: []) – gilt beim Abgleich wie „keine Datei“ */
export const isEmptyShopping = (text: string) => /^items: \[\]\s*$/.test(text)

// ---------- Immer im Haus (Vorrat) ----------

export const PANTRY_PATH = 'pantry.yaml'

export function pantryToText(list: string[]): string {
  return YAML.stringify({ pantry: list }, { lineWidth: 0 })
}

/** Liste aus pantry.yaml – aufgeräumt wie Eingaben in der App (cleanPantry) */
export function parsePantry(text: string): string[] {
  const o = asObject(YAML.parse(text))
  const list: unknown[] = Array.isArray(o.pantry) ? o.pantry : []
  return cleanPantry(list.map((v) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')))
}
