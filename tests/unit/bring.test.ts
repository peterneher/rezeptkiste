import { beforeEach, describe, expect, it } from 'vitest'
import { bringLink, decodeBring, encodeBring, normalizeWorkerUrl, toBringItems, type BringLink } from '../../src/lib/bring.ts'
import { decodeInvite, encodeInvite } from '../../src/lib/sync/invite.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { handle, _resetSession } from '../../bring-proxy/worker.js'

const LINK: BringLink = { url: 'https://rezeptkiste-bring.beispiel.workers.dev', token: 'geheim-123', list: 'list-uuid-1234', listName: 'Zuhause 🏠' }

describe('Bring-Code', () => {
  it('Hin und zurück', () => {
    expect(decodeBring(encodeBring(LINK))).toEqual(LINK)
    expect(encodeBring(LINK)).toMatch(/^rkb1\.[A-Za-z0-9_-]+$/)
  })

  it('akzeptiert den ganzen Link', () => {
    const link = bringLink(LINK, 'https://peterneher.github.io/rezeptkiste/')
    expect(link).toMatch(/#\/bring\/rkb1\./)
    expect(decodeBring(` ${link}\n`)).toEqual(LINK)
  })

  it('lehnt Unsinn und Sammlungs-Einladungen ab', () => {
    expect(decodeBring('')).toBeNull()
    expect(decodeBring('rkb1.kaputt!!')).toBeNull()
    expect(decodeBring(encodeInvite({ repo: 'a/b', token: 't', mode: 'write' }))).toBeNull()
    // http (außer localhost) ist nicht erlaubt
    expect(decodeBring(encodeBring({ ...LINK, url: 'http://example.org' }))).toBeNull()
  })

  it('kann in einer Sammlungs-Einladung mitreisen', () => {
    const inv = { repo: 'familie/rezepte', token: 'github_pat_x', mode: 'write' as const, bring: LINK }
    expect(decodeInvite(encodeInvite(inv))).toEqual(inv)
    expect(decodeInvite(encodeInvite({ ...inv, bring: undefined }))?.bring).toBeUndefined()
  })
})

describe('normalizeWorkerUrl', () => {
  it.each([
    ['rezeptkiste-bring.x.workers.dev', 'https://rezeptkiste-bring.x.workers.dev'],
    ['https://rezeptkiste-bring.x.workers.dev/', 'https://rezeptkiste-bring.x.workers.dev'],
    ['https://example.org/bring', 'https://example.org/bring'],
    ['http://localhost:8787', 'http://localhost:8787'],
  ])('%s', (input, out) => expect(normalizeWorkerUrl(input)).toBe(out))

  it.each(['', 'http://example.org', 'ftp://x.org', 'https://x.org/?a=1'])('lehnt %s ab', (input) => {
    expect(normalizeWorkerUrl(input)).toBeNull()
  })
})

describe('toBringItems', () => {
  it('Menge als Freitext, wie in der Einkaufsliste angezeigt', () => {
    expect(toBringItems([
      { id: '1', name: 'Mehl', amount: 1200, unit: 'g', done: false },
      { id: '2', name: 'Eier', amount: 3, done: false },
      { id: '3', name: ' Salz ', done: false },
      { id: '4', name: '  ', done: false },
    ])).toEqual([
      { name: 'Mehl', spec: '1,2 kg' },
      { name: 'Eier', spec: '3' },
      { name: 'Salz', spec: '' },
    ])
  })
})

// ---------- Worker mit simuliertem Bring-Server ----------

const ENV = { APP_TOKEN: 'app-geheim', BRING_EMAIL: 'a@b.de', BRING_PASSWORD: 'pw', ALLOWED_ORIGINS: 'https://peterneher.github.io' }
const ORIGIN = 'https://peterneher.github.io'

function fakeBring() {
  const calls: { method: string; url: string; body?: string; auth?: string | null }[] = []
  let token = 'tok-1'
  let logins = 0
  const fetchImpl = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    calls.push({ method: init.method ?? 'GET', url, body: init.body?.toString(), auth: headers.get('Authorization') })
    if (url.endsWith('/v2/bringauth')) {
      const p = new URLSearchParams(init.body as URLSearchParams)
      if (p.get('password') !== 'pw') return new Response('{}', { status: 401 })
      token = `tok-${++logins}`
      return Response.json({ uuid: 'user-1', publicUuid: 'pub-1', bringListUUID: 'list-default-1', access_token: token, expires_in: 604800 })
    }
    if (headers.get('Authorization') !== `Bearer ${token}`) return new Response('', { status: 401 })
    if (url.endsWith('/bringusers/user-1/lists')) {
      return Response.json({ lists: [{ listUuid: 'list-default-1', name: 'Zuhause', theme: 'x' }, { listUuid: 'list-other-22', name: 'Party', theme: 'y' }] })
    }
    if (url.includes('/v2/bringlists/list-default-1/items') && init.method === 'PUT') return new Response(null, { status: 204 })
    return new Response('', { status: 404 })
  }
  return { calls, fetchImpl, expire: () => { token = 'abgelaufen' } }
}

const req = (method: string, path: string, body?: unknown, auth = `Bearer ${ENV.APP_TOKEN}`) =>
  new Request(`https://w.example${path}`, {
    method,
    headers: { Origin: ORIGIN, Authorization: auth, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })

describe('Bring-Worker', () => {
  beforeEach(() => _resetSession())

  it('beantwortet CORS-Vorabfragen nur für erlaubte Herkunft', async () => {
    const ok = await handle(new Request('https://w.example/items', { method: 'OPTIONS', headers: { Origin: ORIGIN } }), ENV)
    expect(ok.status).toBe(204)
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    const other = await handle(new Request('https://w.example/items', { method: 'OPTIONS', headers: { Origin: 'https://boese.example' } }), ENV)
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })

  it('verlangt den App-Schlüssel', async () => {
    const bring = fakeBring()
    const res = await handle(req('GET', '/lists', undefined, 'Bearer falsch'), ENV, bring.fetchImpl)
    expect(res.status).toBe(401)
    expect(bring.calls).toHaveLength(0)
  })

  it('listet die Bring-Listen', async () => {
    const bring = fakeBring()
    const res = await handle(req('GET', '/lists'), ENV, bring.fetchImpl)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      lists: [{ uuid: 'list-default-1', name: 'Zuhause' }, { uuid: 'list-other-22', name: 'Party' }],
      defaultList: 'list-default-1',
    })
  })

  it('schickt alle Einträge in einer Anfrage und meldet sich nur einmal an', async () => {
    const bring = fakeBring()
    const items = [{ name: 'Mehl', spec: '600 g' }, { name: 'Eier' }, { name: '  ' }]
    const res = await handle(req('POST', '/items', { list: 'list-default-1', items }), ENV, bring.fetchImpl)
    expect(await res.json()).toEqual({ added: 2 })
    await handle(req('POST', '/items', { list: 'list-default-1', items }), ENV, bring.fetchImpl)
    expect(bring.calls.filter((c) => c.url.endsWith('/bringauth'))).toHaveLength(1)
    const put = bring.calls.find((c) => c.method === 'PUT')!
    const body = JSON.parse(put.body!)
    expect(body.changes.map((c: { itemId: string; spec: string; operation: string }) => [c.itemId, c.spec, c.operation])).toEqual([
      ['Mehl', '600 g', 'TO_PURCHASE'],
      ['Eier', '', 'TO_PURCHASE'],
    ])
  })

  it('meldet sich bei abgelaufener Anmeldung neu an', async () => {
    const bring = fakeBring()
    await handle(req('GET', '/lists'), ENV, bring.fetchImpl)
    bring.expire()
    const res = await handle(req('GET', '/lists'), ENV, bring.fetchImpl)
    expect(res.status).toBe(200)
    expect(bring.calls.filter((c) => c.url.endsWith('/bringauth'))).toHaveLength(2)
  })

  it('verständliche Fehler: falsches Passwort, unbekannte Liste, ungültige Anfrage', async () => {
    const bring = fakeBring()
    const bad = await handle(req('GET', '/lists'), { ...ENV, BRING_PASSWORD: 'falsch' }, bring.fetchImpl)
    expect(bad.status).toBe(502)
    expect((await bad.json()).error).toMatch(/Anmeldung fehlgeschlagen/)

    const missing = await handle(req('POST', '/items', { list: 'list-gibt-es-nicht', items: [{ name: 'Mehl' }] }), ENV, bring.fetchImpl)
    expect(missing.status).toBe(404)

    const invalid = await handle(req('POST', '/items', { list: '../x', items: [] }), ENV, bring.fetchImpl)
    expect(invalid.status).toBe(400)
  })

  it('meldet fehlende Secrets', async () => {
    const res = await handle(req('GET', '/lists'), { ALLOWED_ORIGINS: '*' })
    expect(res.status).toBe(500)
  })
})
