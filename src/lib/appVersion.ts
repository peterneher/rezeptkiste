// Welche Version läuft, gibt es eine neuere? Vergleicht den eingebauten Stand
// mit version.json auf dem Server (wird nie vom Service Worker zwischengespeichert).
import { useSyncExternalStore } from 'react'
import { locale } from './i18n.ts'

export interface BuildInfo {
  /** Version aus package.json */
  version: string
  /** kurzer Git-Commit (7 Zeichen), leer wenn unbekannt */
  commit: string
  /** Zeitpunkt des Commits (ISO) */
  date: string
  /** Zeitpunkt des Builds (ISO) */
  built: string
}

export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'current'; checkedAt: number }
  | { status: 'available'; latest: BuildInfo; checkedAt: number }
  | { status: 'updating' }
  | { status: 'offline' }
  | { status: 'error' }

export const CURRENT: BuildInfo =
  typeof __APP_BUILD__ !== 'undefined' ? __APP_BUILD__ : { version: '0.0.0', commit: '', date: '', built: 'unbekannt' }

export const REPO_URL = 'https://github.com/peterneher/rezeptkiste'

/** version.json prüfen; null bei unbrauchbarem Inhalt */
export function parseBuildInfo(x: unknown): BuildInfo | null {
  if (!x || typeof x !== 'object') return null
  const o = x as Record<string, unknown>
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const info = { version: s(o.version), commit: s(o.commit), date: s(o.date), built: s(o.built) }
  return info.commit || info.built ? info : null
}

/** Gleicher Stand? Über den Commit, ohne Git über den Build-Zeitpunkt */
export function sameBuild(a: BuildInfo, b: BuildInfo) {
  if (a.commit && b.commit) return a.commit === b.commit
  return a.built === b.built
}

/** „28.11.2026, 14:32“ – leer bei ungültigem Datum */
export function formatStamp(iso: string | number) {
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleString(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** „14:32“ */
export const formatTime = (t: number) => new Date(t).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

export const commitUrl =(commit: string) => `${REPO_URL}/commit/${commit}`

// ---------- Zustand ----------

let state: UpdateState = { status: 'idle' }
let registration: ServiceWorkerRegistration | undefined
const listeners = new Set<() => void>()
const setState = (s: UpdateState) => {
  state = s
  listeners.forEach((l) => l())
}

export const getUpdateState = () => state

export function useUpdateState() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getUpdateState,
  )
}

/** Vom Service Worker (main.tsx) gesetzt; ohne SW wird nur neu geladen */
export function setRegistration(r: ServiceWorkerRegistration | undefined) {
  registration = r
}

const MIN_INTERVAL = 60_000

/** Auf dem Server nachsehen. Ohne force höchstens einmal pro Minute. */
export async function checkForUpdate(force = false) {
  if (state.status === 'checking' || state.status === 'updating') return
  if (!force && 'checkedAt' in state && Date.now() - state.checkedAt < MIN_INTERVAL) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return setState({ status: 'offline' })
  setState({ status: 'checking' })
  let res: Response
  try {
    res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' })
  } catch {
    return setState({ status: 'offline' })
  }
  const latest = res.ok ? parseBuildInfo(await res.json().catch(() => null)) : null
  if (!latest) return setState({ status: 'error' })
  const checkedAt = Date.now()
  setState(sameBuild(CURRENT, latest) ? { status: 'current', checkedAt } : { status: 'available', latest, checkedAt })
}

/** Neue Version holen und die App neu starten */
export async function applyUpdate() {
  setState({ status: 'updating' })
  const reg = registration
  if (reg) {
    try {
      await reg.update()
    } catch {
      // offline o.ä. – Neuladen versucht es trotzdem
    }
    if (reg.installing || reg.waiting) {
      reg.waiting?.postMessage({ type: 'SKIP_WAITING' })
      // Der neue Service Worker übernimmt und lädt die Seite selbst neu (autoUpdate);
      // falls das hängt, nach einer Weile trotzdem neu laden.
      setTimeout(() => location.reload(), 15_000)
      return
    }
  }
  location.reload()
}
