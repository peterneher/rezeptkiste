import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ring = vi.fn()
vi.mock('../../src/lib/alarm.ts', () => ({ ring, primeAlarm: vi.fn(), primeWhen: vi.fn() }))

const T = await import('../../src/lib/timers.ts')

const all = () => T.getTimers()
const base = { recipeId: 'r1', recipeName: 'Linsencurry' }

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-05T18:00:00Z'))
  ring.mockClear()
  T.resetTimers()
})
afterEach(() => vi.useRealTimers())

describe('Timer', () => {
  it('zählt über die Endzeit herunter', () => {
    const t = T.startTimer({ ...base, seconds: 600, step: 1, source: '1:20' })
    expect(T.remainingMs(t, Date.now())).toBe(600_000)
    vi.advanceTimersByTime(61_000)
    const [now] = all()
    expect(T.remainingMs(now, Date.now())).toBe(539_000)
    expect(T.isDone(now, Date.now())).toBe(false)
  })

  it('klingelt beim Ablauf wiederholt, höchstens eine Minute lang', () => {
    T.startTimer({ ...base, seconds: 5 })
    vi.advanceTimersByTime(4_000)
    expect(ring).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_250)
    expect(ring).toHaveBeenCalledTimes(1)
    expect(all()[0].rangAt).toBeDefined()
    vi.advanceTimersByTime(10_000)
    expect(ring.mock.calls.length).toBeGreaterThanOrEqual(5)
    vi.advanceTimersByTime(T.RING_MS)
    const calls = ring.mock.calls.length
    vi.advanceTimersByTime(30_000)
    expect(ring).toHaveBeenCalledTimes(calls)
    // bleibt sichtbar, bis ihn jemand ausschaltet
    expect(all()).toHaveLength(1)
  })

  it('Ausschalten beendet den Alarm', () => {
    const t = T.startTimer({ ...base, seconds: 1 })
    vi.advanceTimersByTime(1_500)
    expect(ring).toHaveBeenCalledTimes(1)
    T.removeTimer(t.id)
    vi.advanceTimersByTime(10_000)
    expect(ring).toHaveBeenCalledTimes(1)
    expect(all()).toEqual([])
  })

  it('anhalten und fortsetzen', () => {
    const t = T.startTimer({ ...base, seconds: 60 })
    vi.advanceTimersByTime(20_000)
    T.pauseTimer(t.id)
    vi.advanceTimersByTime(120_000)
    expect(ring).not.toHaveBeenCalled()
    expect(T.remainingMs(all()[0], Date.now())).toBe(40_000)
    T.resumeTimer(t.id)
    vi.advanceTimersByTime(39_000)
    expect(ring).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_500)
    expect(ring).toHaveBeenCalled()
  })

  it('+1 Min. verlängert, auch einen abgelaufenen Timer', () => {
    const t = T.startTimer({ ...base, seconds: 60 })
    T.addTime(t.id, 60_000)
    expect(T.remainingMs(all()[0], Date.now())).toBe(120_000)
    vi.advanceTimersByTime(121_000)
    expect(T.isDone(all()[0], Date.now())).toBe(true)
    T.addTime(t.id, 60_000)
    const [again] = all()
    expect(T.isDone(again, Date.now())).toBe(false)
    expect(again.rangAt).toBeUndefined()
    expect(T.remainingMs(again, Date.now())).toBe(60_000)
  })

  it('im Hintergrund abgelaufen: klingelt beim Zurückkehren erneut', () => {
    vi.stubGlobal('document', { visibilityState: 'hidden' })
    try {
      T.startTimer({ ...base, seconds: 1 })
      vi.advanceTimersByTime(T.RING_MS + 10_000)
      const calls = ring.mock.calls.length
      ;(document as { visibilityState: string }).visibilityState = 'visible'
      T.onVisible()
      expect(ring).toHaveBeenCalledTimes(calls + 1)
      expect(all()[0].rangHidden).toBeUndefined()
      // nur einmal nachholen
      vi.advanceTimersByTime(T.RING_MS + 10_000)
      const after = ring.mock.calls.length
      T.onVisible()
      expect(ring).toHaveBeenCalledTimes(after)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('Anhalten wirkt nicht auf einen abgelaufenen Timer', () => {
    const t = T.startTimer({ ...base, seconds: 1 })
    vi.advanceTimersByTime(2_000)
    T.pauseTimer(t.id)
    expect(T.isDone(T.getTimers()[0], Date.now())).toBe(true)
  })

  it('sortiert abgelaufene zuerst, dann nach Restzeit', () => {
    const a = T.startTimer({ ...base, seconds: 600 })
    const b = T.startTimer({ ...base, seconds: 60 })
    const c = T.startTimer({ ...base, seconds: 1 })
    vi.advanceTimersByTime(2_000)
    expect(T.sortTimers(all(), Date.now()).map((t) => t.id)).toEqual([c.id, b.id, a.id])
  })

  it('eindeutige ids, auch im selben Augenblick gestartet', () => {
    const ids = Array.from({ length: 20 }, () => T.startTimer({ ...base, seconds: 60 }).id)
    expect(new Set(ids).size).toBe(20)
  })

  it('isPaused: nur angehaltene Timer', () => {
    const t = T.startTimer({ ...base, seconds: 60 })
    expect(T.isPaused(all()[0])).toBe(false)
    T.pauseTimer(t.id)
    expect(T.isPaused(all()[0])).toBe(true)
    T.resumeTimer(t.id)
    expect(T.isPaused(all()[0])).toBe(false)
    vi.advanceTimersByTime(61_000)
    // abgelaufen ist nicht angehalten
    expect(T.isPaused(all()[0])).toBe(false)
  })
})

describe('gespeicherte Timer', () => {
  const store = new Map<string, string>()
  beforeEach(() => {
    store.clear()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const saved = (over: Partial<import('../../src/lib/timers.ts').Timer>) =>
    ({ id: 'x', recipeId: 'r1', recipeName: 'Linsencurry', totalMs: 60_000, endsAt: null, leftMs: 60_000, ...over })

  it('speichert und liest laufende und angehaltene Timer', () => {
    const t = T.startTimer({ ...base, seconds: 600 })
    T.startTimer({ ...base, seconds: 60 })
    T.pauseTimer(t.id)
    expect(JSON.parse(store.get(T.TIMERS_KEY)!)).toHaveLength(2)
    T.reloadTimers()
    expect(T.getTimers().map((x) => x.endsAt === null)).toEqual([true, false])
    expect(T.remainingMs(T.getTimers()[0], Date.now())).toBe(600_000)
  })

  it('Schrittnummer: mehrere Zeitangaben im Schritt mit Buchstaben, auch nach dem Neuladen', () => {
    T.startTimer({ ...base, seconds: 600, step: 1, part: 0, source: '1:20' })
    T.startTimer({ ...base, seconds: 300, step: 1, part: 1, source: '1:45' })
    T.startTimer({ ...base, seconds: 60, step: 2, source: '2:5' })
    T.startTimer({ ...base, seconds: 60 })
    T.reloadTimers()
    expect(T.getTimers().map(T.stepNo)).toEqual(['2a', '2b', '3', undefined])
  })

  it('verwirft abgelaufene Timer, die seit Stunden niemand ausgeschaltet hat', () => {
    const now = Date.now()
    store.set(T.TIMERS_KEY, JSON.stringify([
      saved({ id: 'alt', endsAt: now - 7 * 3600_000 }),
      saved({ id: 'frisch', endsAt: now - 60_000 }),
      saved({ id: 'angehalten', endsAt: null }),
    ]))
    T.reloadTimers()
    expect(T.getTimers().map((x) => x.id)).toEqual(['frisch', 'angehalten'])
    // während die App zu war abgelaufen: klingelt beim Laden
    expect(ring).toHaveBeenCalled()
  })

  it('übersteht kaputte Daten', () => {
    store.set(T.TIMERS_KEY, '{kaputt')
    T.reloadTimers()
    expect(T.getTimers()).toEqual([])
    store.set(T.TIMERS_KEY, '{"a":1}')
    T.reloadTimers()
    expect(T.getTimers()).toEqual([])
  })

  it('der letzte gelöschte Timer räumt den Speicher auf', () => {
    const t = T.startTimer({ ...base, seconds: 60 })
    expect(store.has(T.TIMERS_KEY)).toBe(true)
    T.removeTimer(t.id)
    expect(store.has(T.TIMERS_KEY)).toBe(false)
  })
})
