import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkForUpdate, CURRENT, formatStamp, getUpdateState, parseBuildInfo, sameBuild, type BuildInfo } from '../../src/lib/appVersion.ts'

const build = (o: Partial<BuildInfo> = {}): BuildInfo => ({ version: '0.1.0', commit: 'abc1234', date: '2026-11-28T14:32:00+01:00', built: '2026-11-28T14:40:00Z', ...o })

describe('parseBuildInfo', () => {
  it('liest version.json', () => {
    expect(parseBuildInfo(build())).toEqual(build())
  })
  it('lehnt Unbrauchbares ab', () => {
    expect(parseBuildInfo(null)).toBeNull()
    expect(parseBuildInfo('abc')).toBeNull()
    expect(parseBuildInfo({ version: '1.0.0' })).toBeNull()
  })
  it('ergänzt fehlende Felder leer', () => {
    expect(parseBuildInfo({ commit: 'abc1234' })).toEqual({ version: '', commit: 'abc1234', date: '', built: '' })
  })
})

describe('sameBuild', () => {
  it('vergleicht über den Commit', () => {
    expect(sameBuild(build(), build({ built: 'später neu gebaut' }))).toBe(true)
    expect(sameBuild(build(), build({ commit: 'def5678' }))).toBe(false)
  })
  it('ohne Commit über den Build-Zeitpunkt', () => {
    expect(sameBuild(build({ commit: '' }), build({ commit: '' }))).toBe(true)
    expect(sameBuild(build({ commit: '' }), build({ commit: '', built: 'x' }))).toBe(false)
  })
})

describe('formatStamp', () => {
  it('deutsches Datum mit Uhrzeit', () => {
    expect(formatStamp('2026-11-28T14:32:00+01:00')).toMatch(/^28\.11\.2026, \d\d:32$/)
  })
  it('leer bei ungültigem Datum', () => {
    expect(formatStamp('')).toBe('')
  })
})

describe('checkForUpdate', () => {
  afterEach(() => vi.unstubAllGlobals())

  const serve = (body: unknown, ok = true) =>
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok, json: async () => body }) as Response))

  it('meldet eine neue Version, am Cache vorbei', async () => {
    serve(build({ commit: 'neu1234' }))
    await checkForUpdate(true)
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/version\.json\?t=\d+$/), { cache: 'no-store' })
    expect(getUpdateState()).toMatchObject({ status: 'available', latest: { commit: 'neu1234' } })
  })

  it('erkennt den eigenen Stand als aktuell', async () => {
    serve(CURRENT)
    await checkForUpdate(true)
    expect(getUpdateState().status).toBe('current')
  })

  it('prüft ohne force höchstens einmal pro Minute', async () => {
    serve(CURRENT)
    await checkForUpdate(true)
    await checkForUpdate()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('offline ohne Netz, Fehler bei kaputter Antwort', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await checkForUpdate(true)
    expect(getUpdateState().status).toBe('offline')
    serve(null, false)
    await checkForUpdate(true)
    expect(getUpdateState().status).toBe('error')
  })
})
