import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  creditLabel, downloadImage, openverseLicense, parseOpenverse, parseWikimedia, searchImages, type WebImage,
} from '../../src/lib/imageSearch.ts'
import { oneLine } from '../../src/lib/text.ts'

const openverse = {
  result_count: 240, page_count: 12, page_size: 20, page: 1,
  results: [
    {
      id: '131d0ca1', title: 'Spelt Lasagne', url: 'https://live.staticflickr.com/3128/x_b.jpg',
      thumbnail: 'https://api.openverse.org/v1/images/131d0ca1/thumb/',
      creator: 'avlxyz', license: 'by-sa', license_version: '2.0',
      foreign_landing_url: 'https://www.flickr.com/photos/10559879@N00/2745932231',
    },
    { id: 'pd1', title: 'Old lasagne', thumbnail: 'https://api.openverse.org/v1/images/pd1/thumb/', license: 'pdm', creator: null },
    { id: 'kaputt' }, // ohne Bild: wird ausgelassen
  ],
}

const wikimedia = {
  continue: { gsroffset: 20 },
  query: {
    pages: [
      {
        pageid: 2, index: 2, title: 'File:Zweites.png',
        imageinfo: [{ mime: 'image/png', thumburl: '//thumb.wikimedia.org/zwei.png', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Zweites.png', extmetadata: {} }],
      },
      {
        pageid: 62663324, index: 1, title: 'File:Mercimek çorbasi.jpg',
        imageinfo: [{
          mime: 'image/jpeg',
          thumburl: 'https://thumb.wikimedia.org/500px-Mercimek.jpg',
          descriptionurl: 'https://commons.wikimedia.org/wiki/File:Mercimek_%C3%A7orbasi.jpg',
          extmetadata: {
            ObjectName: { value: 'Mercimek çorbasi' },
            Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:E4024" title="User:E4024">E4024</a> &amp; Freunde' },
            LicenseShortName: { value: 'CC BY-SA 4.0' },
          },
        }],
      },
      { pageid: 3, index: 3, title: 'File:Plan.svg', imageinfo: [{ mime: 'image/svg+xml', thumburl: 'https://x/plan.png' }] },
    ],
  },
}

describe('Antworten auswerten', () => {
  it('Openverse: Vorschau, Urheber, Lizenz, Quelle', () => {
    const r = parseOpenverse(openverse)
    expect(r.more).toBe(true)
    expect(r.images).toEqual([
      {
        id: 'ov:131d0ca1', provider: 'openverse', title: 'Spelt Lasagne', thumb: 'https://api.openverse.org/v1/images/131d0ca1/thumb/',
        credit: { author: 'avlxyz', license: 'CC BY-SA 2.0', url: 'https://www.flickr.com/photos/10559879@N00/2745932231' },
      },
      {
        id: 'ov:pd1', provider: 'openverse', title: 'Old lasagne', thumb: 'https://api.openverse.org/v1/images/pd1/thumb/',
        credit: { license: 'Public Domain' },
      },
    ])
    expect(parseOpenverse({ page: 3, page_count: 3, results: [] }).more).toBe(false)
    expect(parseOpenverse(null)).toEqual({ images: [], more: false })
  })

  it('Wikimedia: sortiert nach Trefferrang, HTML entfernt, nur Fotos', () => {
    const r = parseWikimedia(wikimedia)
    expect(r.more).toBe(true)
    expect(r.images.map((i) => i.id)).toEqual(['wm:62663324', 'wm:2'])
    expect(r.images[0]).toMatchObject({
      title: 'Mercimek çorbasi',
      credit: { author: 'E4024 & Freunde', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Mercimek_%C3%A7orbasi.jpg' },
    })
    expect(r.images[1]).toMatchObject({ title: 'Zweites', thumb: 'https://thumb.wikimedia.org/zwei.png', credit: { url: 'https://commons.wikimedia.org/wiki/File:Zweites.png' } })
    expect(parseWikimedia({ batchcomplete: true })).toEqual({ images: [], more: false })
  })

  it('Lizenzen und Bildnachweis lesbar', () => {
    expect(openverseLicense('by', '4.0')).toBe('CC BY 4.0')
    expect(openverseLicense('cc0', '1.0')).toBe('CC0 1.0')
    expect(openverseLicense('pdm', '1.0')).toBe('Public Domain')
    expect(openverseLicense(undefined)).toBeUndefined()
    // HTML aus den Wikimedia-Metadaten wird schlichter Text in einer Zeile
    expect(oneLine('<span>A&nbsp;&quot;B&quot;</span>\n  C')).toBe('A "B" C')
    expect(creditLabel({ author: 'Anna', license: 'CC BY 2.0' })).toBe('Foto: Anna · CC BY 2.0')
    expect(creditLabel({})).toBe('Foto: unbekannt')
  })
})

describe('Suche und Laden', () => {
  afterEach(() => vi.unstubAllGlobals())

  const respond = (routes: Record<string, unknown>) =>
    vi.fn(async (url: string) => {
      const hit = Object.entries(routes).find(([k]) => url.startsWith(k))
      if (!hit) return new Response('nein', { status: 500 })
      return hit[1] instanceof Blob ? new Response(hit[1]) : Response.json(hit[1])
    })

  it('mischt beide Quellen abwechselnd', async () => {
    vi.stubGlobal('fetch', respond({ 'https://api.openverse.org': openverse, 'https://commons.wikimedia.org': wikimedia }))
    const r = await searchImages('Lasagne')
    expect(r.images.map((i) => i.id)).toEqual(['ov:131d0ca1', 'wm:62663324', 'ov:pd1', 'wm:2'])
    expect(r).toMatchObject({ more: true, partial: false })
  })

  it('eine Quelle fällt aus: Treffer der anderen, als unvollständig markiert', async () => {
    vi.stubGlobal('fetch', respond({ 'https://commons.wikimedia.org': wikimedia }))
    const r = await searchImages('Linsensuppe', 2)
    expect(r.images).toHaveLength(2)
    expect(r.partial).toBe(true)
  })

  it('beide fallen aus: verständlicher Fehler', async () => {
    vi.stubGlobal('fetch', respond({}))
    await expect(searchImages('Linsensuppe')).rejects.toThrow('Bildsuche gerade nicht erreichbar')
  })

  it('leerer Suchbegriff fragt nichts an', async () => {
    const f = respond({})
    vi.stubGlobal('fetch', f)
    expect((await searchImages('  ')).images).toEqual([])
    expect(f).not.toHaveBeenCalled()
  })

  it('lädt Openverse-Bilder in voller Größe, sonst die Vorschau', async () => {
    const img: WebImage = { id: 'ov:abc', provider: 'openverse', title: '', thumb: 'https://thumb.test/abc.jpg', credit: {} }
    vi.stubGlobal('fetch', respond({ 'https://api.openverse.org/v1/images/abc/thumb/?full_size=true': new Blob(['gross'], { type: 'image/jpeg' }) }))
    expect(await (await downloadImage(img)).text()).toBe('gross')

    vi.stubGlobal('fetch', respond({ 'https://thumb.test/abc.jpg': new Blob(['klein'], { type: 'image/jpeg' }) }))
    expect(await (await downloadImage(img)).text()).toBe('klein')

    vi.stubGlobal('fetch', respond({}))
    await expect(downloadImage(img)).rejects.toThrow('Bild konnte nicht geladen werden')
  })

  it('fragt bei Wikimedia die große Fassung nach', async () => {
    const img: WebImage = { id: 'wm:42', provider: 'wikimedia', title: '', thumb: 'https://thumb.wikimedia.org/500px-x.jpg', credit: {} }
    const f = respond({
      'https://commons.wikimedia.org/w/api.php': { query: { pages: [{ pageid: 42, imageinfo: [{ thumburl: 'https://upload.test/1600px-x.jpg' }] }] } },
      'https://upload.test/1600px-x.jpg': new Blob(['gross'], { type: 'image/jpeg' }),
    })
    vi.stubGlobal('fetch', f)
    expect(await (await downloadImage(img)).text()).toBe('gross')
    expect(String(f.mock.calls[0][0])).toContain('pageids=42')
  })
})
