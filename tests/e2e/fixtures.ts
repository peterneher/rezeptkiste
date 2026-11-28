import { test as base, expect, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

export const EXPORT_FILE = fileURLToPath(new URL('../fixtures/legacy-export.json', import.meta.url))

/** Importiert den Test-Export über die Oberfläche und landet in der Galerie */
export async function importFixture(page: Page) {
  await page.goto('#/mehr')
  await page.locator('input[type=file][accept*=json]').setInputFiles(EXPORT_FILE)
  await expect(page.getByText('4 Rezepte gefunden')).toBeVisible()
  await page.getByRole('button', { name: 'Importieren', exact: true }).click()
  await expect(page.locator('.gallery .card, .recipe-list li')).toHaveCount(4)
}

/** Seite mit Fehlerprüfung: jeder JS-Fehler lässt den Test scheitern */
export const test = base.extend<{ app: Page }>({
  app: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('favicon')) errors.push(m.text())
    })
    await importFixture(page)
    await use(page)
    expect(errors, 'JavaScript-Fehler auf der Seite').toEqual([])
  },
})

export { expect }

export const cards = (page: Page) => page.locator('.gallery .card')
export const openRecipe = async (page: Page, name: string) => {
  await page.getByRole('link', { name: new RegExp(name) }).first().click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}
