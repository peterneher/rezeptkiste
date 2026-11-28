import type { Page, Route } from '@playwright/test'
import { encodeBring } from '../../src/lib/bring.ts'
import { decodeInvite, encodeInvite } from '../../src/lib/sync/invite.ts'
import { collectionOptions, expect, fixtureRepoFiles, inviteCode, openRecipe, test } from './fixtures.ts'

const WORKER = 'https://rezeptkiste-bring.test.workers.dev'
const TOKEN = 'app-geheim'

/** simulierter Bring-Worker (bring-proxy/worker.js) */
async function mockWorker(page: Page) {
  const sent: { list: string; items: { name: string; spec: string }[] }[] = []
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
    return route.fulfill({ status: 404, headers: cors })
  })
  return sent
}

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
    await expect(app.getByText('4 Einträge an „Zuhause“ gesendet')).toBeVisible()

    // nur offene Einträge, Menge als Freitext; danach abgehakt
    expect(sent).toHaveLength(1)
    expect(sent[0].list).toBe('list-zuhause-1')
    expect(sent[0].items).toContainEqual({ name: 'Mehl', spec: '600 g' })
    expect(sent[0].items.map((i) => i.name)).not.toContain('Hefe')
    await expect(app.getByText('Erledigt (5)')).toBeVisible()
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
