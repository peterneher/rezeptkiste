// Einkaufsliste an Bring! senden – über einen eigenen Cloudflare Worker (bring-proxy/worker.js).
// Die Bring-Server lassen keine Anfragen direkt aus dem Browser zu.
import { decodeCode, encodeCode } from './sync/backend.ts'
import { formatAmount } from './scale.ts'
import type { ShoppingItem } from './model.ts'
import { t } from './i18n.ts'
import { readJson, workerRequest, type WorkerErrors } from './worker.ts'

/** Verbindung zu einem Bring-Vermittler (Worker); gilt pro Gerät, weitergebbar per Code */
export interface BringLink {
  /** Adresse des Workers, z.B. https://rezeptkiste-bring.name.workers.dev */
  url: string
  /** APP_TOKEN des Workers */
  token: string
  /** Zielliste in Bring */
  list?: string
  listName?: string
  /** Zutaten aus Rezepten direkt an Bring statt auf die eigene Einkaufsliste (nur dieses Gerät, wird nicht weitergegeben) */
  direct?: boolean
}

export interface BringList {
  uuid: string
  name: string
}

export interface BringItem {
  name: string
  spec: string
}

export class BringError extends Error {}

// ---------- Code / Link zum Weitergeben ----------

const PREFIX = 'rkb1.'

/** kompakte Form, auch Teil von Sammlungs-Einladungen */
export const packBring = (b: BringLink) => ({ u: b.url, t: b.token, l: b.list, n: b.listName })

export function unpackBring(o: unknown): BringLink | null {
  if (!o || typeof o !== 'object') return null
  const { u, t, l, n } = o as Record<string, unknown>
  const url = typeof u === 'string' ? normalizeWorkerUrl(u) : null
  if (!url || typeof t !== 'string' || !t) return null
  return {
    url, token: t,
    ...(typeof l === 'string' && l ? { list: l } : {}),
    ...(typeof n === 'string' && n ? { listName: n } : {}),
  }
}

export function encodeBring(b: BringLink): string {
  return encodeCode(PREFIX, packBring(b))
}

/** akzeptiert den Code selbst oder einen ganzen Link */
export function decodeBring(input: string): BringLink | null {
  return unpackBring(decodeCode(PREFIX, input))
}

export function bringLink(b: BringLink, base = location.origin + location.pathname) {
  return `${base}#/bring/${encodeBring(b)}`
}

/** "name.workers.dev/" -> "https://name.workers.dev"; nur https (bzw. http für localhost) */
export function normalizeWorkerUrl(input: string): string | null {
  let s = input.trim().replace(/\/+$/, '')
  if (!s) return null
  if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s
  try {
    const u = new URL(s)
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) return null
    if (u.search || u.hash) return null
    return (u.origin + u.pathname).replace(/\/+$/, '')
  } catch {
    return null
  }
}

// ---------- Einträge ----------

/** Einkaufseinträge im Bring-Format: Name + Menge als Freitext ("600 g") */
export function toBringItems(items: Pick<ShoppingItem, 'name' | 'amount' | 'unit'>[]): BringItem[] {
  return items
    .filter((i) => i.name.trim())
    .map((i) => {
      const a = formatAmount({ amount: i.amount, unit: i.unit, name: i.name }, 1)
      return { name: i.name.trim(), spec: `${a.amount} ${a.unit}`.trim() }
    })
}

// ---------- Rezept per Deeplink ----------

/** Link, der ein Web-Rezept (Quelladresse) in der Bring-App öffnet – mit umgerechneten Portionen */
export function bringRecipeDeeplink(recipeUrl: string, baseServings: number, servings: number): string {
  return `https://api.getbring.com/rest/bringrecipes/deeplink?url=${encodeURIComponent(recipeUrl)}&source=web&baseQuantity=${baseServings}&requestedQuantity=${servings}`
}

// ---------- Anfragen an den Worker ----------

/** eigene Meldungen: Fehlertext der Bring-Server durchreichen (ein 404 heißt hier nicht „Worker veraltet“) */
const BRING_ERRORS: WorkerErrors = {
  unreachable: () => new BringError(t().bring.unreachable),
  failed: (status, data) => new BringError(status === 401 ? t().bring.wrongToken : data.error ?? t().bring.workerError(status)),
}

/** Anfrage an den Worker; mit body als POST mit JSON */
async function call<T>(b: BringLink, path: string, body?: unknown): Promise<T> {
  return readJson<T>(await workerRequest(b, path, BRING_ERRORS, undefined, body))
}

export async function fetchBringLists(b: BringLink): Promise<{ lists: BringList[]; defaultList?: string }> {
  const d = await call<{ lists?: BringList[]; defaultList?: string }>(b, '/lists')
  return { lists: d.lists ?? [], defaultList: d.defaultList }
}

export async function sendToBring(b: BringLink, items: BringItem[]): Promise<number> {
  if (!b.list) throw new BringError(t().bring.noListChosen)
  const d = await call<{ added?: number }>(b, '/items', { list: b.list, items })
  return d.added ?? items.length
}
