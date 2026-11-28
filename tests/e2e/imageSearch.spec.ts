import type { Page, Route } from '@playwright/test'
import { expect, openRecipe, test } from './fixtures.ts'

const cors = { 'access-control-allow-origin': '*' }
/** winzige JPEGs (16×12, einfarbig) */
const JPEG_ORANGE = Buffer.from('/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKABJN//2Q==', 'base64')
const JPEG_BLUE = Buffer.from('/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCaAoAv/9k=', 'base64')

/** simulierte Openverse- und Wikimedia-Schnittstellen; merkt sich Suchbegriffe und geladene Bilder */
async function mockImageSources(page: Page) {
  const jpeg = JPEG_ORANGE
  const log = { queries: [] as string[], downloads: [] as string[] }

  await page.route('https://api.openverse.org/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.includes('/thumb/')) {
      if (url.searchParams.get('full_size')) log.downloads.push(url.pathname)
      return route.fulfill({ headers: { ...cors, 'content-type': 'image/jpeg' }, body: jpeg })
    }
    const q = url.searchParams.get('q') ?? ''
    log.queries.push(q)
    const page = Number(url.searchParams.get('page') ?? 1)
    const results = q === 'nichts' ? [] : [1, 2].map((n) => ({
      id: `ov-${page}-${n}`, title: `${q} Openverse ${page}-${n}`,
      thumbnail: `https://api.openverse.org/v1/images/ov-${page}-${n}/thumb/`,
      creator: `Fotografin ${n}`, license: 'by', license_version: '2.0',
      foreign_landing_url: `https://www.flickr.com/photos/test/${n}`,
    }))
    return route.fulfill({ headers: cors, json: { page, page_count: 2, results } })
  })

  await page.route('https://commons.wikimedia.org/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.get('pageids')) {
      return route.fulfill({ headers: cors, json: { query: { pages: [{ pageid: 7, imageinfo: [{ thumburl: 'https://upload.wikimedia.org/1600px-test.jpg' }] }] } } })
    }
    const q = (url.searchParams.get('gsrsearch') ?? '').replace('filetype:bitmap ', '')
    if (q === 'nichts' || url.searchParams.get('gsroffset') !== '0') return route.fulfill({ headers: cors, json: { batchcomplete: true } })
    return route.fulfill({
      headers: cors,
      json: {
        query: {
          pages: [{
            pageid: 7, index: 1, title: `File:${q}.jpg`,
            imageinfo: [{
              mime: 'image/jpeg', thumburl: 'https://upload.wikimedia.org/500px-test.jpg',
              descriptionurl: 'https://commons.wikimedia.org/wiki/File:Test.jpg',
              extmetadata: { ObjectName: { value: `${q} auf Wikimedia` }, Artist: { value: '<a href="//x">Wiki-Koch</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } },
            }],
          }],
        },
      },
    })
  })

  await page.route('https://upload.wikimedia.org/**', (route) => {
    const path = new URL(route.request().url()).pathname
    if (!path.includes('/500px-')) log.downloads.push(path) // Vorschau zählt nicht
    return route.fulfill({ headers: { ...cors, 'content-type': 'image/jpeg' }, body: jpeg })
  })
  return log
}

test.describe('Bild online suchen', () => {
  // Playwright-WebKit kann in seinen flüchtigen Kontexten keine Blobs in IndexedDB speichern
  // (Safari auf dem iPhone schon) – Bilder lassen sich dort also gar nicht ablegen.
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit im Test speichert keine Blobs in IndexedDB')

  test('sucht mit dem Rezeptnamen, übernimmt ein Bild mit Bildnachweis', async ({ app }) => {
    const log = await mockImageSources(app)
    await openRecipe(app, 'Linsencurry')
    await expect(app.locator('.hero-img img')).toHaveCount(0)

    await app.getByRole('button', { name: 'Bild online suchen' }).click()
    const sheet = app.getByRole('dialog', { name: 'Bild online suchen' })
    await expect(sheet.getByLabel('Suchbegriff')).toHaveValue('Linsencurry')
    // beide Quellen abwechselnd
    const tiles = sheet.locator('.img-tile')
    await expect(tiles).toHaveCount(3)
    await expect(tiles.nth(1)).toHaveAccessibleName('Linsencurry auf Wikimedia')

    // eigener Suchbegriff, weitere Seite
    await sheet.getByLabel('Suchbegriff').fill('lentil curry')
    await sheet.getByRole('button', { name: 'Suchen' }).click()
    await expect(tiles.first()).toHaveAccessibleName('lentil curry Openverse 1-1')
    await sheet.getByRole('button', { name: 'Mehr Bilder' }).click()
    await expect(tiles).toHaveCount(5)
    await expect(sheet.getByRole('button', { name: 'Mehr Bilder' })).toHaveCount(0)
    expect(log.queries).toEqual(['Linsencurry', 'lentil curry', 'lentil curry'])

    // auswählen zeigt den Nachweis, übernehmen speichert Bild + Nachweis
    await tiles.nth(1).click()
    await expect(tiles.nth(1)).toHaveAttribute('aria-pressed', 'true')
    await expect(sheet.getByText('Foto: Wiki-Koch · CC BY-SA 4.0')).toBeVisible()
    await sheet.getByRole('button', { name: 'Übernehmen' }).click()
    await expect(app.getByText('Bild übernommen')).toBeVisible()
    await expect(sheet).toHaveCount(0)
    expect(log.downloads).toEqual(['/1600px-test.jpg'])

    await expect(app.locator('.hero-img img')).toHaveCount(1)
    const credit = app.locator('.hero-credit')
    await expect(credit).toHaveText('Foto: Wiki-Koch · CC BY-SA 4.0')
    await expect(credit).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Test.jpg')

    // bleibt nach dem Neuladen erhalten
    await app.reload()
    await expect(app.locator('.hero-img img')).toHaveCount(1)
    await expect(app.locator('.hero-credit')).toHaveText('Foto: Wiki-Koch · CC BY-SA 4.0')

    // Foto entfernen nimmt auch den Nachweis weg
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('button', { name: 'Foto entfernen' }).click()
    await expect(app.locator('.hero-img img')).toHaveCount(0)
    await expect(app.locator('.hero-credit')).toHaveCount(0)
  })

  test('eigenes Foto ersetzt den Nachweis, keine Treffer werden gemeldet', async ({ app }) => {
    await mockImageSources(app)
    await openRecipe(app, 'Linsencurry')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('dialog', { name: 'Linsencurry' }).getByRole('button', { name: 'Bild online suchen' }).click()
    const sheet = app.getByRole('dialog', { name: 'Bild online suchen' })
    await sheet.locator('.img-tile').first().click()
    await expect(sheet.getByText('Foto: Fotografin 1 · CC BY 2.0')).toBeVisible()
    await sheet.getByRole('button', { name: 'Übernehmen' }).click()
    await expect(app.locator('.hero-credit')).toHaveText('Foto: Fotografin 1 · CC BY 2.0')

    await app.locator('input[type=file]').setInputFiles({ name: 'eigen.jpg', mimeType: 'image/jpeg', buffer: JPEG_BLUE })
    await expect(app.getByText('Foto gespeichert')).toBeVisible()
    await expect(app.locator('.hero-credit')).toHaveCount(0)

    await app.getByRole('button', { name: 'Bild online suchen' }).click()
    await sheet.getByLabel('Suchbegriff').fill('nichts')
    await sheet.getByLabel('Suchbegriff').press('Enter')
    await expect(sheet.getByText('Keine Bilder zu „nichts“ gefunden.')).toBeVisible()
  })
})
