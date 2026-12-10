// Zutaten aus Rezepten einkaufen: auf die Einkaufsliste der Rezeptkiste oder –
// wenn unter Mehr → Bring! eingestellt – direkt an die Bring-Liste.
import { BringError, sendToBring, toBringItems, type BringLink } from './bring.ts'
import { allIngredients, type Ingredient, type Recipe, type ShoppingItem } from './model.ts'
import { t } from './i18n.ts'
import { createSignal } from './signal.ts'

export type NewShoppingItem = Omit<ShoppingItem, 'id' | 'done'>

export const norm = (s?: string) => (s ?? '').trim().toLowerCase()

/** Zutaten eines Rezepts zum Einkaufen, Mengen mit factor umgerechnet; only: nur diese eine Zutat */
export function recipeShoppingItems(recipe: Pick<Recipe, 'id' | 'ingredients'>, factor: number, only?: Ingredient): NewShoppingItem[] {
  return (only ? [only] : allIngredients(recipe)).map((i) => ({
    name: i.name,
    amount: i.amount != null ? i.amount * factor : undefined,
    unit: i.unit,
    recipes: [recipe.id],
  }))
}

/** kg -> g und l -> ml, damit sich gleiche Zutaten zusammenfassen lassen */
function baseUnit<T extends { amount?: number; unit?: string }>(it: T): T {
  const u = norm(it.unit)
  if (u === 'kg') return { ...it, unit: 'g', amount: it.amount != null ? it.amount * 1000 : undefined }
  if (u === 'l') return { ...it, unit: 'ml', amount: it.amount != null ? it.amount * 1000 : undefined }
  return it
}

/** Zutaten in eine Liste einsortieren: gleiche, noch offene Zutat mit gleicher Einheit zusammenfassen */
export function mergeShopping<T extends NewShoppingItem & { done?: boolean }>(
  list: T[], items: NewShoppingItem[], make: (it: NewShoppingItem) => T,
): T[] {
  const out = [...list]
  for (const raw of items) {
    const it = baseUnit(raw)
    const i = out.findIndex((x) => !x.done && norm(x.name) === norm(it.name) && norm(x.unit) === norm(it.unit))
    if (i >= 0) {
      const x = out[i]
      out[i] = {
        ...x,
        amount: x.amount != null && it.amount != null ? x.amount + it.amount : (x.amount ?? it.amount),
        recipes: [...new Set([...(x.recipes ?? []), ...(it.recipes ?? [])])],
      }
    } else out.push(make(it))
  }
  return out
}

export type ShopResult =
  /** an Bring! gesendet */
  | { to: 'bring'; listName?: string }
  /** auf der eigenen Einkaufsliste; bringError = Bring war eingestellt, aber nicht erreichbar */
  | { to: 'list'; bringError?: string }
  /** weder noch (Nur-Ansehen-Sammlung und Bring nicht erreichbar) */
  | { to: 'none'; error: string }

/** Zutaten gehen direkt an Bring (Option an und Liste gewählt) */
export const bringDirect = (b: BringLink | null | undefined): b is BringLink => !!b?.direct && !!b.list

export interface ShopDeps {
  bring: BringLink | null | undefined
  /** darf auf die eigene Einkaufsliste geschrieben werden (nicht bei Nur-Ansehen-Sammlungen) */
  canList: boolean
  addToList: (items: NewShoppingItem[]) => void
  send?: typeof sendToBring
}

export async function shopIngredients(items: NewShoppingItem[], d: ShopDeps): Promise<ShopResult> {
  if (bringDirect(d.bring)) {
    try {
      await (d.send ?? sendToBring)(d.bring, toBringItems(mergeShopping<NewShoppingItem>([], items, (it) => it)))
      markSentToBring(items)
      return { to: 'bring', listName: d.bring.listName }
    } catch (e) {
      const error = e instanceof BringError ? e.message : t().bring.sendFailed
      if (!d.canList) return { to: 'none', error }
      d.addToList(items)
      return { to: 'list', bringError: error }
    }
  }
  if (!d.canList) return { to: 'none', error: t().shop.readOnly }
  d.addToList(items)
  return { to: 'list' }
}

// ---------- schon an Bring gesendet (solange die App offen ist) ----------
// Bring-Einträge lassen sich aus der App nicht zurücknehmen; damit ein zweiter Tipp die Menge
// nicht verdoppelt, merken wir uns pro Rezept, welche Zutaten schon gesendet wurden.

const sent = new Map<string, Set<string>>()
let sentVersion = 0
const sentChanged = createSignal()
const key = norm

export function markSentToBring(items: NewShoppingItem[]) {
  for (const it of items) {
    for (const r of it.recipes ?? []) {
      if (!sent.has(r)) sent.set(r, new Set())
      sent.get(r)!.add(key(it.name))
    }
  }
  sentVersion++
  sentChanged.emit()
}

export const wasSentToBring = (recipeId: string, name: string) => !!sent.get(recipeId)?.has(key(name))

export const subscribeSent = sentChanged.subscribe
export const getSentVersion = () => sentVersion

/** Meldung für den Toast; what z.B. "5 Zutaten" oder "Mehl" */
export function shopMessage(r: ShopResult, what: string): string {
  if (r.to === 'bring') return t().shop.sentTo(what, r.listName ?? 'Bring!')
  if (r.to === 'none') return r.error
  if (r.bringError) return t().shop.bringFallback(what)
  return t().shop.added(what)
}
