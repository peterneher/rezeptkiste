import { afterEach, describe, expect, it, vi } from 'vitest'
import { BringError, fetchBringLists, sendToBring, type BringLink } from '../../src/lib/bring.ts'
import { ImportError, workerErrorText, workerFetch, workerJson } from '../../src/lib/worker.ts'

const LINK: BringLink = { url: 'https://w.example', token: 'geheim', list: 'l1', listName: 'Einkauf' }

/** fetch zum Mitschreiben; answer liefert die Antwort des Workers */
function stubFetch(answer: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return answer(url, init)
  })
  return calls
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => vi.unstubAllGlobals())

describe('workerJson (Import und KI)', () => {
  it('GET mit App-Schlüssel, nie aus dem Cache; mit body als POST mit JSON', async () => {
    const calls = stubFetch(() => json({ ok: 1 }))
    expect(await workerJson(LINK, '/recipe?url=x')).toEqual({ ok: 1 })
    expect(await workerJson(LINK, '/ai/ocr', undefined, { image: 'data:…' })).toEqual({ ok: 1 })
    expect(calls[0].url).toBe('https://w.example/recipe?url=x')
    expect(calls[0].init).toMatchObject({ cache: 'no-store', headers: { Authorization: 'Bearer geheim' } })
    expect(calls[0].init.method).toBeUndefined()
    expect(calls[1].init).toMatchObject({
      method: 'POST', cache: 'no-store', headers: { Authorization: 'Bearer geheim', 'Content-Type': 'application/json' }, body: '{"image":"data:…"}',
    })
  })

  it('unlesbare Antwort: leeres Objekt', async () => {
    stubFetch(() => new Response('kein JSON'))
    expect(await workerJson(LINK, '/ai/details', undefined, {})).toEqual({})
  })

  it('Fehler kommen als ImportError mit übersetzter Meldung', async () => {
    stubFetch(() => json({ error: 'x' }, 401))
    await expect(workerJson(LINK, '/recipe')).rejects.toThrow(new ImportError('App-Schlüssel falsch'))
    // alter Worker ohne den Pfad
    stubFetch(() => json({ error: 'Unbekannter Pfad' }, 404))
    await expect(workerJson(LINK, '/ai/ocr', undefined, {})).rejects.toThrow(/kennt den Import noch nicht/)
    stubFetch(() => json({ error: 'x', code: 'no_recipe' }, 422))
    await expect(workerJson(LINK, '/recipe')).rejects.toThrow('Auf dieser Seite wurden keine Rezeptdaten gefunden')
    // Fehlerantwort ohne JSON
    stubFetch(() => new Response('kaputt', { status: 500 }))
    await expect(workerJson(LINK, '/recipe')).rejects.toThrow('Bring-Vermittler: Fehler 500')
  })

  it('nicht erreichbar: ImportError; Abbruch kommt unverändert durch', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    const offline = await workerFetch(LINK, '/recipe').catch((e: unknown) => e)
    expect(offline).toBeInstanceOf(ImportError)
    expect((offline as Error).message).toMatch(/^Worker nicht erreichbar/)

    const c = new AbortController()
    const abort = new DOMException('abgebrochen', 'AbortError')
    vi.stubGlobal('fetch', async () => {
      c.abort()
      throw abort
    })
    await expect(workerFetch(LINK, '/recipe', c.signal)).rejects.toBe(abort)
  })

  it('workerErrorText: Meldung eines ImportError, sonst der Ersatz mit dem Fehlertext', () => {
    expect(workerErrorText(new ImportError('Kein Rezept'), (d) => `Fehler: ${d}`)).toBe('Kein Rezept')
    expect(workerErrorText(new Error('kaputt'), (d) => `Fehler: ${d}`)).toBe('Fehler: Error: kaputt')
  })
})

describe('Bring über denselben Transport', () => {
  it('Listen holen und Einträge senden', async () => {
    const calls = stubFetch((url) => (url.endsWith('/lists') ? json({ lists: [{ uuid: 'l1', name: 'Einkauf' }], defaultList: 'l1' }) : json({ added: 2 })))
    expect(await fetchBringLists(LINK)).toEqual({ lists: [{ uuid: 'l1', name: 'Einkauf' }], defaultList: 'l1' })
    expect(await sendToBring(LINK, [{ name: 'Mehl', spec: '500 g' }, { name: 'Eier', spec: '6' }])).toBe(2)
    expect(calls.map((c) => [c.init.method ?? 'GET', c.url])).toEqual([['GET', 'https://w.example/lists'], ['POST', 'https://w.example/items']])
    expect(calls[0].init.headers).toEqual({ Authorization: 'Bearer geheim' })
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ list: 'l1', items: [{ name: 'Mehl', spec: '500 g' }, { name: 'Eier', spec: '6' }] })
  })

  it('eigene Fehlermeldungen: Fehlertext durchreichen, 404 heißt nicht „Worker veraltet“', async () => {
    stubFetch(() => json({ error: 'Liste nicht gefunden' }, 404))
    await expect(sendToBring(LINK, [])).rejects.toThrow(new BringError('Liste nicht gefunden'))
    stubFetch(() => new Response('', { status: 404 }))
    await expect(fetchBringLists(LINK)).rejects.toThrow(new BringError('Bring-Vermittler: Fehler 404'))
    stubFetch(() => json({ error: 'Unauthorized' }, 401))
    await expect(fetchBringLists(LINK)).rejects.toThrow(new BringError('App-Schlüssel falsch'))
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch') })
    await expect(fetchBringLists(LINK)).rejects.toThrow(/^Bring-Vermittler nicht erreichbar/)
    await expect(fetchBringLists(LINK)).rejects.toBeInstanceOf(BringError)
  })
})
