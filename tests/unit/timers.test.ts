import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ring = vi.fn()
vi.mock('../../src/lib/alarm.ts', () => ({ ring, primeAlarm: vi.fn() }))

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

  it('sortiert abgelaufene zuerst, dann nach Restzeit', () => {
    const a = T.startTimer({ ...base, seconds: 600 })
    const b = T.startTimer({ ...base, seconds: 60 })
    const c = T.startTimer({ ...base, seconds: 1 })
    vi.advanceTimersByTime(2_000)
    expect(T.sortTimers(all(), Date.now()).map((t) => t.id)).toEqual([c.id, b.id, a.id])
  })
})
