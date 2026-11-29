import type { Download, Page } from '@playwright/test'
import { collectionOptions, expect, openRecipe, test } from './fixtures.ts'

const JPEG_BLUE = Buffer.from('/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCaAoAv/9k=', 'base64')

/** Drucken, Teilen und Zwischenablage abfangen; ohne Datei-Teilen landet alles im Download */
async function stubSystem(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { printed: string[]; shared: string[] }
    w.printed = []
    w.shared = []
    window.print = () => { w.printed.push(document.title) }
    Object.defineProperty(navigator, 'canShare', { value: undefined, configurable: true })
    Object.defineProperty(navigator, 'share', { value: async (d: ShareData) => { w.shared.push(d.text ?? '') }, configurable: true })
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { w.shared.push(t) } }, configurable: true })
  })
}

/** Dateien aus einem (unkomprimierten) ZIP lesen */
async function unzip(download: Download): Promise<Record<string, Buffer>> {
  const chunks: Buffer[] = []
  for await (const c of await download.createReadStream()) chunks.push(c as Buffer)
  const buf = Buffer.concat(chunks)
  const end = buf.length - 22
  expect(buf.readUInt32LE(end)).toBe(0x06054b50)
  const out: Record<string, Buffer> = {}
  let p = buf.readUInt32LE(end + 16)
  for (let i = 0; i < buf.readUInt16LE(end + 10); i++) {
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const offset = buf.readUInt32LE(p + 42)
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8')
    const start = offset + 30 + buf.readUInt16LE(offset + 26) + buf.readUInt16LE(offset + 28)
    out[name] = buf.subarray(start, start + size)
    p += 46 + nameLen
  }
  return out
}

const openExport = async (page: Page, recipe: string) => {
  await openRecipe(page, recipe)
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click()
  await page.getByRole('dialog', { name: recipe }).getByRole('button', { name: 'Exportieren & drucken' }).click()
  return page.getByRole('dialog', { name: 'Rezept exportieren' })
}

test.describe('Rezept exportieren', () => {
  test('drucken bzw. als PDF speichern: Rezeptname als Titel, Druckansicht ohne Bedienelemente', async ({ app }) => {
    await stubSystem(app)
    const sheet = await openExport(app, 'Schnelles Pesto')
    await expect(sheet.getByText('Für 4 Portionen, wie gerade angezeigt')).toBeVisible()
    await sheet.getByRole('button', { name: /Drucken oder als PDF speichern/ }).click()
    await expect(sheet).toBeHidden()
    expect(await app.evaluate(() => (window as unknown as { printed: string[] }).printed)).toEqual(['Schnelles Pesto'])

    await app.emulateMedia({ media: 'print' })
    await expect(app.getByRole('heading', { level: 1, name: 'Schnelles Pesto' })).toBeVisible()
    await expect(app.getByText('70 g')).toBeVisible()
    await expect(app.getByRole('button', { name: 'Kochen' })).toBeHidden()
    await expect(app.getByRole('navigation')).toBeHidden()
    await expect(app.getByRole('button', { name: 'Weitere Aktionen' })).toBeHidden()
    await expect(app.locator('.servings')).toHaveText(/4\s*Portionen/)
  })

  test('als Text teilen, umgerechnet auf die gewählten Portionen', async ({ app }) => {
    await stubSystem(app)
    await openRecipe(app, 'Schnelles Pesto')
    await app.getByRole('button', { name: 'mehr', exact: true }).click()
    await expect(app.getByText('Umgerechnet von 4 auf 5 Portionen.')).toBeVisible()
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('dialog', { name: 'Schnelles Pesto' }).getByRole('button', { name: 'Exportieren & drucken' }).click()
    await app.getByRole('dialog', { name: 'Rezept exportieren' }).getByRole('button', { name: /Als Text teilen/ }).click()
    await expect.poll(() => app.evaluate(() => (window as unknown as { shared: string[] }).shared.length)).toBe(1)
    const text = await app.evaluate(() => (window as unknown as { shared: string[] }).shared[0])
    expect(text).toMatch(/^Schnelles Pesto\n/)
    expect(text).toContain('5 Portionen')
    expect(text).toContain('ZUTATEN')
    expect(text).toContain('ZUBEREITUNG\n1. Mandeln rösten.\n2. Alles fein pürieren.')
  })

  test('als Markdown-Datei im Rezeptkiste-Format', async ({ app }) => {
    await stubSystem(app)
    const sheet = await openExport(app, 'Schnelles Pesto')
    const [download] = await Promise.all([
      app.waitForEvent('download'),
      sheet.getByRole('button', { name: /Rezept-Datei/ }).click(),
    ])
    expect(download.suggestedFilename()).toBe('schnelles-pesto.md')
    const chunks: Buffer[] = []
    for await (const c of await download.createReadStream()) chunks.push(c as Buffer)
    const md = Buffer.concat(chunks).toString('utf8')
    expect(md).toMatch(/^---\nid: r-[a-z0-9]{8}\nname: Schnelles Pesto\n/)
    expect(md).toContain('1. Mandeln rösten.')
  })
})

test.describe('Sammlung exportieren', () => {
  test('Rezeptkiste-Format: ZIP mit allen Rezepten, Bildern und FORMAT.md', async ({ app, browserName }) => {
    // WebKit im Test speichert keine Blobs in IndexedDB (siehe imageSearch.spec.ts) – dort ohne Foto
    const withImage = browserName !== 'webkit'
    if (withImage) {
      await openRecipe(app, 'Linsencurry')
      await app.locator('input[type=file]').setInputFiles({ name: 'eigen.jpg', mimeType: 'image/jpeg', buffer: JPEG_BLUE })
      await expect(app.getByText('Foto gespeichert')).toBeVisible()
    }
    await stubSystem(app)

    await collectionOptions(app, 'Privat')
    await app.getByRole('button', { name: 'Sammlung exportieren' }).click()
    const sheet = app.getByRole('dialog', { name: '„Privat“ exportieren' })
    await sheet.getByRole('button', { name: /Rezeptkiste-Format/ }).click()
    await expect(sheet.getByText('Fertig zum Speichern:')).toBeVisible()
    await expect(sheet.getByText(/^privat-\d{4}-\d{2}-\d{2}\.zip$/)).toBeVisible()
    const [download] = await Promise.all([app.waitForEvent('download'), sheet.getByRole('button', { name: 'Speichern' }).click()])
    expect(download.suggestedFilename()).toMatch(/^privat-\d{4}-\d{2}-\d{2}\.zip$/)
    await expect(sheet).toBeHidden()

    const files = await unzip(download)
    const paths = Object.keys(files)
    expect(paths).toContain('collection.yaml')
    expect(paths).toContain('FORMAT.md')
    expect(paths).toContain('shopping-list.yaml')
    expect(paths.filter((p) => /^recipes\/[^/]+\/recipe\.md$/.test(p))).toHaveLength(4)
    if (withImage) expect([...files['recipes/linsencurry/image.jpg'].subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    expect(files['collection.yaml'].toString('utf8')).toContain('name: Privat')
  })

  test('für andere Apps: ein Ordner pro Rezept mit schema.org-recipe.json', async ({ app }) => {
    await stubSystem(app)
    await collectionOptions(app, 'Privat')
    await app.getByRole('button', { name: 'Sammlung exportieren' }).click()
    const sheet = app.getByRole('dialog', { name: '„Privat“ exportieren' })
    await sheet.getByRole('button', { name: /Für andere Rezept-Apps/ }).click()
    const [download] = await Promise.all([app.waitForEvent('download'), sheet.getByRole('button', { name: 'Speichern' }).click()])
    expect(download.suggestedFilename()).toMatch(/^privat-schema-org-\d{4}-\d{2}-\d{2}\.zip$/)

    const files = await unzip(download)
    const json = Object.keys(files).filter((p) => p.endsWith('/recipe.json'))
    expect(json).toHaveLength(4)
    const pesto = JSON.parse(files['schnelles-pesto/recipe.json'].toString('utf8'))
    expect(pesto).toMatchObject({ '@context': 'https://schema.org', '@type': 'Recipe', name: 'Schnelles Pesto', recipeYield: 4 })
    expect(pesto.recipeIngredient).toContain('70 g Mandeln, blanchierte')
  })

  test('„Anderes Format“ führt zurück zur Auswahl', async ({ app }) => {
    await collectionOptions(app, 'Privat')
    await app.getByRole('button', { name: 'Sammlung exportieren' }).click()
    const sheet = app.getByRole('dialog', { name: '„Privat“ exportieren' })
    await sheet.getByRole('button', { name: /Rezeptkiste-Format/ }).click()
    await sheet.getByRole('button', { name: 'Anderes Format' }).click()
    await expect(sheet.getByRole('button', { name: /Für andere Rezept-Apps/ })).toBeVisible()
  })
})
