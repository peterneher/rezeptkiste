// Bearbeiten von Rezepten: Formular-Entwurf (nur Texte) <-> Rezept, inkl. Prüfung der Eingaben.
import type { Allergen, Diet, Difficulty, ImageCredit, Ingredient, IngredientSection, Nutrition, Recipe, StepSection } from './model.ts'
import { newId, today } from './model.ts'
import { getLang, t } from './i18n.ts'
import { stripNachBelieben } from './recipeImport.ts'
import { parseAmount } from './amount.ts'
import { httpUrl } from './url.ts'

export { parseAmount }

export interface IngredientDraft {
  key: string
  amount: string
  unit: string
  /** Name und Hinweis in einem Feld: "Mehl, gesiebt" */
  text: string
  /** ursprüngliche Menge, solange der Mengen-Text unverändert ist (keine Rundungsverluste) */
  raw?: { text: string; value: number }
  /** ursprünglicher Name/Hinweis, solange der Text unverändert ist (Namen mit Komma bleiben ganz) */
  rawText?: { text: string; name: string; note?: string }
}

export interface IngredientSectionDraft {
  key: string
  title: string
  items: IngredientDraft[]
}

export interface StepDraft {
  key: string
  text: string
}

export interface StepSectionDraft {
  key: string
  title: string
  steps: StepDraft[]
}

export interface RecipeDraft {
  name: string
  description: string
  category: string
  servingsAmount: string
  servingsUnit: string
  time: string
  difficulty?: Difficulty
  tags: string
  diet: Diet[]
  allergens: Allergen[]
  kcal: string
  protein: string
  carbs: string
  fat: string
  source: string
  tips: string
  ingredients: IngredientSectionDraft[]
  steps: StepSectionDraft[]
  /** Schlüssel der Bilder im Bildspeicher, erstes = Hauptbild (nicht Teil von EditableFields: das Formular speichert sie gesondert) */
  images: string[]
}

export type DraftErrors = Record<string, string>

let keyCounter = 0
/** stabile Schlüssel für React-Listen (Umsortieren) */
export const draftKey = () => `k${++keyCounter}`

// ---------- Mengen ----------

const AMOUNT_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3, useGrouping: false })

/** Menge für das Eingabefeld: deutsches Komma, höchstens 3 Nachkommastellen */
export function amountText(n?: number): string {
  if (n == null) return ''
  return AMOUNT_FORMAT.format(n)
}

/** Zahl ≥ 0 aus einem Eingabefeld; leer -> null; ungültig -> undefined */
function parseNumber(text: string): number | null | undefined {
  const s = text.trim()
  if (!s) return null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

export const numText = (n?: number) => (n == null ? '' : getLang() === 'de' ? String(n).replace('.', ',') : String(n))

// ---------- Rezept -> Entwurf ----------

/** leeres Rezept als Grundlage für „Neues Rezept“ (wird erst beim Speichern angelegt) */
export function blankRecipe(): Recipe {
  const d = today()
  return {
    id: newId('r'), slug: '', name: '', servings: { amount: 4, unit: t().editor.servingsUnit },
    tags: [], diet: [], allergens: [], created: d, updated: d, ingredients: [], steps: [], images: [],
  }
}

export const emptyIngredient = (): IngredientDraft => ({ key: draftKey(), amount: '', unit: '', text: '' })
export const emptyStep = (): StepDraft => ({ key: draftKey(), text: '' })

function ingredientDraft(i: Ingredient): IngredientDraft {
  const amount = amountText(i.amount)
  const text = i.note ? `${i.name}, ${i.note}` : i.name
  return {
    key: draftKey(),
    amount,
    unit: i.unit ?? '',
    text,
    raw: i.amount != null ? { text: amount, value: i.amount } : undefined,
    rawText: { text, name: i.name, note: i.note },
  }
}

export function toDraft(r: Recipe): RecipeDraft {
  const n = r.nutrition_per_serving ?? {}
  const ingredients: IngredientSectionDraft[] = r.ingredients.map((s) => ({
    key: draftKey(), title: s.title, items: s.items.map(ingredientDraft),
  }))
  const steps: StepSectionDraft[] = r.steps.map((s) => ({
    key: draftKey(), title: s.title, steps: s.steps.map((text) => ({ key: draftKey(), text })),
  }))
  // immer mindestens ein Abschnitt mit einer leeren Zeile zum Losschreiben
  if (!ingredients.length) ingredients.push({ key: draftKey(), title: '', items: [emptyIngredient()] })
  if (!steps.length) steps.push({ key: draftKey(), title: '', steps: [emptyStep()] })
  return {
    name: r.name,
    description: r.description ?? '',
    category: r.category ?? '',
    servingsAmount: numText(r.servings.amount),
    servingsUnit: r.servings.unit,
    time: numText(r.time_min),
    difficulty: r.difficulty,
    tags: r.tags.join(', '),
    diet: [...r.diet],
    allergens: [...r.allergens],
    kcal: numText(n.kcal),
    protein: numText(n.protein),
    carbs: numText(n.carbs),
    fat: numText(n.fat),
    source: r.source ?? '',
    tips: r.tips ?? '',
    ingredients,
    steps,
    images: [...r.images],
  }
}

// ---------- Entwurf -> Rezept ----------

const opt = (s: string) => s.trim() || undefined

/** Quelle als gültige Adresse; "chefkoch.de/…" bekommt https:// vorangestellt */
export function normalizeUrl(text: string): string | null | undefined {
  const s = text.trim()
  if (!s) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return httpUrl(s)?.href
  return !/\s/.test(s) && s.includes('.') ? httpUrl('https://' + s)?.href : undefined
}

/**
 * Entwurf in Felder eines Rezepts umwandeln. Leere Zeilen und Abschnitte entfallen.
 * Liefert entweder die Felder oder Fehlermeldungen (Schlüssel = Feld bzw. "ing:<key>").
 */
export function fromDraft(d: RecipeDraft): { fields: EditableFields; errors?: undefined } | { errors: DraftErrors; fields?: undefined } {
  const errors: DraftErrors = {}

  const name = d.name.trim()
  if (!name) errors.name = t().editor.errors.name

  const servings = parseNumber(d.servingsAmount)
  if (servings == null || !Number.isInteger(servings) || servings < 1) errors.servings = t().editor.errors.servings

  const time = parseNumber(d.time)
  if (time === undefined || (time != null && !Number.isInteger(time))) errors.time = t().editor.errors.time

  const nutrition: Nutrition = {}
  for (const k of ['kcal', 'protein', 'carbs', 'fat'] as const) {
    const v = parseNumber(d[k])
    if (v === undefined) errors[k] = t().editor.errors.number
    else if (v != null) nutrition[k] = v
  }

  const source = normalizeUrl(d.source)
  if (source === undefined) errors.source = t().editor.errors.source

  const ingredients: IngredientSection[] = []
  for (const s of d.ingredients) {
    const items: Ingredient[] = []
    for (const it of s.items) {
      const text = it.text.trim()
      let unit = it.unit.trim()
      if (!text && !unit && !it.amount.trim()) continue // leere Zeile
      const amount = it.raw && it.raw.text === it.amount.trim() ? it.raw.value : parseAmount(it.amount)
      if (amount === undefined) {
        errors[`ing:${it.key}`] = t().editor.errors.amount
        continue
      }
      // "Name, Hinweis": am ersten Komma trennen – außer der Text ist unverändert, dann bleibt
      // die ursprüngliche Aufteilung (sonst würde aus dem Namen "Salz, Pfeffer" Name + Hinweis)
      const kept = it.rawText?.text === text ? it.rawText : undefined
      const comma = text.indexOf(',')
      let nm = kept ? kept.name : (comma >= 0 ? text.slice(0, comma) : text).trim()
      let note = kept ? (kept.note ?? '') : comma >= 0 ? text.slice(comma + 1).trim() : ''
      // "n. B." im Namensfeld ("Salz n. B.") gehört ins Einheitenfeld – nur wenn Menge und Einheit leer sind
      if (!unit && amount == null) {
        const n = stripNachBelieben(nm)
        const h = stripNachBelieben(note)
        if (n !== undefined || h !== undefined) {
          unit = 'n.B.'
          nm = n ?? nm
          note = h ?? note
        }
      }
      if (!nm) {
        errors[`ing:${it.key}`] = t().editor.errors.ingredient
        continue
      }
      const ing: Ingredient = { name: nm }
      if (amount != null) ing.amount = amount
      if (unit) ing.unit = unit
      if (note) ing.note = note
      items.push(ing)
    }
    if (items.length) ingredients.push({ title: s.title.trim(), items })
  }

  const steps: StepSection[] = []
  for (const s of d.steps) {
    const list = s.steps.map((x) => x.text.trim()).filter(Boolean)
    if (list.length) steps.push({ title: s.title.trim(), steps: list })
  }

  if (Object.keys(errors).length) return { errors }

  return {
    fields: {
      name,
      description: opt(d.description),
      category: opt(d.category),
      servings: { amount: servings!, unit: d.servingsUnit.trim() || 'Portionen' },
      time_min: time || undefined,
      difficulty: d.difficulty,
      tags: [...new Set(d.tags.split(',').map((t) => t.trim()).filter(Boolean))],
      diet: d.diet,
      allergens: d.allergens,
      nutrition_per_serving: Object.keys(nutrition).length ? nutrition : undefined,
      source: source ?? undefined,
      tips: opt(d.tips),
      ingredients,
      steps,
    },
  }
}

export const EDITABLE = [
  'name', 'description', 'category', 'servings', 'time_min', 'difficulty', 'tags', 'diet', 'allergens',
  'nutrition_per_serving', 'source', 'tips', 'ingredients', 'steps',
] as const satisfies readonly (keyof Recipe)[]

export type EditableFields = Pick<Recipe, (typeof EDITABLE)[number]>

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Nur die tatsächlich geänderten Felder auf den aktuellen Stand übertragen.
 * So bleiben Änderungen erhalten, die während des Bearbeitens per Abgleich hereinkamen.
 */
export function applyEdit(current: Recipe, before: EditableFields, after: EditableFields): Recipe {
  const next: Recipe = { ...current }
  const out = next as unknown as Record<string, unknown>
  for (const k of EDITABLE) {
    if (same(before[k], after[k])) continue
    if (after[k] === undefined) delete out[k]
    else out[k] = after[k]
  }
  return next
}

export const changedFields = (before: EditableFields, after: EditableFields) => EDITABLE.filter((k) => !same(before[k], after[k]))

/**
 * Bilder aus dem Formular auf den aktuellen Stand übertragen (wie applyEdit, drei Wege): Entfernte
 * fallen weg, Hinzugefügte kommen hinten dazu, ein neu gewähltes Hauptbild nach vorn. Was der
 * Abgleich während des Bearbeitens geändert hat (Fotos eines anderen Geräts), bleibt erhalten –
 * sonst würde der nächste Abgleich es im Repo löschen.
 */
export function mergeImages(initial: string[], draft: string[], current: string[]): string[] {
  const removed = new Set(initial.filter((k) => !draft.includes(k)))
  const out = current.filter((k) => !removed.has(k))
  for (const k of draft) if (!initial.includes(k) && !out.includes(k)) out.push(k)
  const main = draft[0]
  if (main && main !== initial[0] && out.includes(main)) return [main, ...out.filter((k) => k !== main)]
  return out
}

/** Bildnachweis von `base` für diese Bilder – er gilt nur, solange das Hauptbild dasselbe ist */
export function mainImageCredit(images: readonly string[], base: Pick<Recipe, 'images' | 'image_credit'>): ImageCredit | undefined {
  return images[0] && images[0] === base.images[0] ? base.image_credit : undefined
}

/** Hat der Entwurf Inhalt – mindestens eine Zutat oder einen Schritt mit Text? */
export function draftHasContent(d: Pick<RecipeDraft, 'ingredients' | 'steps'>): boolean {
  return d.ingredients.some((s) => s.items.some((i) => i.text.trim())) || d.steps.some((s) => s.steps.some((x) => x.text.trim()))
}

// ---------- Listen umsortieren ----------

/** Liste, in der der Eintrag an Stelle i durch fn(Eintrag) ersetzt ist */
export const updateAt = <T>(list: readonly T[], i: number, fn: (x: T) => T): T[] => list.map((x, k) => (k === i ? fn(x) : x))

/** Liste mit `item` an Stelle `at` */
export const insertAt = <T>(list: readonly T[], at: number, item: T): T[] => [...list.slice(0, at), item, ...list.slice(at)]

/** Liste ohne den Eintrag an Stelle i */
export const removeAt = <T>(list: readonly T[], i: number): T[] => list.filter((_, k) => k !== i)

export function move<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length || from === to) return list
  const next = [...list]
  const [x] = next.splice(from, 1)
  next.splice(to, 0, x)
  return next
}

/** Stelle eines Eintrags in einer Liste mit Abschnitten */
export interface ItemPos { si: number; i: number }

/**
 * Eintrag an eine andere Stelle verschieben, auch in einen anderen Abschnitt.
 * `to.i` zählt in der Liste ohne den verschobenen Eintrag.
 */
export function moveTo<S, T>(secs: S[], get: (s: S) => T[], put: (s: S, l: T[]) => S, from: ItemPos, to: ItemPos): S[] {
  if (from.si === to.si && from.i === to.i) return secs
  const src = secs[from.si] && get(secs[from.si])
  if (!src || from.i < 0 || from.i >= src.length || !secs[to.si]) return secs
  const item = src[from.i]
  const without = updateAt(secs, from.si, (s) => put(s, removeAt(get(s), from.i)))
  return updateAt(without, to.si, (s) => {
    const l = get(s)
    return put(s, insertAt(l, Math.max(0, Math.min(to.i, l.length)), item))
  })
}

/**
 * Eintrag eine Stelle nach oben (dir = -1) oder unten (1); am Rand eines Abschnitts ans Ende
 * des vorigen bzw. an den Anfang des nächsten. Am Rand der ganzen Liste unverändert.
 */
export function moveBy<S, T>(secs: S[], get: (s: S) => T[], put: (s: S, l: T[]) => S, from: ItemPos, dir: -1 | 1): S[] {
  const i = from.i + dir
  if (secs[from.si] && i >= 0 && i < get(secs[from.si]).length) return moveTo(secs, get, put, from, { si: from.si, i })
  const next = secs[from.si + dir]
  return next ? moveTo(secs, get, put, from, { si: from.si + dir, i: dir < 0 ? get(next).length : 0 }) : secs
}

/** Zeilen eines Zutaten- bzw. Schritt-Abschnitts lesen und ersetzen (für moveTo/moveBy) */
export const ingItems = (s: IngredientSectionDraft): IngredientDraft[] => s.items
export const putIngItems = (s: IngredientSectionDraft, items: IngredientDraft[]): IngredientSectionDraft => ({ ...s, items })
export const stepItems = (s: StepSectionDraft): StepDraft[] => s.steps
export const putStepItems = (s: StepSectionDraft, steps: StepDraft[]): StepSectionDraft => ({ ...s, steps })

/** Lage eines Abschnitts beim Ziehen: Oberkante und die Mitten seiner Zeilen (ohne die gezogene) */
export interface DropZone { top: number; mids: number[] }

/**
 * Zielstelle für die Höhe y (Mitte der gezogenen Zeile): der Abschnitt, in dessen Bereich y liegt
 * (bis zum Beginn des nächsten), darin vor der ersten Zeile, deren Mitte tiefer liegt.
 */
export function dropTarget(zones: DropZone[], y: number): ItemPos {
  let si = 0
  for (let k = 1; k < zones.length; k++) if (y >= zones[k].top) si = k
  return { si, i: zones[si] ? zones[si].mids.filter((m) => m < y).length : 0 }
}
