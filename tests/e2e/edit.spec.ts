import type { Page } from '@playwright/test'
import { cards, expect, fixtureRepoFiles, inviteCode, openRecipe, test } from './fixtures.ts'
import type { MockGitHub } from './github-mock.ts'

const openEditor = async (page: Page, name: string) => {
  await openRecipe(page, name)
  await page.getByRole('button', { name: 'Bearbeiten' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bearbeiten' })).toBeVisible()
}

/** Aktionen einer Zutat/eines Schritts über das ⋮-Menü */
const rowAction = async (page: Page, row: string, action: string) => {
  await page.getByRole('button', { name: `${row}: Aktionen` }).click()
  await page.getByRole('dialog').getByRole('button', { name: action }).click()
}

test.describe('Rezept bearbeiten', () => {
  test('Felder und Zutaten ändern, speichern, nach Neuladen erhalten', async ({ app }) => {
    await openEditor(app, 'Schnelles Pesto')
    await expect(app.locator('.tabbar')).toHaveCount(0)

    await app.getByLabel('Name').fill('Mandelpesto')
    await app.getByLabel('Beschreibung').fill('Grün und schnell.')
    await app.getByLabel('Zeit (min)').fill('20')

    const amounts = app.getByLabel('Menge')
    await expect(amounts.first()).toHaveValue('70')
    await amounts.first().fill('1 ½')
    await app.locator('.edit-ing').getByLabel('Einheit').first().fill('Tassen')

    // Enter in der letzten Zutat legt eine neue Zeile an und springt hinein
    await app.getByLabel('Zutat', { exact: true }).last().press('Enter')
    await expect(amounts).toHaveCount(4)
    await expect(amounts.last()).toBeFocused()
    await amounts.last().fill('1')
    await app.locator('.edit-ing').getByLabel('Einheit').last().fill('Zehe')
    await app.getByLabel('Zutat', { exact: true }).last().fill('Knoblauch, gehackt')

    await app.getByRole('button', { name: /Vegan/ }).click() // abwählen
    await app.getByLabel('Tags').fill('Schnell, Sauce')
    await app.getByLabel('Quelle').fill('example.org/pesto')

    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.getByRole('heading', { level: 1, name: 'Mandelpesto' })).toBeVisible()
    await expect(app.getByText('Grün und schnell.')).toBeVisible()
    await expect(app.locator('.facts')).toContainText('20 min')
    const rows = app.locator('.ingredients li')
    await expect(rows.first()).toContainText('1 ½ Tassen')
    await expect(rows.last()).toContainText('1 Zehe')
    await expect(rows.last()).toContainText('Knoblauch, gehackt')
    await expect(app.locator('.badges')).not.toContainText('Vegan')
    await expect(app.locator('.badges')).toContainText('Sauce')
    await expect(app.locator('.source a')).toHaveAttribute('href', 'https://example.org/pesto')

    await app.waitForTimeout(400) // Speichern ist entprellt
    await app.reload()
    await expect(app.getByRole('heading', { level: 1, name: 'Mandelpesto' })).toBeVisible()
    await expect(app.locator('.ingredients li').last()).toContainText('Knoblauch')
  })

  test('auch über das Aktionsmenü erreichbar', async ({ app }) => {
    await openRecipe(app, 'Linsencurry')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('dialog').getByRole('button', { name: 'Bearbeiten' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Linsencurry')
  })

  test('ungültige Eingaben werden markiert, nichts wird gespeichert', async ({ app }) => {
    await openEditor(app, 'Schnelles Pesto')
    await app.getByLabel('Name').fill('  ')
    await app.getByLabel('Menge').first().fill('etwas')
    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.getByText('Bitte einen Namen eingeben')).toBeVisible()
    await expect(app.getByText(/Menge nicht lesbar/)).toBeVisible()
    await expect(app.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true')
    await expect(app.getByLabel('Name')).toBeFocused()

    // Korrigieren nimmt die Markierung weg
    await app.getByLabel('Name').fill('Pesto')
    await expect(app.getByText('Bitte einen Namen eingeben')).toHaveCount(0)
    await app.getByLabel('Menge').first().fill('70')
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Pesto' })).toBeVisible()
  })

  test('Abbrechen mit Änderungen fragt nach und verwirft', async ({ app }) => {
    await openEditor(app, 'Linsencurry')
    // ohne Änderungen: direkt zurück
    await app.getByRole('button', { name: 'Abbrechen' }).last().click()
    await expect(app.getByRole('heading', { level: 1, name: 'Linsencurry' })).toBeVisible()

    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.getByLabel('Name').fill('Etwas anderes')
    await app.getByRole('button', { name: 'Abbrechen' }).last().click()
    const dialog = app.getByRole('dialog', { name: 'Änderungen verwerfen?' })
    await dialog.getByRole('button', { name: 'Weiter bearbeiten' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Etwas anderes')

    await app.getByRole('button', { name: 'Abbrechen' }).last().click()
    await dialog.getByRole('button', { name: 'Verwerfen' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Linsencurry' })).toBeVisible()
  })

  test('Zurück-Geste behält den Entwurf, solange die App offen ist', async ({ app }) => {
    await openEditor(app, 'Linsencurry')
    await app.getByLabel('Name').fill('Linsencurry mit Spinat')
    await app.goBack()
    await expect(app.getByRole('heading', { level: 1, name: 'Linsencurry' })).toBeVisible()
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await expect(app.getByLabel('Name')).toHaveValue('Linsencurry mit Spinat')
    await expect(app.getByText('Nicht gespeicherte Änderungen wiederhergestellt')).toBeVisible()
  })

  test('Schritte umsortieren, einfügen und entfernen', async ({ app }) => {
    await openEditor(app, 'Schnelles Pesto')
    await rowAction(app, 'Schritt 2', 'Nach oben')
    await expect(app.getByLabel('Schritt 1', { exact: true })).toHaveValue('Alles fein pürieren.')

    await rowAction(app, 'Schritt 1', 'Schritt darunter einfügen')
    await expect(app.getByLabel('Schritt 2', { exact: true })).toBeFocused()
    await app.getByLabel('Schritt 2', { exact: true }).fill('Abschmecken.')

    await rowAction(app, 'Schritt 3', 'Schritt entfernen')
    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.locator('.steps li')).toHaveText(['Alles fein pürieren.', 'Abschmecken.'])
  })

  test('Zutat über das ⋮-Menü entfernen', async ({ app }) => {
    await openEditor(app, 'Schnelles Pesto')
    await rowAction(app, 'Zutat Olivenöl', 'Zutat entfernen')
    await expect(app.getByLabel('Zutat', { exact: true })).toHaveCount(2)
    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.locator('.ingredients li')).toHaveCount(2)
    await expect(app.locator('.ingredients')).not.toContainText('Olivenöl')
  })

  test('Zutat über die Abschnittsgrenze verschieben und Abschnitt umbenennen', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const titles = app.getByLabel('Abschnitt', { exact: true })
    await expect(titles.first()).toHaveValue('Vorteig')
    await titles.first().fill('Vorteig (abends)')

    // Hefe ist die letzte Zutat im Vorteig -> wandert an den Anfang des Hauptteigs
    await rowAction(app, 'Zutat Hefe', 'Nach unten')
    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.locator('.section-title', { hasText: 'Vorteig (abends)' })).toBeVisible()
    const sections = app.locator('.ing-section')
    await expect(sections.first().locator('li')).toHaveCount(1)
    await expect(sections.nth(1).locator('li').first()).toContainText('Hefe')
  })

  test('Zutaten per Drag & Drop umsortieren, auch in einen anderen Abschnitt', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const rows = app.locator('.edit-ing')
    const names = () => app.getByLabel('Zutat', { exact: true }).evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value))
    await expect.poll(names).toEqual(['Mehl', 'Hefe', 'Mehl', 'Ei', 'Salz', 'Milch, lauwarm'])
    // Zutatenliste weit oben ins Bild, damit beim Ziehen nichts mitscrollt
    await rows.first().evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 140))

    /** Zeile `from` am Griff greifen und über (oder unter) Zeile `to` loslassen */
    /** nachrückende Zeilen gleiten noch kurz (FLIP) – erst danach stimmen die gemessenen Lagen */
    const settled = () => app.waitForFunction(() =>
      !document.getAnimations().some((a) => (a.effect as KeyframeEffect | null)?.target?.closest('.edit-ing')),
    undefined, { timeout: 5000 })
    const drag = async (from: number, to: number, where: 'above' | 'below') => {
      await settled()
      const h = (await rows.nth(from).locator('.ing-grip').boundingBox())!
      const t = (await rows.nth(to).boundingBox())!
      const x = h.x + h.width / 2
      const y0 = h.y + h.height / 2
      await app.mouse.move(x, y0)
      await app.mouse.down()
      await app.mouse.move(x, y0 + 12, { steps: 3 })
      await expect(app.locator('.drag-ghost')).toBeVisible()
      await app.mouse.move(x, where === 'above' ? t.y + 6 : t.y + t.height - 6, { steps: 12 })
      await app.mouse.up()
      await expect(app.locator('.drag-ghost')).toHaveCount(0)
    }

    // Salz im Hauptteig ganz nach oben
    await drag(4, 2, 'above')
    await expect.poll(names).toEqual(['Mehl', 'Hefe', 'Salz', 'Mehl', 'Ei', 'Milch, lauwarm'])
    // Hefe aus dem Vorteig ans Ende des Hauptteigs
    await drag(1, 5, 'below')
    await expect.poll(names).toEqual(['Mehl', 'Salz', 'Mehl', 'Ei', 'Milch, lauwarm', 'Hefe'])

    // Esc bricht ab, nichts ändert sich
    await settled()
    const h = (await rows.nth(0).locator('.ing-grip').boundingBox())!
    const t = (await rows.nth(2).boundingBox())! // zweite Zeile im Hauptteig
    await app.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
    await app.mouse.down()
    await app.mouse.move(h.x + h.width / 2, t.y + 6, { steps: 6 })
    await expect(app.locator('.edit-ing.is-placeholder')).toHaveCount(1)
    // Vorschau: Mehl steht schon im Hauptteig
    await expect(app.locator('.edit-section').nth(1).locator('.edit-ing.is-placeholder')).toHaveCount(1)
    await app.keyboard.press('Escape')
    await expect(app.locator('.drag-ghost')).toHaveCount(0)
    await app.mouse.up()
    await expect.poll(names).toEqual(['Mehl', 'Salz', 'Mehl', 'Ei', 'Milch, lauwarm', 'Hefe'])

    await app.getByRole('button', { name: 'Speichern' }).click()
    const sections = app.locator('.ing-section')
    await expect(sections.first().locator('li')).toHaveCount(1)
    await expect(sections.nth(1).locator('li')).toHaveCount(5)
    await expect(sections.nth(1).locator('li').first()).toContainText('Salz')
    await expect(sections.nth(1).locator('li').last()).toContainText('Hefe')
  })

  test('Zutat mit dem Finger über die Abschnittsgrenze ziehen (Touch)', async ({ app, browserName }) => {
    test.skip(browserName !== 'chromium', 'Touch-Gesten lassen sich nur unter Chromium (CDP) simulieren')
    await openEditor(app, 'Testbrötchen')
    const rows = app.locator('.edit-ing')
    const names = () => app.getByLabel('Zutat', { exact: true }).evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value))
    await expect.poll(names).toEqual(['Mehl', 'Hefe', 'Mehl', 'Ei', 'Salz', 'Milch, lauwarm'])
    await rows.first().evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 140))

    // Milch (letzte Zeile im Hauptteig) an den Anfang des Vorteigs – die Zeile wechselt dabei die Liste
    const cdp = await app.context().newCDPSession(app)
    const h = (await rows.last().locator('.ing-grip').boundingBox())!
    const t = (await rows.first().boundingBox())!
    const x = h.x + h.width / 2
    const y0 = h.y + h.height / 2
    const y1 = t.y + 6
    const touch = (type: string, y?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x, y }] })
    const scrollBefore = await app.evaluate(() => window.scrollY)
    await touch('touchStart', y0)
    for (let i = 1; i <= 12; i++) await touch('touchMove', y0 + ((y1 - y0) * i) / 12)
    await expect(app.locator('.edit-section').first().locator('.edit-ing').first()).toHaveClass(/is-placeholder/)
    expect(await app.evaluate(() => window.scrollY)).toBe(scrollBefore) // Seite scrollt nicht mit dem Finger mit
    await touch('touchEnd')
    await expect(app.locator('.drag-ghost')).toHaveCount(0)
    await expect.poll(names).toEqual(['Milch, lauwarm', 'Mehl', 'Hefe', 'Mehl', 'Ei', 'Salz'])
  })

  test('neuer Abschnitt in einem Rezept ohne Abschnitte', async ({ app }) => {
    await openEditor(app, 'Schnelles Pesto')
    await expect(app.getByLabel('Abschnitt', { exact: true })).toHaveCount(0)
    await app.getByRole('button', { name: 'Abschnitt', exact: true }).first().click()
    const titles = app.getByLabel('Abschnitt', { exact: true })
    await expect(titles).toHaveCount(2)
    await expect(titles.last()).toBeFocused()
    await titles.last().fill('Zum Servieren')
    await app.getByLabel('Menge').last().fill('30')
    await app.locator('.edit-ing').getByLabel('Einheit').last().fill('g')
    await app.getByLabel('Zutat', { exact: true }).last().fill('Parmesan')
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.locator('.section-title', { hasText: 'Zum Servieren' })).toBeVisible()
    await expect(app.locator('.ing-section').last()).toContainText('Parmesan')
  })

  test('Formular passt in die Bildschirmbreite', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })

  test('Formular passt auch mit breiter Schrift', async ({ app }) => {
    // Linux ohne Windows-/Apple-Schriften (z. B. GitHub Actions) nimmt DejaVu Sans, deutlich breiter;
    // Verdana hat fast dieselben Maße – fehlt sie, greift DejaVu. Große Schrift am Handy wirkt ähnlich.
    await app.addStyleTag({ content: '* { font-family: Verdana, "DejaVu Sans", sans-serif !important; }' })
    await openEditor(app, 'Testbrötchen')
    // gegen die Bildschirmbreite: Chrome für Android vergrößert bei zu breitem Inhalt den Layout-Bereich
    // (innerWidth wächst mit) und verkleinert die ganze Seite
    const overflow = await app.evaluate(() => Math.max(document.documentElement.scrollWidth, window.innerWidth) - screen.width)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})

test.describe('Als Kopie speichern', () => {
  test('Änderungen als neues Rezept, das Original bleibt unverändert', async ({ app }) => {
    const before = await cards(app).count()
    await app.getByRole('button', { name: 'Favorit: Testbrötchen' }).click()
    await openEditor(app, 'Testbrötchen')
    await expect(app.getByRole('button', { name: 'Als Kopie' })).toHaveAttribute('title', /Original bleibt unverändert/)
    await app.getByLabel('Beschreibung').fill('Mit Dinkel statt Weizen.')

    // gleicher Name: „(Kopie)“ dahinter
    await app.getByRole('button', { name: 'Als Kopie' }).click()
    await expect(app.locator('.toast')).toHaveText('Als neues Rezept gespeichert – das Original ist unverändert')
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen (Kopie)' })).toBeVisible()
    await expect(app.getByText('Mit Dinkel statt Weizen.')).toBeVisible()

    // zurück: das Original, unverändert
    await app.goBack()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen', exact: true })).toBeVisible()
    await expect(app.getByText('Weiche Brötchen mit Vorteig – Testrezept.')).toBeVisible()

    // neuer Name: bleibt, wie er ist
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.getByLabel('Name').fill('Dinkelbrötchen')
    await app.getByRole('button', { name: 'Als Kopie' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Dinkelbrötchen' })).toBeVisible()

    await app.getByRole('link', { name: /Rezepte/ }).click()
    await expect(cards(app)).toHaveCount(before + 2)
    // nur das Original ist Favorit, die Kopien nicht
    await expect(app.locator('.favorite-btn[aria-pressed="true"]')).toHaveAccessibleName('Favorit: Testbrötchen')
  })

  test('neues Rezept: kein „Als Kopie“; ungültiges Formular wird nicht kopiert', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await expect(app.getByRole('button', { name: 'Als Kopie' })).toHaveCount(0)
    await app.goBack()
    await openEditor(app, 'Testbrötchen')
    await app.getByLabel('Name').fill('')
    await app.getByRole('button', { name: 'Als Kopie' }).click()
    await expect(app.locator('.toast')).toHaveText('Bitte die markierten Felder prüfen')
    await expect(app.getByRole('heading', { level: 1, name: 'Bearbeiten' })).toBeVisible()
  })
})

test.describe('Bearbeiten und Abgleich', () => {
  test.beforeEach(async ({ github }) => {
    github.write(fixtureRepoFiles())
  })

  test('Änderung wird in denselben Ordner im Repo hochgeladen', async ({ blank, github }) => {
    await connect(blank, github)
    await openEditor(blank, 'Linsencurry')
    await blank.getByLabel('Name').fill('Rotes Linsencurry')
    await blank.getByRole('button', { name: 'Speichern' }).click()
    await expect.poll(() => github.text('recipes/linsencurry/recipe.md') ?? '', { timeout: 15_000 }).toContain('name: Rotes Linsencurry')
    expect(github.paths().filter((p) => p.endsWith('recipe.md'))).toHaveLength(4)
  })

  test('nur ansehen: kein Bearbeiten', async ({ blank, github }) => {
    await connect(blank, github, 'read')
    await openRecipe(blank, 'Linsencurry')
    await expect(blank.getByRole('button', { name: 'Bearbeiten' })).toHaveCount(0)
    await blank.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await expect(blank.getByRole('dialog').getByRole('button', { name: 'Bearbeiten' })).toHaveCount(0)
  })
})

async function connect(page: Page, github: MockGitHub, mode: 'write' | 'read' = 'write') {
  await page.getByRole('button', { name: 'Sammlung verbinden' }).click()
  await page.getByPlaceholder(/einladen/).fill(inviteCode(github, mode))
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await expect(cards(page)).toHaveCount(4)
}

test.describe('Neues Rezept', () => {
  test('über den Plus-Knopf anlegen; Zurück führt danach zur Galerie', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Neues Rezept' })).toBeVisible()
    await expect(app.getByText('in 🔒 Privat')).toBeVisible()
    await expect(app.getByLabel('Name')).toBeFocused()

    await app.getByLabel('Name').fill('Rührei')
    await app.getByLabel('Portionen').fill('2')
    const ing = app.locator('.edit-ing')
    await ing.getByLabel('Menge').fill('4')
    await ing.getByLabel('Zutat', { exact: true }).fill('Eier')
    await ing.getByLabel('Zutat', { exact: true }).press('Enter')
    await ing.getByLabel('Menge').last().fill('1')
    await ing.getByLabel('Einheit').last().fill('Prise')
    await ing.getByLabel('Zutat', { exact: true }).last().fill('Salz')
    await app.getByLabel('Schritt 1', { exact: true }).fill('Eier verquirlen und stocken lassen.')
    await app.getByRole('button', { name: 'Speichern' }).click()

    await expect(app.getByRole('heading', { level: 1, name: 'Rührei' })).toBeVisible()
    await expect(app.locator('.servings')).toContainText('2')
    await expect(app.locator('.ingredients li')).toHaveCount(2)
    await expect(app.locator('.steps li')).toHaveText(['Eier verquirlen und stocken lassen.'])

    await app.getByRole('button', { name: 'Zurück' }).click()
    await expect(cards(app)).toHaveCount(5)
    await app.reload()
    await expect(cards(app)).toHaveCount(5)
  })

  test('ohne Namen wird nichts angelegt; Abbrechen ohne Eingaben fragt nicht', async ({ app }) => {
    await app.getByRole('link', { name: 'Neues Rezept' }).click()
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByText('Bitte einen Namen eingeben')).toBeVisible()
    await app.getByRole('button', { name: 'Abbrechen' }).last().click()
    await expect(cards(app)).toHaveCount(4)
  })

  test('leere Sammlung: „Rezept anlegen“', async ({ blank }) => {
    await expect(blank.getByRole('link', { name: 'Neues Rezept' })).toHaveCount(0)
    await blank.getByRole('button', { name: 'Rezept anlegen' }).click()
    await blank.getByLabel('Name').fill('Erstes Rezept')
    await blank.getByRole('button', { name: 'Speichern' }).click()
    await expect(blank.getByRole('heading', { level: 1, name: 'Erstes Rezept' })).toBeVisible()
  })

  test('Plus-Knopf verdeckt nicht die letzte Kachel', async ({ app }) => {
    await app.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const fab = await app.getByRole('link', { name: 'Neues Rezept' }).boundingBox()
    const last = await cards(app).last().boundingBox()
    expect(fab && last && last.y + last.height <= fab.y).toBe(true)
  })
})

test.describe('Neues Rezept und Abgleich', () => {
  test.beforeEach(async ({ github }) => {
    github.write(fixtureRepoFiles())
  })

  test('wird als eigener Ordner ins Repo hochgeladen', async ({ blank, github }) => {
    await connect(blank, github)
    await blank.getByRole('link', { name: 'Neues Rezept' }).click()
    await blank.getByLabel('Name').fill('Grüne Soße')
    await blank.getByRole('button', { name: 'Speichern' }).click()
    await expect.poll(() => github.text('recipes/gruene-sosse/recipe.md') ?? '', { timeout: 15_000 }).toContain('name: Grüne Soße')
  })

  test('nur ansehen: kein Plus-Knopf', async ({ blank, github }) => {
    await connect(blank, github, 'read')
    await expect(blank.getByRole('link', { name: 'Neues Rezept' })).toHaveCount(0)
  })
})

test.describe('Bilder im Formular', () => {
  // Playwright-WebKit kann in seinen flüchtigen Kontexten keine Blobs in IndexedDB speichern (siehe imageSearch.spec.ts)
  test.skip(({ browserName }) => browserName === 'webkit', 'WebKit im Test speichert keine Blobs in IndexedDB')

  /** kleines JPEG (16×12, einfarbig) */
  const JPEG = Buffer.from('/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKABJN//2Q==', 'base64')
  const photo = (name: string) => ({ name, mimeType: 'image/jpeg', buffer: JPEG })

  /** Bilder eines Rezepts laut gespeichertem Zustand – und welche Schlüssel noch im Bildspeicher liegen */
  const storedImages = (page: Page, name: string, also: string[] = []) => page.evaluate(async ({ name, also }) => {
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('keyval-store')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const get = (k: string) => new Promise<unknown>((res) => {
      const r = db.transaction('keyval').objectStore('keyval').get(k)
      r.onsuccess = () => res(r.result)
    })
    const st = await get('rezeptkiste-state') as { active: string; data: Record<string, { recipes: { name: string; images: string[] }[] }> }
    const images = st.data[st.active].recipes.find((r) => r.name === name)!.images
    const inStore = Object.fromEntries(await Promise.all([...images, ...also].map(async (k) => [k, !!(await get('img:' + k))] as const)))
    db.close()
    return { images, inStore }
  }, { name, also })

  test('schon gespeichertes Bild wird Hauptbild (als Kopie); „Foto entfernen“ nimmt das gezeigte Bild', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const [gallery] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Aus Galerie' }).click()])
    await gallery.setFiles([photo('a.jpg'), photo('b.jpg')])
    await expect(app.locator('.editor-image')).toHaveCount(2)
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()
    await expect.poll(async () => (await storedImages(app, 'Testbrötchen')).images.length).toBe(2)
    const [a, b] = (await storedImages(app, 'Testbrötchen')).images

    // b (schon gespeichert) zum Hauptbild: kommt als neue Kopie nach vorn – nur ein neues Hauptbild
    // legt der Abgleich als image.jpg ab; das alte b verschwindet aus dem Bildspeicher
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    await app.locator('.editor-image').nth(1).getByRole('button', { name: 'Als Hauptbild' }).click()
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()
    await expect.poll(async () => (await storedImages(app, 'Testbrötchen')).images[1]).toBe(a)
    const after = await storedImages(app, 'Testbrötchen', [b])
    expect(after.images).toHaveLength(2)
    expect([a, b]).not.toContain(after.images[0])
    expect(after.inStore).toEqual({ [after.images[0]]: true, [a]: true, [b]: false })

    // zweites Bild zeigen, über das Menü entfernen: das Hauptbild bleibt
    await app.getByRole('button', { name: 'Bild 2 von 2' }).click()
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('dialog', { name: 'Testbrötchen' }).getByRole('button', { name: 'Foto entfernen' }).click()
    await expect(app.getByRole('button', { name: /^Bild \d von/ })).toHaveCount(0)
    await expect.poll(async () => (await storedImages(app, 'Testbrötchen')).images).toEqual([after.images[0]])
  })

  test('Als Kopie: Kopie bekommt eigene Bilder, das Original behält seine', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const [gallery] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Aus Galerie' }).click()])
    await gallery.setFiles([photo('a.jpg')])
    await expect(app.locator('.editor-image')).toHaveCount(1)
    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect.poll(async () => (await storedImages(app, 'Testbrötchen')).images.length).toBe(1)
    const [a] = (await storedImages(app, 'Testbrötchen')).images

    // in der Kopie ein weiteres Bild dazu
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    const [more] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Aus Galerie' }).click()])
    await more.setFiles([photo('b.jpg')])
    await expect(app.locator('.editor-image')).toHaveCount(2)
    await app.getByRole('button', { name: 'Als Kopie' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen (Kopie)' })).toBeVisible()

    await expect.poll(async () => (await storedImages(app, 'Testbrötchen (Kopie)')).images.length).toBe(2)
    const copy = await storedImages(app, 'Testbrötchen (Kopie)')
    expect(copy.images[0]).not.toBe(a)
    expect(Object.values(copy.inStore)).toEqual([true, true])
    const original = await storedImages(app, 'Testbrötchen')
    expect(original).toEqual({ images: [a], inStore: { [a]: true } })
  })

  test('mehrere Bilder hinzufügen, Hauptbild wählen, entfernen; Galerie in der Rezeptansicht', async ({ app }) => {
    await openEditor(app, 'Testbrötchen')
    const images = app.locator('.editor-image')
    await expect(images).toHaveCount(0)

    // Kamera: ein Foto; Galerie: mehrere auf einmal
    const [camera] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Foto aufnehmen' }).click()])
    expect(camera.isMultiple()).toBe(false)
    await camera.setFiles([photo('kamera.jpg')])
    await expect(images).toHaveCount(1)
    const [gallery] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Aus Galerie' }).click()])
    expect(gallery.isMultiple()).toBe(true)
    await gallery.setFiles([photo('a.jpg'), photo('b.jpg')])
    await expect(images).toHaveCount(3)
    await expect(images.first()).toContainText('Hauptbild')

    // drittes Bild zum Hauptbild, dann das (neue) zweite entfernen
    const third = await images.nth(2).locator('img').getAttribute('src')
    await images.nth(2).getByRole('button', { name: 'Als Hauptbild' }).click()
    await expect(images.first().locator('img')).toHaveAttribute('src', third!)
    await expect(images.first()).toContainText('Hauptbild')
    await app.getByRole('button', { name: 'Bild 2 entfernen' }).click()
    await expect(images).toHaveCount(2)

    await app.getByRole('button', { name: 'Speichern' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()

    // Rezeptansicht: wischbare Galerie mit Punkten
    const dots = app.getByRole('button', { name: /^Bild \d von 2$/ })
    await expect(dots).toHaveCount(2)
    await expect(dots.first()).toHaveAttribute('aria-current', 'true')
    await dots.nth(1).click()
    await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true')

    // bleibt nach Neuladen erhalten
    await app.reload()
    await expect(app.getByRole('button', { name: /^Bild \d von 2$/ })).toHaveCount(2)

    // Verwerfen nimmt im Formular hinzugefügte Bilder nicht mit
    await app.getByRole('button', { name: 'Bearbeiten' }).click()
    const [more] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Aus Galerie' }).click()])
    await more.setFiles([photo('c.jpg')])
    await expect(images).toHaveCount(3)
    await app.getByRole('button', { name: 'Abbrechen' }).last().click()
    await app.getByRole('dialog', { name: 'Änderungen verwerfen?' }).getByRole('button', { name: 'Verwerfen' }).click()
    await expect(app.getByRole('button', { name: /^Bild \d von 2$/ })).toHaveCount(2)
  })
})
