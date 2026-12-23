import { test as base, expect, type Page } from '@playwright/test'
import fixture from '../fixtures/legacy-export.json' with { type: 'json' }
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { recipeToMarkdown } from '../../src/lib/format.ts'
import { encodeInvite } from '../../src/lib/sync/invite.ts'
import { MockGitHub } from './github-mock.ts'

export const fixtureRecipes = () => fixture.recipes.map(convertLegacy)

/** Testrezepte im Repo-Format (für den simulierten GitHub-Server) */
export const fixtureRepoFiles = () =>
  Object.fromEntries([
    ['collection.yaml', 'format: 1\nname: Familie\nicon: 🏠\ncategories:\n  - Backen & Süßspeisen\n  - Kochen & Braten\n  - Saucen & Dips\n'],
    ...fixtureRecipes().map((r) => [`recipes/${r.slug}/recipe.md`, recipeToMarkdown(r)]),
  ])

export const inviteCode = (gh: MockGitHub, mode: 'write' | 'read' = 'write') =>
  encodeInvite({ repo: gh.repo, token: mode === 'write' ? gh.token : gh.readToken, mode, name: 'Familie', icon: '🏠' })

/** Speicher der App direkt befüllen: Sammlung „Privat“, normalerweise mit den 4 Testrezepten */
export async function seedFixture(page: Page, recipes = fixtureRecipes()) {
  const state = {
    version: 1,
    view: 'm',
    collections: [{ id: 'privat', name: 'Privat', icon: '🔒', categories: ['Kochen & Braten', 'Backen & Süßspeisen', 'Saucen & Dips', 'Snacks'] }],
    defaultCollection: 'privat',
    active: 'privat',
    data: { privat: { recipes, plan: {}, shopping: [] } },
  }
  await page.goto('#/')
  await page.evaluate(async (st) => {
    // gleiche Datenbank wie idb-keyval
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open('keyval-store')
      r.onupgradeneeded = () => r.result.createObjectStore('keyval')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    await new Promise<void>((res, rej) => {
      const tx = db.transaction('keyval', 'readwrite')
      tx.objectStore('keyval').put(st, 'rezeptkiste-state')
      tx.oncomplete = () => res()
      tx.onerror = () => rej(tx.error)
    })
    db.close()
  }, state)
  await page.reload()
  await expect(page.locator('.gallery .card')).toHaveCount(recipes.length)
}

/**
 * - github: simulierter GitHub-Server (pro Test frisch)
 * - blank:  leere App
 * - app:    App mit den 4 Testrezepten in „Privat“
 * Jeder JavaScript-Fehler auf der Seite lässt den Test scheitern.
 */
export const test = base.extend<{ github: MockGitHub; blank: Page; app: Page }>({
  github: async ({ page }, use) => {
    const gh = new MockGitHub()
    await gh.install(page)
    await use(gh)
  },
  blank: async ({ page, github }, use) => {
    void github
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      // erwartete Antworten der (simulierten) GitHub-API bzw. des Bring-Workers, z.B. 401 bei falschem Schlüssel
      if (m.location().url.includes('api.github.com') || m.location().url.includes('.workers.dev') || /status of (401|403|404|409|422)/.test(m.text())) return
      errors.push(m.text())
    })
    await page.goto('#/')
    await use(page)
    expect(errors, 'JavaScript-Fehler auf der Seite').toEqual([])
  },
  app: async ({ blank }, use) => {
    await seedFixture(blank)
    await use(blank)
  },
})

export { expect }

export const cards = (page: Page) => page.locator('.gallery .card')
export const openRecipe = async (page: Page, name: string) => {
  await page.getByRole('link', { name: new RegExp(name) }).first().click()
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
}

/** Sammlung nur auf diesem Gerät anlegen (über Mehr → Sammlung hinzufügen) */
export async function newLocalCollection(page: Page, name: string) {
  await page.getByRole('link', { name: /Mehr/ }).click()
  await page.getByRole('button', { name: 'Sammlung hinzufügen' }).click()
  await page.getByPlaceholder(/Name, z.B./).fill(name)
  await page.getByRole('button', { name: 'Anlegen' }).click()
}

/** Optionen einer Sammlung unter „Mehr“ öffnen */
export async function collectionOptions(page: Page, name: string) {
  await page.getByRole('link', { name: /Mehr/ }).click()
  await page.getByRole('button', { name: `Optionen für ${name}` }).click()
}
