// Rezept mit KI erstellen oder anpassen (Worker /ai/create, Cloudflare Workers AI).
// Erstellen: aus einem Wunsch ein neues Rezept, das im Formular landet.
// Anpassen: das Rezept im Formular als Text an die KI, die Antwort ersetzt Titel, Zutaten und Schritte.
// Die Antwort hat dasselbe Format wie bei „Aus Foto oder Text“ und läuft durch fromAiRecipe.
import type { BringLink } from './bring.ts'
import { fromAiRecipe, MAX_TEXT, positive } from './aiImport.ts'
import type { EditableFields, RecipeDraft } from './edit.ts'
import { numText, toDraft } from './edit.ts'
import { ingredientLine } from './export.ts'
import type { Ingredient, IngredientSection, Recipe } from './model.ts'
import { t } from './i18n.ts'
import { cleanText, ImportError, workerFetch } from './recipeImport.ts'

/** so lang darf der Wunsch sein (der Worker begrenzt ebenso) */
export const MAX_WISH = 1000

type Json = Record<string, unknown>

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

const norm = (s?: string) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const flat = (secs: IngredientSection[]) => secs.flatMap((s) => s.items)

/** dieselben Zutaten (Name und Hinweis, ohne Mengen)? */
const sameFoods = (a: Ingredient[], b: Ingredient[]) =>
  a.length === b.length && a.every((x, i) => norm(x.name) === norm(b[i].name) && norm(x.note) === norm(b[i].note))

/** dieselben Mengen pro Portion (bis 10 % Abweichung, z. B. Rundung beim Umrechnen auf andere Portionen)? */
const sameAmounts = (a: Ingredient[], aServings: number, b: Ingredient[], bServings: number) =>
  a.every((x, i) => {
    const y = b[i]
    if (norm(x.unit) !== norm(y.unit)) return false
    if (x.amount == null || y.amount == null) return x.amount == null && y.amount == null
    const p = x.amount / aServings
    const q = y.amount / bServings
    return Math.abs(p - q) <= 0.1 * Math.max(p, q)
  })

/** was beim Anpassen geleert wurde, weil es nicht mehr stimmt */
export interface Cleared { nutrition: boolean; labels: boolean }

/**
 * Angepasstes Rezept ins Formular übernehmen: Titel, Beschreibung, Menge, Zeit, Zutaten und Schritte.
 * Was die KI nicht liefert, bleibt (auch leere Zutaten oder Schritte). Bilder, Kategorie, Tags, Quelle
 * und Tipps bleiben ohnehin. Was nicht mehr stimmt, wird geleert, damit „Fehlende Angaben vorschlagen“
 * es neu ergänzt: andere Zutaten -> Allergene und Ernährungsformen; andere Zutaten oder Mengen pro
 * Portion -> Nährwerte pro Portion. Nur umgerechnet („für 2 Personen“) bleibt alles.
 */
export function adaptDraft(draft: RecipeDraft, fields: EditableFields, res: AiResult): { draft: RecipeDraft; cleared: Cleared } {
  const { recipe: r, raw } = res
  const next = toDraft(r)
  const amount = positive(raw.servings, 1000)
  const unit = typeof raw.servingsUnit === 'string' && raw.servingsUnit.trim() ? next.servingsUnit : draft.servingsUnit
  const time = positive(raw.time_min, 60 * 24 * 14)
  const ingredients = r.ingredients.length ? r.ingredients : fields.ingredients
  const before = flat(fields.ingredients)
  const after = flat(ingredients)
  const foods = sameFoods(before, after)
  const amounts = foods && sameAmounts(before, fields.servings.amount, after, amount ?? fields.servings.amount)
  const cleared: Cleared = {
    nutrition: !amounts && !!(draft.kcal || draft.protein || draft.carbs || draft.fat),
    labels: !foods && !!(draft.diet.length || draft.allergens.length),
  }
  return {
    cleared,
    draft: {
      ...draft,
      name: typeof raw.name === 'string' && raw.name.trim() ? r.name : draft.name,
      description: r.description ?? draft.description,
      ...(amount ? { servingsAmount: next.servingsAmount, servingsUnit: unit } : {}),
      ...(time ? { time: next.time } : {}),
      ...(r.ingredients.length ? { ingredients: next.ingredients } : {}),
      ...(r.steps.length ? { steps: next.steps } : {}),
      ...(cleared.nutrition ? { kcal: '', protein: '', carbs: '', fat: '' } : {}),
      ...(cleared.labels ? { diet: [], allergens: [] } : {}),
    },
  }
}
