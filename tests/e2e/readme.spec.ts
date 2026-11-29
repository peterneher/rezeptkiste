// Screenshots für die README: npm run screens:readme
// Ablage: docs/screenshots/<name>.png (im Repo). Nur Android, mit den Beispielrezepten der App.
import type { Page } from '@playwright/test'
import { cards, expect, fixtureRepoFiles, inviteCode, openRecipe, test } from './fixtures.ts'

const DIR = 'docs/screenshots'

// etwas kleinere Pixeldichte als das echte Pixel 7 – reicht für die README und hält die Dateien klein
test.use({ deviceScaleFactor: 2 })
test.skip(({ browserName }) => browserName !== 'chromium', 'README-Screenshots nur auf Android')

const shot = async (page: Page, name: string) => {
  await expect(page.locator('.toast')).toHaveCount(0, { timeout: 10_000 })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${DIR}/${name}.png` })
}

/** Rezept über den „Planen“-Knopf in die nächste Woche eintragen (Tag = Index der freien Tage) */
async function plan(page: Page, recipe: string, day: number) {
  await page.getByRole('link', { name: /Rezepte/ }).click()
  await openRecipe(page, recipe)
  await page.getByRole('button', { name: 'Planen' }).click()
  const sheet = page.getByRole('dialog', { name: 'In den Wochenplan' })
  await sheet.getByRole('button', { name: 'Nächste Woche' }).click()
  await sheet.locator('.day-pick').nth(day).click()
  await expect(sheet).toHaveCount(0)
}

test('README-Screenshots @readme', async ({ blank: page }) => {
  test.setTimeout(180_000)
  await page.emulateMedia({ colorScheme: 'light' })

  await page.getByRole('button', { name: 'Beispielrezepte laden' }).click()
  await expect(cards(page)).toHaveCount(4)
  await shot(page, 'galerie')

  await openRecipe(page, 'Käsespätzle')
  await shot(page, 'rezept')

  await page.getByRole('button', { name: 'Kochen', exact: true }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await page.getByRole('button', { name: 'Weiter' }).click()
  await shot(page, 'kochmodus')
  await page.getByRole('button', { name: 'Kochmodus beenden' }).click()

  await plan(page, 'Käsespätzle', 0)
  await plan(page, 'Rotes Linsen-Dal', 1)
  await plan(page, 'Shakshuka', 2)
  await plan(page, 'Zwetschgenkuchen', 3)
  await page.getByRole('link', { name: /Woche/ }).click()
  await page.getByRole('button', { name: 'Nächste Woche' }).click()
  await expect(page.locator('.plan-entry')).toHaveCount(4)
  await shot(page, 'wochenplan')

  await page.getByRole('button', { name: /Zutaten der Woche einkaufen/ }).click()
  await page.getByRole('link', { name: /Einkauf/ }).click()
  await page.locator('.shop-row').first().waitFor()
  await shot(page, 'einkauf')

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.getByRole('link', { name: /Rezepte/ }).click()
  await openRecipe(page, 'Rotes Linsen-Dal')
  await shot(page, 'rezept-dunkel')
})

test('README-Screenshot Teilen @readme', async ({ blank: page, github }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ colorScheme: 'light' })
  github.write(fixtureRepoFiles())
  await page.getByRole('button', { name: 'Sammlung verbinden' }).click()
  await page.getByPlaceholder(/einladen/).fill(inviteCode(github))
  await page.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await cards(page).first().waitFor()
  await page.getByRole('link', { name: /Mehr/ }).click()
  await page.getByRole('button', { name: 'Optionen für Familie' }).click()
  await page.getByRole('button', { name: 'Jemanden einladen' }).click()
  await shot(page, 'teilen')
})
