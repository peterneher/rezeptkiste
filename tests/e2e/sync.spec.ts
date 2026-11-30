import { cards, collectionOptions, expect, fixtureRepoFiles, inviteCode, openRecipe, test } from './fixtures.ts'

test.describe('GitHub-Abgleich', () => {
  test.beforeEach(async ({ github }) => {
    github.write(fixtureRepoFiles())
  })

  test('Familie per Einladungscode verbinden: alle Rezepte kommen an', async ({ blank, github }) => {
    await blank.getByRole('button', { name: 'Sammlung verbinden' }).click()
    await blank.getByPlaceholder(/einladen/).fill(inviteCode(github))
    await expect(blank.getByText('ansehen und bearbeiten')).toBeVisible()
    await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()

    await expect(blank.locator('.collection-switch')).toHaveText(/Familie/)
    await expect(cards(blank)).toHaveCount(4)
    await expect(blank.locator('.sync-badge.ok')).toContainText('abgeglichen')
    // beim Verbinden wird nichts zurückgeschrieben
    expect(github.log.filter((l) => !l.startsWith('GET'))).toEqual([])
  })

  test('Änderungen werden automatisch hochgeladen', async ({ blank, github }) => {
    await connect(blank, github)
    await openRecipe(blank, 'Schnelles Pesto')
    await blank.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await blank.getByRole('button', { name: 'Rezept löschen' }).click()
    await blank.getByRole('button', { name: /Wirklich löschen/ }).click()

    await openRecipe(blank, 'Linsencurry')
    await blank.getByRole('button', { name: 'Einkaufen' }).click()

    await expect.poll(() => github.paths(), { timeout: 15_000 }).not.toContain('recipes/schnelles-pesto/recipe.md')
    await expect.poll(() => github.text('shopping-list.yaml') ?? '', { timeout: 15_000 }).toContain('Kokosmilch')
  })

  test('Änderungen im Repo erscheinen nach dem Abgleich', async ({ blank, github }) => {
    await connect(blank, github)
    const md = github.text('recipes/linsencurry/recipe.md')!.replace('time_min: 30', 'time_min: 55')
    github.write({ 'recipes/linsencurry/recipe.md': md })
    await blank.locator('.sync-badge').click()
    await expect(blank.locator('.card', { hasText: 'Linsencurry' })).toContainText('55 min')
  })

  test('Einladungslink im Browser öffnen', async ({ blank, github }) => {
    await blank.goto(`#/einladen/${inviteCode(github)}`)
    await expect(blank.getByRole('heading', { name: 'Einladung: Familie' })).toBeVisible()
    // auf dem Handy: Hinweis auf die installierte App, aber auch direkt im Browser nutzbar
    await blank.getByRole('button', { name: /hier im Browser|Sammlung hinzufügen/ }).click()
    await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await expect(cards(blank)).toHaveCount(4)
  })

  test('falscher Zugangsschlüssel: verständliche Meldung, keine Sammlung angelegt', async ({ blank, github }) => {
    await blank.getByRole('button', { name: 'Sammlung verbinden' }).click()
    await blank.getByRole('button', { name: 'Eigenes GitHub-Repo' }).click()
    await blank.getByPlaceholder('benutzername/meine-rezepte').fill(`https://github.com/${github.repo}.git`)
    await blank.getByPlaceholder('github_pat_…').fill('github_pat_falsch')
    await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await expect(blank.getByText(/Zugangsschlüssel ungültig/)).toBeVisible()
    await blank.keyboard.press('Escape')
    await blank.getByRole('link', { name: /Mehr/ }).click()
    await expect(blank.locator('.collection-row')).toHaveCount(1)
  })

  test('nur ansehen: keine Änderungen möglich, nichts wird hochgeladen', async ({ blank, github }) => {
    await connect(blank, github, 'read')
    await expect(blank.getByText('👁 nur ansehen')).toBeVisible()
    await openRecipe(blank, 'Linsencurry')
    await expect(blank.getByRole('button', { name: 'Foto aufnehmen' })).toHaveCount(0)
    await expect(blank.getByRole('button', { name: 'Einkaufen' })).toBeDisabled()
    await blank.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await expect(blank.getByRole('button', { name: 'Rezept löschen' })).toHaveCount(0)
    await expect(blank.getByRole('button', { name: 'Foto aufnehmen' })).toHaveCount(0)
    await expect(blank.getByRole('button', { name: 'Foto aus Galerie' })).toHaveCount(0)
    await blank.keyboard.press('Escape')
    await blank.getByRole('link', { name: /Einkauf/ }).click()
    await expect(blank.getByText(/nur zum Ansehen/)).toBeVisible()
    expect(github.log.filter((l) => !l.startsWith('GET'))).toEqual([])
  })

  test('jemanden einladen: QR-Code und Link', async ({ blank, github }) => {
    await connect(blank, github)
    await collectionOptions(blank, 'Familie')
    await blank.getByRole('button', { name: 'Jemanden einladen' }).click()
    await expect(blank.getByRole('img', { name: 'QR-Code der Einladung' })).toBeVisible()
    await blank.getByRole('button', { name: 'kann nur ansehen' }).click()
    await expect(blank.getByRole('img', { name: 'QR-Code der Einladung' })).toHaveCount(0)
    await blank.getByPlaceholder('github_pat_…').fill(github.readToken)
    await expect(blank.getByRole('img', { name: 'QR-Code der Einladung' })).toBeVisible()
  })

  test('lokale Sammlung „Privat“ mit einem leeren Repo verbinden: Rezepte werden hochgeladen', async ({ app, github }) => {
    // leeres Repo simulieren
    github.head = null
    await collectionOptions(app, 'Privat')
    await app.getByRole('button', { name: /Mit GitHub-Repo verbinden/ }).click()
    await app.getByRole('button', { name: 'Eigenes GitHub-Repo' }).click()
    await app.getByPlaceholder('benutzername/meine-rezepte').fill(github.repo)
    await app.getByPlaceholder('github_pat_…').fill(github.token)
    await app.getByRole('button', { name: 'Verbinden', exact: true }).click()
    await expect(app.locator('.sync-badge.ok')).toContainText('abgeglichen')
    expect(github.paths()).toEqual([
      'collection.yaml',
      'recipes/linsencurry/recipe.md',
      'recipes/schnelles-pesto/recipe.md',
      'recipes/sonntagsbraten/recipe.md',
      'recipes/testbroetchen/recipe.md',
    ])
    await expect(app.getByRole('button', { name: /keine Sicherung/ })).toHaveCount(0)
  })
})

async function connect(page: import('@playwright/test').Page, github: import('./github-mock.ts').MockGitHub, mode: 'write' | 'read' = 'write') {
  await page.getByRole('button', { name: 'Sammlung verbinden' }).click()
  await page.getByPlaceholder(/einladen/).fill(inviteCode(github, mode))
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await expect(cards(page)).toHaveCount(4)
}
