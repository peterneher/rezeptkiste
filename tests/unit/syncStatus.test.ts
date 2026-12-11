import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { statusText, timeAgo } from '../../src/lib/syncStatus.ts'

/** Ortszeit, damit die Uhrzeiten nicht von der Zeitzone abhängen */
const NOW = new Date(2026, 11, 10, 15, 0)
const minutesBefore = (n: number) => new Date(NOW.getTime() - n * 60_000).toISOString()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})
afterEach(() => vi.useRealTimers())

describe('timeAgo', () => {
  it('noch nie, gerade eben, vor Minuten', () => {
    expect(timeAgo(undefined)).toBe('noch nie')
    expect(timeAgo(minutesBefore(0.5))).toBe('gerade eben')
    expect(timeAgo(minutesBefore(5))).toBe('vor 5 min')
    expect(timeAgo(minutesBefore(59))).toBe('vor 59 min')
  })

  it('heute mit Uhrzeit, davor mit Datum', () => {
    expect(timeAgo(minutesBefore(148))).toBe('um 12:32')
    expect(timeAgo(new Date(2026, 11, 9, 23, 30).toISOString())).toBe('9. Dez.')
    expect(timeAgo(new Date(2026, 10, 3, 9, 0).toISOString())).toBe('3. Nov.')
  })
})

describe('statusText', () => {
  it('je nach Zustand', () => {
    expect(statusText(undefined)).toBe('wird abgeglichen …')
    expect(statusText({ state: 'syncing' })).toBe('gleiche ab …')
    expect(statusText({ state: 'ok', lastSync: minutesBefore(5) })).toBe('abgeglichen vor 5 min')
    expect(statusText({ state: 'ok' })).toBe('abgeglichen noch nie')
    expect(statusText({ state: 'offline', lastSync: minutesBefore(148) })).toBe('offline – zuletzt um 12:32')
  })

  it('Fehler: eigene Meldung, sonst allgemein', () => {
    expect(statusText({ state: 'error', message: 'Zugangsschlüssel ungültig' })).toBe('Zugangsschlüssel ungültig')
    expect(statusText({ state: 'error' })).toBe('Abgleich fehlgeschlagen')
  })
})
