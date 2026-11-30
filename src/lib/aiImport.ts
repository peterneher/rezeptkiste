// Rezept aus Foto oder Text: Der Worker (bring-proxy/worker.js, /ai/*) liest Fotos mit einem
// KI-Modell ab (Texterkennung) und zerlegt Rezepttext in Titel, Zutaten und Schritte.
// Die Zutatenzeilen zerlegt danach dieselbe Logik wie beim Webseiten-Import (parseIngredient),
// damit Mengen und Einheiten überall gleich behandelt werden.
import type { BringLink } from './bring.ts'
import { blankRecipe } from './edit.ts'
import type { Ingredient, IngredientSection, Recipe, StepSection } from './model.ts'
import { slugify } from './model.ts'
import { t } from './i18n.ts'
import { cleanText, ImportError, parseIngredient, workerFetch } from './recipeImport.ts'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const line = (v: unknown, max: number) => (typeof v === 'string' ? cleanText(v).replace(/\s*\n\s*/g, ' ').slice(0, max) : '')

/** so viel Text schickt die App höchstens an den Worker (der Worker begrenzt ebenso) */
export const MAX_TEXT = 20_000
const MAX_SECTIONS = 20
const MAX_LINES = 100

/** "1. Mehl sieben" -> "Mehl sieben": Nummerierung, die das Modell trotz Anweisung mitliefert */
const stripNumber = (s: string) => s.replace(/^(?:\d{1,2}[.)]|[-•*·])\s+/, '')

function sections<T>(v: unknown, key: 'items' | 'steps', map: (s: string) => T | null): { title: string; list: T[] }[] {
  const out: { title: string; list: T[] }[] = []
  for (const sec of arr(v).slice(0, MAX_SECTIONS)) {
    // auch eine flache Liste von Zeilen hinnehmen
    const lines = typeof sec === 'string' ? [sec] : isObj(sec) ? arr(sec[key]) : []
    // Zeilen nicht kürzen: ein langer Schritt (Fließtext von der Karte) soll vollständig ankommen
    const list = lines.slice(0, MAX_LINES).map((x) => map(stripNumber(line(x, MAX_TEXT)))).filter((x): x is T => x != null)
    if (!list.length) continue
    const title = isObj(sec) ? line(sec.title, 80) : ''
    // flache Zeilen und Abschnitte ohne Titel hintereinander zusammenfassen
    const last = out[out.length - 1]
    if (!title && last && !last.title) last.list.push(...list)
    else out.push({ title, list })
  }
  // eine einzige Überschrift wie „Zutaten“ oder „Zubereitung“ bringt nichts (wie beim Webseiten-Import)
  if (out.length === 1 && GENERIC_TITLE.test(out[0].title)) out[0].title = ''
  return out
}

const GENERIC_TITLE = /^(zutaten|zubereitung|anleitung|ingredients|instructions?|method|directions?)$/i

export const positive = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined)

/** Antwort von /ai/recipe -> Rezept der Rezeptkiste. Ohne Zutaten und Schritte: ImportError (kein Rezept erkannt). */
export function fromAiRecipe(data: unknown): Recipe {
  if (!isObj(data)) throw new ImportError(t().aiImport.noRecipe)
  const ingredients: IngredientSection[] = sections<Ingredient>(data.ingredients, 'items', (s) => (s ? parseIngredient(s) : null))
    .map((s) => ({ title: s.title, items: s.list }))
  const steps: StepSection[] = sections<string>(data.steps, 'steps', (s) => s || null)
    .map((s) => ({ title: s.title, steps: s.list }))
  if (!ingredients.length && !steps.length) throw new ImportError(t().aiImport.noRecipe)

  const base = blankRecipe()
  const name = line(data.name, 120) || t().importRecipe.untitled
  const description = typeof data.description === 'string' ? cleanText(data.description).slice(0, 1000) : ''
  const amount = positive(data.servings, 1000)
  const unit = line(data.servingsUnit, 30)
  const time = positive(data.time_min, 60 * 24 * 14)
  return {
    ...base,
    name,
    slug: slugify(name),
    ...(description ? { description } : {}),
    servings: { amount: amount ?? base.servings.amount, unit: (amount && unit) || base.servings.unit },
    ...(time ? { time_min: Math.round(time) } : {}),
    ingredients,
    steps,
  }
}

/** Foto (als Data-URL, schon verkleinert) über den Worker abschreiben lassen */
export async function readPhoto(link: BringLink, dataUrl: string, signal?: AbortSignal): Promise<string> {
  const res = await workerFetch(link, '/ai/ocr', signal, { image: dataUrl })
  const data = (await res.json().catch(() => ({}))) as { text?: unknown }
  return typeof data.text === 'string' ? data.text.trim() : ''
}

/** Rezepttext über den Worker in ein Rezept zerlegen */
export async function recognizeRecipe(link: BringLink, text: string, signal?: AbortSignal): Promise<Recipe> {
  const input = text.trim()
  if (!input) throw new ImportError(t().aiImport.noText)
  if (input.length > MAX_TEXT) throw new ImportError(t().aiImport.textTooLong)
  const res = await workerFetch(link, '/ai/recipe', signal, { text: input })
  const data = (await res.json().catch(() => ({}))) as { recipe?: unknown }
  return fromAiRecipe(data.recipe)
}

/** Text eines weiteren Fotos anhängen (mit Leerzeile dazwischen) */
export const appendText = (current: string, next: string) => [current.trim(), next.trim()].filter(Boolean).join('\n\n')
