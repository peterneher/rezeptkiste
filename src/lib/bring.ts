// Einkaufsliste an Bring! senden – über einen eigenen Cloudflare Worker (bring-proxy/worker.js).
// Die Bring-Server lassen keine Anfragen direkt aus dem Browser zu.
import { fromBase64, fromUtf8, toBase64, utf8 } from './sync/backend.ts'
import { formatAmount } from './scale.ts'
import type { ShoppingItem } from './model.ts'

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
  return PREFIX + toBase64(utf8(JSON.stringify(packBring(b)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** akzeptiert den Code selbst oder einen ganzen Link */
export function decodeBring(input: string): BringLink | null {
  const m = input.trim().match(/rkb1\.([A-Za-z0-9_-]+)/)
  if (!m) return null
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/')
    return unpackBring(JSON.parse(fromUtf8(fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4)))))
  } catch {
    return null
  }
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

// ---------- Anfragen an den Worker ----------

async function call<T>(b: BringLink, method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(b.url + path, {
      method,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${b.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new BringError('Bring-Vermittler nicht erreichbar – offline, Adresse falsch oder diese App ist im Worker nicht freigegeben (ALLOWED_ORIGINS)')
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (res.status === 401) throw new BringError('App-Schlüssel falsch')
  if (!res.ok) throw new BringError(data.error ?? `Bring-Vermittler: Fehler ${res.status}`)
  return data as T
}

export async function fetchBringLists(b: BringLink): Promise<{ lists: BringList[]; defaultList?: string }> {
  const d = await call<{ lists?: BringList[]; defaultList?: string }>(b, 'GET', '/lists')
  return { lists: d.lists ?? [], defaultList: d.defaultList }
}

export async function sendToBring(b: BringLink, items: BringItem[]): Promise<number> {
  if (!b.list) throw new BringError('Keine Bring-Liste gewählt')
  const d = await call<{ added?: number }>(b, 'POST', '/items', { list: b.list, items })
  return d.added ?? items.length
}
