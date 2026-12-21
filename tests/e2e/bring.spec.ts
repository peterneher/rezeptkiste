import type { Page, Route } from '@playwright/test'
import { encodeBring } from '../../src/lib/bring.ts'
import { FOODS } from '../../src/lib/nutritionData.ts'
import { decodeInvite, encodeInvite } from '../../src/lib/sync/invite.ts'
import { collectionOptions, expect, fixtureRepoFiles, inviteCode, openRecipe, test } from './fixtures.ts'

const WORKER = 'https://rezeptkiste-bring.test.workers.dev'
const TOKEN = 'app-geheim'

/** simulierter Bring-Worker (bring-proxy/worker.js) */
async function mockWorker(page: Page) {
  const sent: { list: string; items: { name: string; spec: string }[] }[] = []
  const ai = { photos: 0, texts: [] as string[], ocr: 'ok' as 'ok' | 'quota' | 'empty', details: [] as DetailsRequest[], detailsFail: false, creates: [] as { wish: string; recipe?: string }[] }
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS' }
  await page.route(`${WORKER}/**`, async (route: Route) => {
    const r = route.request()
    if (r.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (r.headers().authorization !== `Bearer ${TOKEN}`) return route.fulfill({ status: 401, headers: cors, json: { error: 'App-Schlüssel falsch' } })
    const path = new URL(r.url()).pathname
    if (path === '/lists') {
      return route.fulfill({ headers: cors, json: { lists: [{ uuid: 'list-zuhause-1', name: 'Zuhause' }, { uuid: 'list-party-22', name: 'Party' }], defaultList: 'list-zuhause-1' } })
    }
    if (path === '/items') {
      const body = r.postDataJSON()
      sent.push(body)
      return route.fulfill({ headers: cors, json: { added: body.items.length } })
    }
    const target = new URL(r.url()).searchParams.get('url')
    if (path === '/recipe') {
      if (target !== RECIPE_PAGE) return route.fulfill({ status: 422, headers: cors, json: { error: 'Auf der Seite wurde kein Rezept gefunden' } })
      return route.fulfill({ headers: cors, json: { url: RECIPE_PAGE, recipes: [RECIPE_LD], meta: { siteName: 'Kochseite' } } })
    }
    // Rezept aus Foto oder Text (Workers AI): erstes Foto Zutaten, zweites Zubereitung
    if (path === '/ai/ocr') {
      if (ai.ocr === 'quota') return route.fulfill({ status: 429, headers: cors, json: { error: 'x', code: 'ai_quota' } })
      if (ai.ocr === 'empty') return route.fulfill({ headers: cors, json: { text: '' } })
      ai.photos++
      return route.fulfill({ headers: cors, json: { text: ai.photos === 1 ? AI_OCR_1 : AI_OCR_2 } })
    }
    if (path === '/ai/recipe') {
      const text: string = r.postDataJSON().text
      ai.texts.push(text)
      if (text.includes('Kontingent')) return route.fulfill({ status: 429, headers: cors, json: { error: 'x', code: 'ai_quota' } })
      return route.fulfill({ headers: cors, json: { recipe: AI_RECIPE } })
    }
    // Rezept mit KI erstellen (nur Wunsch) oder anpassen (Wunsch und Rezepttext)
    if (path === '/ai/create') {
      const body = r.postDataJSON()
      ai.creates.push(body)
      if (body.wish.includes('Kontingent')) return route.fulfill({ status: 429, headers: cors, json: { error: 'x', code: 'ai_quota' } })
      return route.fulfill({ headers: cors, json: { recipe: body.recipe ? AI_ADAPTED : AI_CREATED } })
    }
    // Fehlende Angaben: pro Zutat das erste Lebensmittel der Auswahl
    if (path === '/ai/details') {
      const body: DetailsRequest = r.postDataJSON()
      ai.details.push(body)
      if (ai.detailsFail) return route.fulfill({ status: 429, headers: cors, json: { error: 'x', code: 'ai_quota' } })
      return route.fulfill({ headers: cors, json: { details: {
        ...AI_DETAILS, ingredients: body.ingredients.map((x, i) => ({ i: i + 1, food: x.candidates[0]?.[0] ?? 0, grams: 0 })),
      } } })
    }
    if (path === '/image' && target === RECIPE_LD.image) {
      return route.fulfill({ headers: { ...cors, 'content-type': 'image/jpeg' }, body: Buffer.from(JPEG, 'base64') })
    }
    return route.fulfill({ status: 404, headers: cors })
  })
  return Object.assign(sent, { ai })
}

// Rezept-Import: Daten, wie sie der Worker aus einer Rezeptseite liest (schema.org/Recipe)
const RECIPE_PAGE = 'https://www.kochseite.example/rezepte/kartoffelsuppe'
const RECIPE_LD = {
  '@type': 'Recipe',
  name: 'Kartoffelsuppe',
  description: 'Deftig und schnell.',
  image: 'https://img.kochseite.example/suppe.jpg',
  author: { '@type': 'Person', name: 'Oma Erna' },
  totalTime: 'PT45M',
  recipeYield: '4 Portionen',
  recipeIngredient: ['1 kg Kartoffeln, mehligkochend', '1 Zwiebel', '1 l Gemüsebrühe', 'n. B. Petersilie'],
  recipeInstructions: [{ '@type': 'HowToStep', text: 'Kartoffeln schälen und würfeln.' }, { '@type': 'HowToStep', text: 'In Brühe weich kochen.' }],
}
// Rezept aus Foto: was die KI abschreibt bzw. daraus macht
const AI_OCR_1 = 'Omas Apfelkuchen\nTeig: 250 g Mehl, 125 g Butter'
const AI_OCR_2 = 'Teig kneten. Äpfel darauf, 45 Min. backen.'
const AI_RECIPE = {
  name: 'Omas Apfelkuchen',
  servings: 12,
  servingsUnit: 'Stück',
  time_min: 45,
  ingredients: [{ title: 'Teig', items: ['250 g Mehl', '125 g Butter, weich'] }, { title: 'Belag', items: ['1 kg Äpfel'] }],
  steps: [{ title: '', steps: ['Teig kneten.', 'Äpfel darauf verteilen und 45 Min. backen.'] }],
}
// Rezept mit KI: neu geschrieben bzw. „Testbrötchen“ vegan angepasst
const AI_CREATED = {
  name: 'Linsencurry',
  description: 'Schnell und würzig.',
  servings: 4,
  servingsUnit: 'Portionen',
  time_min: 30,
  ingredients: [{ title: '', items: ['200 g rote Linsen', '1 Zwiebel', '400 ml Kokosmilch'] }],
  steps: [{ title: '', steps: ['Zwiebel andünsten.', 'Linsen und Kokosmilch dazu, 15 Minuten köcheln.'] }],
  changes: 'Neues Rezept geschrieben.',
}
const AI_ADAPTED = {
  name: 'Vegane Testbrötchen',
  servings: 6,
  servingsUnit: 'Stück',
  ingredients: [
    { title: 'Vorteig', items: ['50 g Mehl', '0,25 g Hefe'] },
    { title: 'Hauptteig', items: ['250 g Mehl', '2 EL Apfelmus', '1 Prise Salz', '125 ml Haferdrink (lauwarm)'] },
  ],
  steps: [{ title: '', steps: ['Vorteig anrühren.', 'Alles kneten und backen.'] }],
  changes: 'Ei durch Apfelmus und Milch durch Haferdrink ersetzt, auf 6 Stück halbiert.',
}
interface DetailsRequest { ingredients: { line: string; candidates: [number, string][] }[]; categories: string[] }
const AI_DETAILS = {
  difficulty: 2, time_min: 60, category: 'Backen & Süßspeisen', tags: ['Kuchen', 'Herbst'],
  diet: ['vegetarian'], allergens: ['gluten', 'milk'],
}
/** kleines JPEG (wie in imageSearch.spec.ts) */
const JPEG = '/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKABJN//2Q=='

async function setupOwnWorker(page: Page, token = TOKEN) {
  await page.getByRole('link', { name: /Mehr/ }).click()
  await page.getByRole('button', { name: /Einkaufsliste an Bring! senden/ }).click()
  await page.getByRole('button', { name: 'Eigener Worker' }).click()
  await page.getByPlaceholder(/workers\.dev/).fill(WORKER.replace('https://', ''))
  await page.getByLabel(/App-Schlüssel/).fill(token)
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click()
}

test.describe('Bring!', () => {
  test('einrichten, Liste wählen, offene Einträge senden', async ({ app }) => {
    const sent = await mockWorker(app)
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Einkaufen' }).click()

    // ohne Einrichtung kein Knopf
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await expect(app.getByRole('button', { name: /An Bring! senden/ })).toHaveCount(0)

    await setupOwnWorker(app)
    await expect(app.getByText('In welche Bring-Liste')).toBeVisible()
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await expect(app.getByRole('button', { name: /Liste „Zuhause“/ })).toBeVisible()

    await app.getByRole('link', { name: /Einkauf/ }).click()
    await app.locator('.shop-row', { hasText: 'Hefe' }).getByRole('button', { name: 'Abhaken' }).click()
    await app.getByRole('button', { name: 'An Bring! senden (Zuhause)' }).click()
    await expect(app.getByText('3 Einträge an „Zuhause“ gesendet')).toBeVisible()

    // nur offene Einträge, Menge als Freitext; danach abgehakt
    expect(sent).toHaveLength(1)
    expect(sent[0].list).toBe('list-zuhause-1')
    expect(sent[0].items).toContainEqual({ name: 'Mehl', spec: '600 g' })
    expect(sent[0].items.map((i) => i.name)).not.toContain('Salz') // immer im Haus
    expect(sent[0].items.map((i) => i.name)).not.toContain('Hefe')
    await expect(app.getByText('Erledigt (4)')).toBeVisible()
    await expect(app.getByRole('button', { name: /An Bring! senden/ })).toHaveCount(0)

    // Liste wechseln
    await app.getByRole('link', { name: /Mehr/ }).click()
    await app.getByRole('button', { name: /Liste „Zuhause“/ }).click()
    await app.getByRole('button', { name: 'Party' }).click()
    await app.keyboard.press('Escape')
    await expect(app.getByRole('button', { name: /Liste „Party“/ })).toBeVisible()

    // bleibt nach dem Neuladen erhalten
    await app.reload()
    await app.getByRole('link', { name: /Mehr/ }).click()
    await expect(app.getByRole('button', { name: /Liste „Party“/ })).toBeVisible()
  })

  test('Option: Zutaten aus Rezepten direkt an Bring! senden', async ({ app }) => {
    const sent = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()

    await app.getByRole('button', { name: /Liste „Zuhause“/ }).click()
    const direct = app.getByLabel(/direkt an Bring! senden/)
    await expect(direct).not.toBeChecked()
    await direct.check()
    await app.keyboard.press('Escape')
    await expect(app.getByText('verbunden · Zutaten direkt an Bring!')).toBeVisible()

    // ganzes Rezept
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Einkaufen' }).click()
    await expect(app.getByText(/Zutaten an „Zuhause“ gesendet/)).toBeVisible()
    expect(sent).toHaveLength(1)
    expect(sent[0].list).toBe('list-zuhause-1')
    expect(sent[0].items).toContainEqual({ name: 'Mehl', spec: '600 g' })
    // schon gesendet: Haken, kein zweites Senden
    await app.getByRole('button', { name: 'Mehl ist an Bring! gesendet' }).first().click()
    await expect(app.getByText('Mehl ist schon an Bring! gesendet')).toBeVisible()
    expect(sent).toHaveLength(1)

    // eigene Einkaufsliste bleibt leer
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await expect(app.locator('.shop-row')).toHaveCount(0)

    // bleibt nach dem Neuladen eingestellt; Option wieder aus -> eigene Liste
    await app.reload()
    await app.getByRole('link', { name: /Mehr/ }).click()
    await app.getByRole('button', { name: /Liste „Zuhause“/ }).click()
    await expect(app.getByLabel(/direkt an Bring! senden/)).toBeChecked()
    await app.getByLabel(/direkt an Bring! senden/).uncheck()
    await app.keyboard.press('Escape')
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Einkaufen' }).click()
    await expect(app.getByText(/Zutaten auf der Einkaufsliste/)).toBeVisible()
    expect(sent).toHaveLength(1)
  })

  test('direkt an Bring!, aber Bring! nicht erreichbar: landet auf der Einkaufsliste', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.getByRole('button', { name: /Liste „Zuhause“/ }).click()
    await app.getByLabel(/direkt an Bring! senden/).check()
    await app.keyboard.press('Escape')

    await app.route(`${WORKER}/items`, (route) => route.fulfill({
      status: 502, headers: { 'access-control-allow-origin': '*' }, json: { error: 'Bring! antwortet nicht' },
    }))
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Milch an Bring! senden' }).click()
    await expect(app.getByText('Bring! nicht erreichbar – Milch auf der Einkaufsliste')).toBeVisible()
    await expect(app.getByRole('button', { name: 'Milch von der Einkaufsliste nehmen' })).toBeVisible()
  })

  test('falscher App-Schlüssel: verständliche Meldung', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app, 'falsch')
    await expect(app.getByText('App-Schlüssel falsch')).toBeVisible()
  })

  test('per Bring-Link weitergeben und übernehmen', async ({ app }) => {
    await mockWorker(app)
    const code = encodeBring({ url: WORKER, token: TOKEN, list: 'list-party-22', listName: 'Party' })
    await app.goto(`#/bring/${code}`)
    await expect(app.getByRole('heading', { name: 'Bring!: Party' })).toBeVisible()
    await app.getByRole('button', { name: /hier im Browser|Bring! verbinden/ }).click()
    await app.getByRole('button', { name: 'Verbinden', exact: true }).click()
    // Liste steht im Code: keine Auswahl nötig, weiter zur Einkaufsliste
    await expect(app.getByRole('heading', { name: 'Einkaufsliste' })).toBeVisible()

    await app.getByRole('link', { name: /Mehr/ }).click()
    await app.getByRole('button', { name: /Liste „Party“/ }).click()
    await app.getByRole('button', { name: 'An Haushaltsmitglieder weitergeben' }).click()
    await expect(app.getByRole('img', { name: /QR-Code/ })).toBeVisible()
    // geschlossen und wieder geöffnet: wieder die Auswahl, nicht der QR-Code
    await app.keyboard.press('Escape')
    await app.getByRole('button', { name: /Liste „Party“/ }).click()
    await expect(app.getByRole('button', { name: 'An Haushaltsmitglieder weitergeben' })).toBeVisible()
    await expect(app.getByRole('img', { name: /QR-Code/ })).toHaveCount(0)
  })

  test('Bring-Verbindung reist mit der Sammlungs-Einladung', async ({ blank, github }) => {
    github.write(fixtureRepoFiles())
    await mockWorker(blank)
    // Gerät A: Sammlung verbinden, Bring einrichten, Einladung erzeugen
    await blank.getByRole('button', { name: 'Sammlung verbinden' }).click()
    await blank.getByPlaceholder(/einladen/).fill(inviteCode(github))
    await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await setupOwnWorker(blank)
    await blank.getByRole('button', { name: 'Zuhause' }).click()
    await collectionOptions(blank, 'Familie')
    await blank.getByRole('button', { name: 'Jemanden einladen' }).click()
    await expect(blank.getByLabel(/Bring-Verbindung mitgeben/)).toBeChecked()
    expect(decodeInvite(await copiedLink(blank))?.bring).toEqual({ url: WORKER, token: TOKEN, list: 'list-zuhause-1', listName: 'Zuhause' })

    await blank.getByLabel(/Bring-Verbindung mitgeben/).uncheck()
    expect(decodeInvite(await copiedLink(blank))?.bring).toBeUndefined()
  })

  test('Einladung mit Bring-Verbindung annehmen: Bring ist gleich eingerichtet', async ({ blank, github }) => {
    github.write(fixtureRepoFiles())
    const sent = await mockWorker(blank)
    const code = encodeInvite({
      repo: github.repo, token: github.token, mode: 'write', name: 'Familie', icon: '🏠',
      bring: { url: WORKER, token: TOKEN, list: 'list-zuhause-1', listName: 'Zuhause' },
    })
    await blank.getByRole('button', { name: 'Sammlung verbinden' }).click()
    await blank.getByPlaceholder(/einladen/).fill(code)
    await expect(blank.getByText('mit Bring! (Zuhause)', { exact: false })).toBeVisible()
    await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await expect(blank.getByText(/Bring! eingerichtet/)).toBeVisible()

    await openRecipe(blank, 'Linsencurry')
    await blank.getByRole('button', { name: 'Einkaufen' }).click()
    await blank.getByRole('link', { name: /Einkauf/ }).click()
    await blank.getByRole('button', { name: /An Bring! senden/ }).click()
    await expect.poll(() => sent.length).toBe(1)
    expect(sent[0].list).toBe('list-zuhause-1')
  })
})

test.describe('Rezept-Import', () => {
  test('ohne Worker: Hinweis auf die Einrichtung', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    await expect(app.getByRole('dialog').getByText(/braucht die App den Rezeptkiste-Worker/)).toBeVisible()
    await app.getByRole('button', { name: /Unter Mehr → Bring! einrichten/ }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Mehr' })).toBeVisible()
  })

  test('Link einfügen, Formular prüfen, speichern', async ({ app, browserName }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()

    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    const dialog = app.getByRole('dialog')
    await dialog.getByLabel('Adresse der Rezeptseite').fill('https://www.kochseite.example/gibts-nicht')
    await dialog.getByRole('button', { name: 'Importieren' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('Auf dieser Seite wurden keine Rezeptdaten gefunden')

    await dialog.getByLabel('Adresse der Rezeptseite').fill(`Probier mal: ${RECIPE_PAGE}`)
    await dialog.getByRole('button', { name: 'Importieren' }).click()
    // WebKit im Test speichert keine Blobs in IndexedDB (wie imageSearch.spec.ts) – dort ohne Bild
    const withImage = browserName !== 'webkit'
    await expect(app.locator('.toast')).toHaveText(withImage
      ? 'Rezept übernommen – bitte vor dem Speichern prüfen'
      : 'Rezept übernommen, das Bild ließ sich aber nicht laden')
    await expect(dialog).toHaveCount(0)

    // alles im Formular, noch nicht gespeichert
    await expect(app.getByLabel('Name')).toHaveValue('Kartoffelsuppe')
    await expect(app.getByLabel('Zeit (min)')).toHaveValue('45')
    await expect(app.getByLabel('Menge').first()).toHaveValue('1')
    await expect(app.locator('.edit-ing').getByLabel('Einheit').first()).toHaveValue('kg')
    await expect(app.getByLabel('Zutat', { exact: true }).first()).toHaveValue('Kartoffeln, mehligkochend')
    await expect(app.getByLabel('Schritt 2', { exact: true })).toHaveValue('In Brühe weich kochen.')
    await expect(app.getByLabel('Quelle')).toHaveValue(RECIPE_PAGE)
    if (withImage) {
      await expect(app.locator('.editor-image img')).toBeVisible()
      await expect(app.locator('.editor-images')).toContainText('Foto: Oma Erna / Kochseite')
    } else await expect(app.locator('.editor-image')).toHaveCount(0)

    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Kartoffelsuppe' })).toBeVisible()
    if (withImage) {
      await expect(app.locator('.hero-img')).toBeVisible()
      await expect(app.getByText('Foto: Oma Erna / Kochseite')).toBeVisible()
    }
    await expect(app.getByRole('link', { name: 'kochseite.example' })).toHaveAttribute('href', RECIPE_PAGE)
  })

  test('im Web suchen (Suchmaschine wird gemerkt), Link einfügen und importieren', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    const opened: string[] = []
    await app.context().route(/^https:\/\/(duckduckgo\.com|www\.ecosia\.org)\//, (route) => {
      opened.push(route.request().url())
      return route.fulfill({ contentType: 'text/html', body: '<p>Suchergebnisse</p>' })
    })
    // Zwischenablage simulieren: Lesen klappt nicht in jedem Test-Browser
    await app.evaluate((text) => {
      Object.defineProperty(navigator.clipboard, 'readText', { configurable: true, value: async () => text })
    }, `Schau mal: ${RECIPE_PAGE}`)

    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByLabel('Name').fill('Linsencurry')
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    const dialog = app.getByRole('dialog')
    const query = dialog.getByRole('searchbox', { name: 'Rezept im Web suchen' })
    await expect(query).toHaveValue('Linsencurry')
    // Name nachträglich geändert: Suchfeld folgt, solange dort nichts selbst getippt wurde
    await dialog.getByRole('button', { name: 'Schließen' }).click()
    await app.getByLabel('Name').fill('Linsensuppe')
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    await expect(query).toHaveValue('Linsensuppe')
    await query.fill('Linsencurry')
    await dialog.getByRole('button', { name: 'Schließen' }).click()
    await app.getByLabel('Name').fill('Dal')
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    await expect(query).toHaveValue('Linsencurry')
    await expect(dialog.getByLabel('Suchmaschine')).toHaveValue('ecosia')
    await dialog.getByLabel('Suchmaschine').selectOption('duckduckgo')

    const popup = app.context().waitForEvent('page')
    await query.press('Enter')
    await (await popup).close()
    expect(opened).toEqual(['https://duckduckgo.com/?q=Linsencurry%20Rezept'])
    // Formular und Dialog bleiben offen
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Einfügen' }).click()
    await expect(dialog.getByLabel('Adresse der Rezeptseite')).toHaveValue(RECIPE_PAGE)
    await dialog.getByRole('button', { name: 'Importieren' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Kartoffelsuppe')

    // die Wahl der Suchmaschine bleibt auf dem Gerät
    await app.reload()
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    await expect(app.getByRole('dialog').getByLabel('Suchmaschine')).toHaveValue('duckduckgo')
  })

  test('Einfügen ohne Link in der Zwischenablage: Hinweis', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.evaluate(() => {
      Object.defineProperty(navigator.clipboard, 'readText', { configurable: true, value: async () => 'nur Text' })
    })
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Von Webseite importieren' }).click()
    await app.getByRole('dialog').getByRole('button', { name: 'Einfügen' }).click()
    await expect(app.locator('.toast')).toHaveText('In der Zwischenablage ist kein Link')
  })

  test('per „Teilen“ geschickter Link wird gleich importiert', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()

    await app.goto(`./?share_title=Suppe&share_text=${encodeURIComponent(`Lecker! ${RECIPE_PAGE}`)}`)
    await expect(app.getByLabel('Name')).toHaveValue('Kartoffelsuppe')
    // Teilen-Parameter und Import-Route verschwinden aus der Adresse: Neuladen importiert nicht erneut
    expect(new URL(app.url()).search).toBe('')
    await expect.poll(() => new URL(app.url()).hash).toBe('#/neu')
    await app.reload()
    await expect(app.getByRole('heading', { level: 1, name: 'Neues Rezept' })).toBeVisible()
    await expect(app.getByRole('dialog')).toHaveCount(0)
  })

  test('geteilter Link, während eine Nur-Ansehen-Sammlung offen ist: Sammlung wählen, dann Import', async ({ app }) => {
    await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    // zusätzliche Sammlung „Familie“ (nur ansehen) anlegen und öffnen. Vorher neu laden:
    // die App speichert Ausstehendes beim Verlassen und würde den Eintrag sonst überschreiben
    await app.reload()
    await expect(app.locator('.tabbar')).toBeVisible()
    await app.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open('keyval-store')
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      const store = () => db.transaction('keyval', 'readwrite').objectStore('keyval')
      const st = await new Promise<Record<string, unknown>>((res) => {
        const r = store().get('rezeptkiste-state')
        r.onsuccess = () => res(r.result)
      })
      const collections = [...(st.collections as object[]), { id: 'familie', name: 'Familie', icon: '🏠', categories: [], mode: 'read' }]
      const data = { ...(st.data as object), familie: { recipes: [], plan: {}, shopping: [] } }
      await new Promise((res) => { store().put({ ...st, collections, data, active: 'familie', defaultCollection: 'familie' }, 'rezeptkiste-state').onsuccess = res })
      db.close()
    })

    await app.goto(`./?share_url=${encodeURIComponent(RECIPE_PAGE)}`)
    await expect(app.getByRole('heading', { name: 'Nur zum Ansehen' })).toBeVisible()
    await app.getByRole('button', { name: 'In 🔒 Privat anlegen' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Kartoffelsuppe')
    await expect(app.getByText('in 🔒 Privat')).toBeVisible()
  })
})

test.describe('Rezept aus Foto oder Text', () => {
  test('ohne Worker: Hinweis auf die Einrichtung', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Aus Foto oder Text' }).click()
    await expect(app.getByRole('dialog').getByText(/braucht die App den Rezeptkiste-Worker/)).toBeVisible()
  })

  test('Fotos aus der Galerie: abschreiben, gleich erkennen, Fotos als Bilder im Formular', async ({ app, browserName }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()

    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Aus Foto oder Text' }).click()
    const dialog = app.getByRole('dialog')
    const photo = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: Buffer.from(JPEG, 'base64') })
    const text = dialog.getByLabel('Rezepttext')
    // WebKit im Test speichert keine Blobs in IndexedDB (wie beim Webseiten-Import)
    const withImages = browserName !== 'webkit'

    // Lesen schlägt fehl: Meldung, nichts erkannt
    ai.ocr = 'quota'
    await dialog.getByTestId('ai-photo-input').setInputFiles([photo('karte.jpg')])
    await expect(dialog.getByRole('alert')).toHaveText(/Gratis-Kontingent der KI ist aufgebraucht/)
    await expect(text).toHaveValue('')
    // kein Text auf dem Foto: Hinweis, noch nichts erkannt – das Foto bleibt gemerkt
    ai.ocr = 'empty'
    await dialog.getByTestId('ai-photo-input').setInputFiles([photo('kuchen.jpg')])
    await expect(dialog.getByRole('alert')).toHaveText('Auf dem Foto wurde kein Text erkannt')
    await expect(dialog.getByText('Das Foto kommt mit dem Rezept als Bild ins Formular.')).toBeVisible()
    expect(ai.texts).toEqual([])
    ai.ocr = 'ok'

    // „Aus Galerie“ erlaubt mehrere Fotos; sind sie abgeschrieben, wird das Rezept gleich erkannt
    const [gallery] = await Promise.all([app.waitForEvent('filechooser'), dialog.getByRole('button', { name: 'Aus Galerie' }).click()])
    expect(gallery.isMultiple()).toBe(true)
    await gallery.setFiles([photo('karte-vorne.jpg'), photo('karte-hinten.jpg')])
    await expect(app.locator('.toast')).toHaveText(withImages
      ? 'Rezept erkannt – bitte vor dem Speichern prüfen'
      : 'Rezept erkannt, die Fotos ließen sich aber nicht als Bilder speichern')
    await expect(dialog).toHaveCount(0)
    expect(ai.texts).toEqual([`${AI_OCR_1}\n\n${AI_OCR_2}`])

    // alles im Formular, noch nicht gespeichert
    await expect(app.getByLabel('Name')).toHaveValue('Omas Apfelkuchen')
    await expect(app.getByLabel('Zeit (min)')).toHaveValue('45')
    await expect(app.getByLabel('Abschnitt', { exact: true }).first()).toHaveValue('Teig')
    await expect(app.getByLabel('Menge').first()).toHaveValue('250')
    await expect(app.locator('.edit-ing').getByLabel('Einheit').first()).toHaveValue('g')
    await expect(app.getByLabel('Zutat', { exact: true }).nth(1)).toHaveValue('Butter, weich')
    await expect(app.getByLabel('Schritt 2', { exact: true })).toHaveValue('Äpfel darauf verteilen und 45 Min. backen.')
    // alle drei Fotos (auch das ohne Text) sind Bilder des Rezepts – das erste ist Hauptbild
    if (withImages) {
      await expect(app.locator('.editor-image img')).toHaveCount(3)
      await expect(app.locator('.editor-image').first()).toContainText('Hauptbild')
    }

    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Omas Apfelkuchen' })).toBeVisible()
    if (withImages) await expect(app.getByRole('button', { name: /^Bild \d von 3$/ })).toHaveCount(3)
  })

  test('Kamera-Knopf (ein Foto) und eingefügter Text', async ({ app }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Aus Foto oder Text' }).click()
    const dialog = app.getByRole('dialog')
    const text = dialog.getByLabel('Rezepttext')

    // eingefügter Text: erst auf Knopfdruck erkannt; Fehler der KI lassen den Text stehen
    await text.fill('Kontingent')
    await dialog.getByRole('button', { name: 'Rezept erkennen' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(/Gratis-Kontingent der KI ist aufgebraucht/)
    await expect(text).toHaveValue('Kontingent')

    // „Foto aufnehmen“ öffnet die Kamera (capture, nur ein Foto – mit „multiple“ zeigt Android nur die Galerie);
    // der Text des Fotos wird an den vorhandenen angehängt und gleich erkannt
    await text.fill('Notiz von Oma')
    await expect(dialog.getByTestId('ai-camera-input')).toHaveAttribute('capture', 'environment')
    const [camera] = await Promise.all([app.waitForEvent('filechooser'), dialog.getByRole('button', { name: 'Foto aufnehmen' }).click()])
    expect(camera.isMultiple()).toBe(false)
    await camera.setFiles([{ name: 'karte.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(JPEG, 'base64') }])
    await expect(dialog).toHaveCount(0)
    expect(ai.texts.at(-1)).toBe(`Notiz von Oma\n\n${AI_OCR_1}`)
    await expect(app.getByLabel('Name')).toHaveValue('Omas Apfelkuchen')
  })
})

/** Link über „Link kopieren“ abgreifen (Zwischenablage im Test ersetzt) */
function copiedLink(page: Page) {
  return page.evaluate(async () => {
    let copied = ''
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t: string) => { copied = t } }, configurable: true })
    ;[...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Link kopieren'))!.click()
    await new Promise((r) => setTimeout(r, 50))
    return copied
  })
}

test.describe('Fehlende Angaben vorschlagen', () => {
  test('alles schon ausgefüllt: Hinweis statt Anfrage', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.getByRole('button', { name: 'Fehlende Angaben vorschlagen' }).click()
    await expect(app.locator('.toast')).toHaveText(/sind schon ausgefüllt/)
    await expect(app.getByRole('dialog')).toHaveCount(0)
  })

  test('ohne Worker: Hinweis auf die Einrichtung', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.getByPlaceholder(/durch Komma getrennt/).fill('')
    await app.getByRole('button', { name: 'Fehlende Angaben vorschlagen' }).click()
    await expect(app.getByRole('dialog', { name: 'Fehlende Angaben' }).getByText(/braucht die App den Rezeptkiste-Worker/)).toBeVisible()
  })

  test('Fehler der KI: Meldung, „Nochmal versuchen“ klappt', async ({ app }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.getByPlaceholder(/durch Komma getrennt/).fill('')

    ai.detailsFail = true
    await app.getByRole('button', { name: 'Fehlende Angaben vorschlagen' }).click()
    const sheet = app.getByRole('dialog', { name: 'Fehlende Angaben' })
    await expect(sheet.getByRole('alert')).toHaveText(/Gratis-Kontingent der KI ist aufgebraucht/)
    await expect(sheet.getByRole('link', { name: 'Anleitung' })).toBeVisible()
    ai.detailsFail = false
    await sheet.getByRole('button', { name: 'Nochmal versuchen' }).click()
    // nur Tags war leer – nur dafür gibt es einen Vorschlag
    await expect(sheet.getByRole('checkbox')).toHaveCount(1)
    await sheet.getByRole('button', { name: 'Übernehmen' }).click()
    await expect(app.getByPlaceholder(/durch Komma getrennt/)).toHaveValue('Kuchen, Herbst')
  })

  test('Vorschläge prüfen, auswählen und nur in leere Felder übernehmen', async ({ app }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()

    // Rezept aus Text: Name, Mengen, Zutaten, Schritte und Zeit (45 min) sind dann da, der Rest fehlt
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Aus Foto oder Text' }).click()
    await app.getByRole('dialog').getByLabel('Rezepttext').fill('Omas Apfelkuchen …')
    await app.getByRole('dialog').getByRole('button', { name: 'Rezept erkennen' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Omas Apfelkuchen')

    await app.getByRole('button', { name: 'Fehlende Angaben vorschlagen' }).click()
    const sheet = app.getByRole('dialog', { name: 'Fehlende Angaben' })
    await expect(sheet.getByText(/Die KI kann Allergene übersehen/)).toBeVisible()

    // geschickt wurden die Zutatenzeilen samt Auswahl aus der Nährwerttabelle und die Kategorien der Sammlung
    const req = ai.details[0]
    expect(req.ingredients.map((x) => x.line)).toEqual(['250 g Mehl', '125 g Butter, weich', '1 kg Äpfel'])
    expect(req.ingredients[2].candidates[0][1]).toBe('Apfel, roh')
    expect(req.categories).toContain('Backen & Süßspeisen')

    // Nährwerte pro Stück: Gewicht aus der Zeile × Tabellenwert (alles in g, also nicht geschätzt)
    const kcalOf = (id: number) => FOODS.find((f) => f[0] === id)![3]
    const grams = [250, 125, 1000]
    const kcal = Math.round(req.ingredients.reduce((a, x, i) => a + (kcalOf(x.candidates[0][0]) * grams[i]) / 100, 0) / 12)
    await expect(sheet.getByText(new RegExp(`^${kcal} kcal · \\d+ g Fett`))).toBeVisible()
    await sheet.getByText('So gerechnet').click()
    await expect(sheet.getByText('→ Apfel, roh · 1000 g')).toBeVisible()
    await expect(sheet.getByText(/Schweizer Nährwertdatenbank/)).toBeVisible()

    // Zeit ist schon ausgefüllt: kein Vorschlag dafür; Tags abwählen
    await expect(sheet.getByRole('checkbox')).toHaveCount(6)
    await expect(sheet.getByRole('checkbox', { name: /^Zeit/ })).toHaveCount(0)
    await sheet.getByRole('checkbox', { name: /^Tags/ }).uncheck()
    await sheet.getByRole('button', { name: 'Übernehmen' }).click()
    await expect(app.locator('.toast')).toHaveText('Vorschläge übernommen – bitte vor dem Speichern prüfen')
    await expect(sheet).toHaveCount(0)

    await expect(app.getByLabel('Zeit (min)')).toHaveValue('45')
    await expect(app.getByLabel('Kategorie')).toHaveValue('Backen & Süßspeisen')
    await expect(app.getByPlaceholder(/durch Komma getrennt/)).toHaveValue('')
    await expect(app.getByRole('button', { name: 'leicht', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(app.getByRole('button', { name: /Vegetarisch/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(app.getByRole('button', { name: '🌾 Gluten', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(app.getByRole('button', { name: /^🥛 Milch/ })).toHaveAttribute('aria-pressed', 'true')
    await expect(app.getByLabel('Kalorien (kcal)')).toHaveValue(String(kcal))

    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Omas Apfelkuchen' })).toBeVisible()
  })
})

test.describe('Rezept mit KI erstellen oder anpassen', () => {
  test('ohne Worker: Hinweis auf die Einrichtung', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Mit KI erstellen' }).click()
    await expect(app.getByRole('dialog').getByText(/braucht die App den Rezeptkiste-Worker/)).toBeVisible()
  })

  test('Wunsch eintippen: Rezept landet im Formular, mit Stichwort KI-Vorschlag', async ({ app }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Mit KI erstellen' }).click()
    const dialog = app.getByRole('dialog', { name: 'Rezept mit KI erstellen' })
    const wish = dialog.getByLabel('Was möchtest du kochen?')

    // Fehler der KI: Meldung, der Wunsch bleibt stehen
    await wish.fill('Kontingent')
    await dialog.getByRole('button', { name: 'Rezept erstellen' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(/Gratis-Kontingent der KI ist aufgebraucht/)
    await expect(wish).toHaveValue('Kontingent')

    // Enter schickt ab
    await wish.fill('Linsencurry für 4, schnell')
    await wish.press('Enter')
    await expect(dialog).toHaveCount(0)
    expect(ai.creates.at(-1)).toEqual({ wish: 'Linsencurry für 4, schnell' })
    await expect(app.locator('.toast')).toHaveText('Rezept erstellt – bitte vor dem Speichern prüfen')
    await expect(app.getByLabel('Name')).toHaveValue('Linsencurry')
    await expect(app.getByLabel('Zeit (min)')).toHaveValue('30')
    await expect(app.getByPlaceholder(/durch Komma getrennt/)).toHaveValue('KI-Vorschlag')

    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Linsencurry' })).toBeVisible()
    await expect(app.getByText('rote Linsen')).toBeVisible()
  })

  test('Rezept anpassen: Vorschläge antippen, Ergebnis im Formular, rückgängig machen', async ({ app }) => {
    const { ai } = await mockWorker(app)
    await setupOwnWorker(app)
    await app.getByRole('button', { name: 'Zuhause' }).click()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await expect(app.getByLabel('Kalorien (kcal)')).toHaveValue('230')

    await app.getByRole('button', { name: 'Mit KI anpassen' }).click()
    const dialog = app.getByRole('dialog', { name: 'Rezept mit KI anpassen' })
    await dialog.getByRole('button', { name: 'vegan', exact: true }).click()
    await dialog.getByRole('button', { name: 'für 2 Personen' }).click()
    await expect(dialog.getByLabel('Änderungswunsch')).toHaveValue('vegan, für 2 Personen')
    await dialog.getByRole('button', { name: 'Anpassen', exact: true }).click()
    await expect(dialog).toHaveCount(0)

    // geschickt: Wunsch und das Rezept als Text
    const req = ai.creates.at(-1)!
    expect(req.wish).toBe('vegan, für 2 Personen')
    expect(req.recipe).toContain('Titel: Testbrötchen')
    expect(req.recipe).toContain('[Hauptteig]')
    expect(req.recipe).toContain('- 1 Ei')

    // übernommen: Titel, Menge, Zutaten; Nährwerte und Allergene geleert, Kategorie bleibt
    const note = app.locator('.ai-adapted')
    await expect(note).toContainText('Ei durch Apfelmus')
    await expect(note).toContainText('Nährwerte, Allergene und Ernährungsformen sind geleert')
    await expect(app.getByLabel('Name')).toHaveValue('Vegane Testbrötchen')
    await expect(app.getByLabel('Kalorien (kcal)')).toHaveValue('')
    await expect(app.getByRole('button', { name: '🌾 Gluten', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await expect(app.getByLabel('Kategorie')).toHaveValue('Backen & Süßspeisen')
    await expect(app.locator('input[value="Apfelmus"]')).toHaveCount(1)

    // rückgängig: alles wie vorher
    await note.getByRole('button', { name: 'Rückgängig' }).click()
    await expect(note).toHaveCount(0)
    await expect(app.getByLabel('Name')).toHaveValue('Testbrötchen')
    await expect(app.getByLabel('Kalorien (kcal)')).toHaveValue('230')
    await expect(app.locator('input[value="Apfelmus"]')).toHaveCount(0)

    // nochmal anpassen; eine weitere Änderung schließt den Hinweis (Rückgängig würfe sie sonst weg)
    await app.getByRole('button', { name: 'Mit KI anpassen' }).click()
    await dialog.getByLabel('Änderungswunsch').fill('vegan')
    await dialog.getByRole('button', { name: 'Anpassen', exact: true }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Vegane Testbrötchen')
    await expect(note).toBeVisible()
    await app.getByLabel('Beschreibung').fill('Ohne Ei und Milch.')
    await expect(note).toHaveCount(0)

    // als Kopie speichern: das Original bleibt unverändert
    await app.getByRole('button', { name: 'Als Kopie' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Vegane Testbrötchen' })).toBeVisible()
    await expect(app.getByText('Haferdrink')).toBeVisible()
    await app.goBack()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen', exact: true })).toBeVisible()
    await expect(app.getByText('Haferdrink')).toHaveCount(0)
    // eigene Portionszahl (12 Stück), nicht die der eben angesehenen Kopie
    await expect(app.locator('.ingredients li', { hasText: 'Milch' })).toContainText('250 ml')
  })

  test('leeres Rezept: Hinweis statt Anfrage', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Mit KI anpassen' }).click()
    await expect(app.locator('.toast')).toHaveText('Bitte zuerst Zutaten oder Schritte eintragen')
    await expect(app.getByRole('dialog')).toHaveCount(0)
  })
})
