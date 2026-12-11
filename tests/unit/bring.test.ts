import { beforeEach, describe, expect, it } from 'vitest'
import { bringLink, bringRecipeDeeplink, decodeBring, encodeBring, normalizeWorkerUrl, toBringItems, type BringLink } from '../../src/lib/bring.ts'
import { decodeInvite, encodeInvite } from '../../src/lib/sync/invite.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { buildCatalog, handle, matchArticle, mergeSpec, _resetSession } from '../../bring-proxy/worker.js'

const LINK: BringLink = { url: 'https://rezeptkiste-bring.beispiel.workers.dev', token: 'geheim-123', list: 'list-uuid-1234', listName: 'Zuhause 🏠' }

describe('Bring-Code', () => {
  it('Hin und zurück', () => {
    expect(decodeBring(encodeBring(LINK))).toEqual(LINK)
    expect(encodeBring(LINK)).toMatch(/^rkb1\.[A-Za-z0-9_-]+$/)
  })

  it('Option „direkt an Bring“ gilt nur pro Gerät und reist nicht mit', () => {
    expect(decodeBring(encodeBring({ ...LINK, direct: true }))).toEqual(LINK)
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

describe('bringRecipeDeeplink', () => {
  it('Quelladresse kodiert, Portionen umgerechnet', () => {
    expect(bringRecipeDeeplink('https://www.chefkoch.de/rezepte/123/Kuchen.html?a=1&b=2', 4, 6)).toBe(
      'https://api.getbring.com/rest/bringrecipes/deeplink?url=https%3A%2F%2Fwww.chefkoch.de%2Frezepte%2F123%2FKuchen.html%3Fa%3D1%26b%3D2&source=web&baseQuantity=4&requestedQuantity=6',
    )
  })
})

// ---------- Worker mit simuliertem Bring-Server ----------

const ENV = { APP_TOKEN: 'app-geheim', BRING_EMAIL: 'a@b.de', BRING_PASSWORD: 'pw', ALLOWED_ORIGINS: 'https://peterneher.github.io' }
const ORIGIN = 'https://peterneher.github.io'

/** Auszug aus dem Bring-Katalog (articles.de-DE.json): Artikel-ID -> Anzeigename */
const ARTICLES = {
  Milch: 'Milch', Mehl: 'Mehl', Eier: 'Eier', Glacé: 'Eis', Tomaten: 'Tomaten', Cherrytomaten: 'Cherrytomaten', Zwiebeln: 'Zwiebeln',
  Knoblauch: 'Knoblauch', Peperoni: 'Paprika', Äpfel: 'Äpfel', Öl: 'Öl', Olivenöl: 'Olivenöl', 'Obst & Gemüse': 'Obst & Gemüse', Thymian: 'Thymian',
}

function fakeBring(onList: { itemId: string; specification: string; uuid?: string }[] = []) {
  const calls: { method: string; url: string; body?: string; auth?: string | null }[] = []
  let token = 'tok-1'
  let logins = 0
  const fetchImpl = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    calls.push({ method: init.method ?? 'GET', url, body: init.body?.toString(), auth: headers.get('Authorization') })
    if (url === 'https://web.getbring.com/locale/articles.de-DE.json') return Response.json(ARTICLES)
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
    if (url.endsWith('/v2/bringlists/list-default-1') && (init.method ?? 'GET') === 'GET') {
      return Response.json({ uuid: 'list-default-1', status: 'SHARED', items: { purchase: onList, recently: [{ itemId: 'Butter', specification: '250 g' }] } })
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

  it('Verteilung: unbekannter Pfad, Schrägstrich am Ende, fehlende Bring-Zugangsdaten, unerwartete Fehler', async () => {
    const bring = fakeBring()
    const unknown = await handle(req('GET', '/gibts-nicht'), ENV, bring.fetchImpl)
    expect(unknown.status).toBe(404)
    // ohne code – daran erkennt die App einen veralteten Worker
    expect(await unknown.json()).toEqual({ error: 'Unbekannter Pfad' })
    expect((await handle(req('GET', '/lists/'), ENV, bring.fetchImpl)).status).toBe(200)
    const noBring = { APP_TOKEN: ENV.APP_TOKEN, ALLOWED_ORIGINS: ENV.ALLOWED_ORIGINS }
    expect((await handle(req('GET', '/gibts-nicht'), noBring, bring.fetchImpl)).status).toBe(500)
    expect((await handle(req('GET', '/lists'), noBring, bring.fetchImpl)).status).toBe(500)
    _resetSession()
    const down = await handle(req('GET', '/lists'), ENV, async () => { throw new TypeError('offline') })
    expect(down.status).toBe(502)
    expect(await down.json()).toEqual({ error: 'Bring nicht erreichbar' })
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
    // Katalog nur einmal geladen
    expect(bring.calls.filter((c) => c.url.includes('articles.de-DE'))).toHaveLength(1)
  })

  it('ordnet Katalogartikel zu und führt Mengen mit der Bring-Liste zusammen', async () => {
    const bring = fakeBring([
      { itemId: 'Milch', specification: '1 l', uuid: 'u-milch' },
      { itemId: 'Tomaten', specification: '1 Dose', uuid: 'u-tom' },
      { itemId: 'Knoblauch', specification: '', uuid: 'u-kn' },
    ])
    const items = [
      { name: 'Milch', spec: '250 ml' }, // gleiche Einheit: addiert
      { name: 'Tomate', spec: '3' }, // andere Einheit: angehängt
      { name: 'Kirschtomaten', spec: '200 g' }, // Grundwort Tomaten, Sorte in die Beschreibung
      { name: 'Knoblauchzehen', spec: '2' }, // vorher ohne Menge
      { name: 'Paprika', spec: '1' }, // Anzeigename -> Artikel-ID
      { name: 'Ei', spec: '2' }, // Eier, nicht Eis
      { name: 'Butter', spec: '250 g' }, // nur unter „zuletzt verwendet“: neu
      { name: 'Mehl', spec: '' }, // ohne Menge
      { name: 'Gewürzmischung XY', spec: '1 TL' }, // unbekannt: freier Eintrag
    ]
    const res = await handle(req('POST', '/items', { list: 'list-default-1', items }), ENV, bring.fetchImpl)
    expect(await res.json()).toEqual({ added: 9 })
    const body = JSON.parse(bring.calls.find((c) => c.method === 'PUT')!.body!)
    const got = Object.fromEntries(body.changes.map((c: { itemId: string; spec: string; uuid: string }) => [c.itemId, c.spec]))
    expect(got).toEqual({
      Milch: '1,25 l',
      Tomaten: '1 Dose + 3 + Kirschtomaten · 200 g',
      Knoblauch: 'Knoblauchzehen · 2',
      Peperoni: '1',
      Eier: '2',
      Butter: '250 g',
      Mehl: '',
      'Gewürzmischung XY': '1 TL',
    })
    // vorhandene Einträge behalten ihre ID
    expect(body.changes.find((c: { itemId: string }) => c.itemId === 'Milch').uuid).toBe('u-milch')
  })

  it('schickt nur bekannte IDs – sonst legt Bring einen zweiten Eintrag an', async () => {
    const bring = fakeBring([
      { itemId: 'Thymian', specification: '1 Bund' }, // in der Bring-App eingetragen, ohne ID gelesen
      { itemId: 'Milch', specification: '', uuid: '' },
      { itemId: 'Milch', specification: '1 l', uuid: 'u-milch' }, // doppelt: der mit ID zählt
    ])
    const items = [{ name: 'Thymian', spec: '1 Bund' }, { name: 'Milch', spec: '500 ml' }, { name: 'Mehl', spec: '1 kg' }]
    await handle(req('POST', '/items', { list: 'list-default-1', items }), ENV, bring.fetchImpl)
    const body = JSON.parse(bring.calls.find((c) => c.method === 'PUT')!.body!)
    const byId = Object.fromEntries(body.changes.map((c: { itemId: string }) => [c.itemId, c]))
    expect(byId.Thymian).toMatchObject({ spec: '2 Bund', uuid: null })
    expect(byId.Milch).toMatchObject({ spec: '1,5 l', uuid: 'u-milch' })
    expect(byId.Mehl).toMatchObject({ spec: '1 kg', uuid: null })
  })

  it('ohne Katalog (nicht erreichbar) gehen die Namen unverändert raus', async () => {
    const bring = fakeBring()
    const fetchImpl = (url: string, init?: RequestInit) =>
      url.includes('articles.') ? Promise.reject(new Error('offline')) : bring.fetchImpl(url, init)
    const res = await handle(req('POST', '/items', { list: 'list-default-1', items: [{ name: 'Tomate', spec: '3' }] }), ENV, fetchImpl)
    expect(res.status).toBe(200)
    const body = JSON.parse(bring.calls.find((c) => c.method === 'PUT')!.body!)
    expect(body.changes[0].itemId).toBe('Tomate')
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

describe('Mengen zusammenführen (mergeSpec)', () => {
  it.each([
    ['', '200 g', '200 g'],
    ['200 g', '', '200 g'],
    ['500 g', '600 g', '1,1 kg'],
    ['1 l', '250 ml', '1,25 l'],
    ['1,5 kg', '500 g', '2 kg'],
    ['2', '3', '5'],
    ['½ TL', '1 ½ TL', '2 TL'],
    ['1 EL', '2 el', '3 EL'],
    ['1 Packung', '250 ml', '1 Packung + 250 ml'],
    ['1 Packung + 250 ml', '500 ml', '1 Packung + 750 ml'],
    ['Kirschtomaten · 200 g', 'Kirschtomaten · 100 g', 'Kirschtomaten · 300 g'],
    ['200 g', 'Kirschtomaten · 100 g', '200 g + Kirschtomaten · 100 g'],
  ])('%s + %s = %s', (a, b, out) => expect(mergeSpec(a, b)).toBe(out))

  it('lange Angaben werden nur angehängt (Schutz vor sehr langsamer Auswertung)', () => {
    const evil = '1' + ' '.repeat(5000) + 'a\nb'
    const t0 = performance.now()
    expect(mergeSpec(evil, '2')).toBe(`${evil} + 2`)
    expect(performance.now() - t0).toBeLessThan(500)
  })
})

describe('Katalog-Zuordnung (matchArticle)', () => {
  const catalog = buildCatalog(ARTICLES)
  it.each([
    ['Milch', 'Milch', ''],
    ['milch', 'Milch', ''],
    ['Ei', 'Eier', ''],
    ['Zwiebel', 'Zwiebeln', ''],
    ['Apfel', 'Äpfel', ''],
    ['Paprika', 'Peperoni', ''],
    ['Cherrytomaten', 'Cherrytomaten', ''],
    ['Mehl Type 550', 'Mehl', 'Type 550'],
    ['rote Zwiebeln', 'Zwiebeln', 'rote'],
    ['Kirschtomaten', 'Tomaten', 'Kirschtomaten'],
    ['Knoblauchzehen', 'Knoblauch', 'Knoblauchzehen'],
    ['Thymianzweige', 'Thymian', 'Thymianzweige'],
    ['Rapsöl', 'Öl', 'Rapsöl'],
    ['Olivenöl', 'Olivenöl', ''],
    ['Gemüse', 'Gemüse', ''], // Kategorie „Obst & Gemüse“ ist kein Artikel
    ['Pfeffer', 'Pfeffer', ''],
    ['Thymian, frisch', 'Thymian', 'frisch'],
    ['Zwiebel, fein gewürfelt', 'Zwiebeln', 'fein gewürfelt'],
    ['Kirschtomaten, halbiert', 'Tomaten', 'Kirschtomaten, halbiert'],
    ['rote Zwiebeln, in Ringen', 'Zwiebeln', 'rote, in Ringen'],
    ['Pfeffer, schwarz', 'Pfeffer, schwarz', ''], // unbekannt: bleibt ganz
    [',Milch', ',Milch', ''],
  ])('%s -> %s', (name, itemId, note) => expect(matchArticle(name, catalog)).toEqual({ itemId, note }))
})
