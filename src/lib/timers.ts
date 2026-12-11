// Küchen-Timer des Kochmodus. Jeder Timer merkt sich seine Endzeit statt mitzuzählen: So stimmt die
// Restzeit auch, nachdem das Handy die App im Hintergrund angehalten oder ganz neu geladen hat.
// Gespeichert pro Gerät in localStorage (wie Farbthema und Sprache), nicht in der Sammlung.
// Grenze einer Web-App: Klingeln kann der Alarm nur, solange die App geöffnet ist.
import { useSyncExternalStore } from 'react'
import { primeWhen, ring } from './alarm.ts'
import { newId } from './model.ts'
import { createSignal } from './signal.ts'

export interface Timer {
  id: string
  recipeId: string
  /** für die Anzeige außerhalb des Rezepts */
  recipeName: string
  /** Schritt im Kochmodus (ab 0); fehlt bei eigenen Timern */
  step?: number
  /** welche Zeitangabe im Schritt (ab 0) – nur gesetzt, wenn der Schritt mehrere hat */
  part?: number
  /** Herkunft: welche Zeitangabe im Schritt den Timer gestartet hat („<Schritt>:<Position>“) */
  source?: string
  /** eingestellte Dauer in ms (wächst mit „+1 Min.“) */
  totalMs: number
  /** läuft: Zeitpunkt des Ablaufs; angehalten: null */
  endsAt: number | null
  /** angehalten: verbleibende ms */
  leftMs: number
  /** seit wann der Alarm klingelt (gesetzt, sobald der Ablauf bemerkt wurde) */
  rangAt?: number
  /** Ablauf bemerkt, während die App im Hintergrund war – beim Zurückkehren noch einmal klingeln */
  rangHidden?: boolean
}

export const TIMERS_KEY = 'rezeptkiste-timers'
/** so lange klingelt ein Alarm (danach blinkt nur noch die Anzeige) */
export const RING_MS = 60_000
const RING_EVERY_MS = 2_000
/** abgelaufene Timer, die so lange niemand ausgeschaltet hat, werden beim Laden verworfen */
const STALE_MS = 6 * 3600_000

export const remainingMs = (t: Timer, now: number) => (t.endsAt === null ? t.leftMs : Math.max(0, t.endsAt - now))
export const isDone = (t: Timer, now: number) => t.endsAt !== null && t.endsAt <= now
export const isPaused = (t: Timer) => t.endsAt === null

// ---------- Zustand ----------

let timers: Timer[] = load()
let snapshot = { timers, now: Date.now() }
const changed = createSignal()

function load(): Timer[] {
  try {
    const raw = globalThis.localStorage?.getItem(TIMERS_KEY)
    const list = raw ? (JSON.parse(raw) as Timer[]) : []
    const now = Date.now()
    return Array.isArray(list)
      ? list.filter((t) => t && typeof t.id === 'string' && !(t.endsAt !== null && now - t.endsAt > STALE_MS))
      : []
  } catch {
    return []
  }
}

function persist() {
  try {
    if (timers.length) globalThis.localStorage?.setItem(TIMERS_KEY, JSON.stringify(timers))
    else globalThis.localStorage?.removeItem(TIMERS_KEY)
  } catch {
    // privater Modus o.ä.: Timer gelten dann nur, solange die Seite offen ist
  }
}

function publish() {
  snapshot = { timers, now: Date.now() }
  changed.emit()
}

function set(next: Timer[]) {
  timers = next
  persist()
  tick()
}

const update = (id: string, fn: (t: Timer) => Timer) => set(timers.map((t) => (t.id === id ? fn(t) : t)))

// ---------- Aktionen ----------

/** Nummer des Schritts für die Anzeige: „3“, bei mehreren Zeitangaben im Schritt „3a“, „3b“ …; fehlt bei eigenen Timern */
export function stepNo(t: Pick<Timer, 'step' | 'part'>): string | undefined {
  if (t.step === undefined) return undefined
  return `${t.step + 1}${t.part === undefined ? '' : String.fromCharCode(97 + t.part)}`
}

export function startTimer(o: { recipeId: string; recipeName: string; seconds: number; step?: number; part?: number; source?: string }): Timer {
  const ms = o.seconds * 1000
  const timer: Timer = {
    id: newId('t'),
    recipeId: o.recipeId,
    recipeName: o.recipeName,
    step: o.step,
    part: o.part,
    source: o.source,
    totalMs: ms,
    endsAt: Date.now() + ms,
    leftMs: ms,
  }
  set([...timers, timer])
  return timer
}

export function pauseTimer(id: string) {
  const now = Date.now()
  update(id, (t) => (t.endsAt === null || isDone(t, now) ? t : { ...t, endsAt: null, leftMs: t.endsAt - now }))
}

export function resumeTimer(id: string) {
  update(id, (t) => (isPaused(t) ? { ...t, endsAt: Date.now() + t.leftMs } : t))
}

/** Zeit dazugeben; ein abgelaufener Timer läuft danach wieder (Alarm aus) */
export function addTime(id: string, ms: number) {
  const now = Date.now()
  update(id, (t) => {
    if (t.endsAt === null) return { ...t, leftMs: t.leftMs + ms, totalMs: t.totalMs + ms }
    if (isDone(t, now)) return { ...t, endsAt: now + ms, totalMs: t.totalMs + ms, rangAt: undefined, rangHidden: undefined }
    return { ...t, endsAt: t.endsAt + ms, totalMs: t.totalMs + ms }
  })
}

/** Timer beenden – auch „Alarm aus“ */
export function removeTimer(id: string) {
  set(timers.filter((t) => t.id !== id))
}

/** Reihenfolge der Anzeige: abgelaufene zuerst, dann nach Restzeit */
export function sortTimers(list: Timer[], now: number): Timer[] {
  return [...list].sort((a, b) => Number(isDone(b, now)) - Number(isDone(a, now)) || remainingMs(a, now) - remainingMs(b, now))
}

// ---------- Takt und Alarm ----------

let interval: ReturnType<typeof setInterval> | undefined
const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/** zurück in der App: im Hintergrund abgelaufene Timer klingeln jetzt (dort war der Ton womöglich stumm) */
export function onVisible() {
  const now = Date.now()
  if (timers.some((t) => t.rangHidden)) {
    timers = timers.map((t) => (t.rangHidden ? { ...t, rangAt: now, rangHidden: undefined } : t))
    persist()
    lastRing = 0
  }
  tick()
}
let lastRing = 0
let lastSecond = 0

/** Abläufe bemerken, klingeln, Anzeige jede Sekunde auffrischen */
export function tick() {
  const now = Date.now()
  // neues Array nur bei echtem Ablauf – sonst zeichnet die Anzeige bei jedem Takt neu
  const changed = timers.some((t) => isDone(t, now) && t.rangAt === undefined)
  if (changed) {
    timers = timers.map((t) => (isDone(t, now) && t.rangAt === undefined ? { ...t, rangAt: now, rangHidden: isHidden() || undefined } : t))
    persist()
    lastRing = 0
  }
  const ringing = timers.some((t) => t.rangAt !== undefined && now - t.rangAt < RING_MS)
  if (ringing && now - lastRing >= RING_EVERY_MS) {
    lastRing = now
    ring()
  }

  const second = Math.floor(now / 1000)
  if (changed || second !== lastSecond || snapshot.timers !== timers) {
    lastSecond = second
    publish()
  }

  // Takt nur, solange etwas läuft oder klingelt
  const busy = timers.some((t) => !isPaused(t) && (!isDone(t, now) || now - (t.rangAt ?? now) < RING_MS))
  if (busy && !interval) interval = setInterval(tick, 250)
  if (!busy && interval) {
    clearInterval(interval)
    interval = undefined
  }
}

primeWhen(() => timers.length > 0)

if (typeof document !== 'undefined') {
  // Zurück in der App: sofort nachsehen (im Hintergrund drosselt der Browser den Takt)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && onVisible())
  // In einem anderen Tab geändert
  window.addEventListener('storage', (e) => {
    if (e.key === TIMERS_KEY) reloadTimers()
  })
  tick()
}

const getSnapshot = () => snapshot

/** alle Timer samt aktueller Zeit; zeichnet jede Sekunde neu, solange einer läuft */
export function useTimers(): { timers: Timer[]; now: number } {
  return useSyncExternalStore(changed.subscribe, getSnapshot)
}

/** gespeicherte Timer neu einlesen (anderer Tab; Tests) */
export function reloadTimers() {
  timers = load()
  tick()
}

/** nur für Tests: Zustand zurücksetzen */
export function resetTimers() {
  timers = []
  persist()
  if (interval) clearInterval(interval)
  interval = undefined
  lastRing = 0
  publish()
}

/** aktuelle Timer (außerhalb von Komponenten) */
export const getTimers = () => timers
