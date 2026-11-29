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
