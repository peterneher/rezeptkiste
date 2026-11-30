// Rezept mit KI erstellen oder anpassen (Worker /ai/create, Cloudflare Workers AI).
// Erstellen: aus einem Wunsch ein neues Rezept, das im Formular landet.
// Anpassen: das Rezept im Formular als Text an die KI, die Antwort ersetzt Titel, Zutaten und Schritte.
// Die Antwort hat dasselbe Format wie bei „Aus Foto oder Text“ und läuft durch fromAiRecipe.
import type { BringLink } from './bring.ts'
import { fromAiRecipe, MAX_TEXT } from './aiImport.ts'
import type { EditableFields, RecipeDraft } from './edit.ts'
import { numText, toDraft } from './edit.ts'
import { ingredientLine } from './export.ts'
import type { Recipe } from './model.ts'
import { t } from './i18n.ts'
import { cleanText, ImportError, workerFetch } from './recipeImport.ts'

/** so lang darf der Wunsch sein (der Worker begrenzt ebenso) */
export const MAX_WISH = 1000

type Json = Record<string, unknown>
const positive = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined)

export interface AiResult {
  recipe: Recipe
  /** Antwort des Workers, wie sie kam – fürs Anpassen: welche Angaben die KI überhaupt geliefert hat */
  raw: Json
  /** kurze Zusammenfassung der KI, was sie gemacht bzw. geändert hat */
  changes: string
}

/** Rezept als Text für die KI (zum Anpassen) */
export function recipeText(f: EditableFields): string {
  const title = (s: { title: string }) => (s.title ? [`[${s.title}]`] : [])
  return [
    `Titel: ${f.name}`,
    `Menge: ${numText(f.servings.amount)} ${f.servings.unit}`,
    ...(f.time_min ? [`Zeit: ${f.time_min} Minuten`] : []),
    ...(f.description ? [`Beschreibung: ${f.description}`] : []),
    '',
    'Zutaten:',
    ...f.ingredients.flatMap((s) => [...title(s), ...s.items.map((i) => `- ${ingredientLine(i)}`)]),
    '',
    'Zubereitung:',
    ...f.steps.flatMap((s) => [...title(s), ...s.steps.map((x, k) => `${k + 1}. ${x}`)]),
  ].join('\n')
}

/** Wunsch um einen Vorschlag ergänzen („vegetarisch“ + „für 2 Personen“ -> „vegetarisch, für 2 Personen“) */
export const addIdea = (wish: string, idea: string) => {
  const w = wish.trim().replace(/[,;]$/, '').trim()
  return w ? `${w}, ${idea}` : idea
}

async function ask(link: BringLink, body: { wish: string; recipe?: string }, signal?: AbortSignal): Promise<AiResult> {
  const res = await workerFetch(link, '/ai/create', signal, body)
  const data = (await res.json().catch(() => ({}))) as { recipe?: unknown }
  const recipe = fromAiRecipe(data.recipe)
  const raw = data.recipe as Json
  const changes = typeof raw.changes === 'string' ? cleanText(raw.changes).replace(/\s+/g, ' ').slice(0, 400) : ''
  return { recipe, raw, changes }
}

const checkWish = (wish: string) => {
  const w = wish.trim()
  if (!w) throw new ImportError(t().aiCreate.noWish)
  if (w.length > MAX_WISH) throw new ImportError(t().aiCreate.wishTooLong)
  return w
}

/** neues Rezept nach einem Wunsch; bekommt das Stichwort „KI-Vorschlag“ */
export async function createRecipe(link: BringLink, wish: string, signal?: AbortSignal): Promise<AiResult> {
  const res = await ask(link, { wish: checkWish(wish) }, signal)
  return { ...res, recipe: { ...res.recipe, tags: [t().aiCreate.tag] } }
}

/** Rezept aus dem Formular nach einem Wunsch umschreiben lassen */
export async function adaptRecipe(link: BringLink, fields: EditableFields, wish: string, signal?: AbortSignal): Promise<AiResult> {
  const w = checkWish(wish)
  const recipe = recipeText(fields)
  if (recipe.length > MAX_TEXT) throw new ImportError(t().aiImport.textTooLong)
  return ask(link, { wish: w, recipe }, signal)
}

const lines = (secs: { title: string; items: Parameters<typeof ingredientLine>[0][] }[]) =>
  secs.flatMap((s) => s.items.map((i) => ingredientLine(i).toLowerCase().replace(/\s+/g, ' ').trim())).join('\n')

/**
 * Angepasstes Rezept ins Formular übernehmen: Titel, Beschreibung, Menge, Zeit, Zutaten und Schritte.
 * Was die KI nicht liefert, bleibt. Bilder, Kategorie, Tags, Quelle und Tipps bleiben ohnehin.
 * Haben sich die Zutaten geändert, stimmen Nährwerte, Allergene und Ernährungsformen nicht mehr –
 * die werden geleert (reset), damit „Fehlende Angaben vorschlagen“ sie neu ergänzt.
 */
export function adaptDraft(draft: RecipeDraft, fields: EditableFields, res: AiResult): { draft: RecipeDraft; reset: boolean } {
  const { recipe: r, raw } = res
  const next = toDraft(r)
  const amount = positive(raw.servings, 1000)
  const time = positive(raw.time_min, 60 * 24 * 14)
  const changed = lines(fields.ingredients) !== lines(r.ingredients)
  const reset = changed && !!(draft.kcal || draft.protein || draft.carbs || draft.fat || draft.diet.length || draft.allergens.length)
  return {
    reset,
    draft: {
      ...draft,
      name: typeof raw.name === 'string' && raw.name.trim() ? r.name : draft.name,
      description: r.description ?? draft.description,
      ...(amount ? { servingsAmount: next.servingsAmount, servingsUnit: next.servingsUnit } : {}),
      ...(time ? { time: next.time } : {}),
      ingredients: next.ingredients,
      steps: next.steps,
      ...(reset ? { kcal: '', protein: '', carbs: '', fat: '', diet: [], allergens: [] } : {}),
    },
  }
}
