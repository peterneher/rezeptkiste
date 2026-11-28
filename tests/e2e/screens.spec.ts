// Screenshots aller wichtigen Ansichten zur Sichtprüfung: npm run screens
// Ablage: screenshots/<gerät>/<nr>-<name>.png (nicht im Repo)
import { cards, openRecipe, test } from './fixtures.ts'

test('Screenshots @screens', async ({ app }, info) => {
  test.setTimeout(180_000)
  const dir = `screenshots/${info.project.name}`
  let n = 0
  const shot = async (name: string) => {
    await app.waitForTimeout(300)
    await app.screenshot({ path: `${dir}/${String(++n).padStart(2, '0')}-${name}.png` })
  }
  for (const scheme of ['light', 'dark'] as const) {
    await app.emulateMedia({ colorScheme: scheme })
    await app.goto('#/')
    for (const [label, name] of [['Mittlere Kacheln', 'kacheln-m'], ['Kleine Kacheln', 'kacheln-s'], ['Große Kacheln', 'kacheln-l'], ['Liste', 'liste']]) {
      await app.getByRole('radio', { name: label }).click()
      await shot(`${scheme}-${name}`)
    }
    await app.getByRole('radio', { name: 'Mittlere Kacheln' }).click()
    await app.locator('.chip-row').getByRole('button', { name: /^Filter/ }).click()
    await shot(`${scheme}-filter`)
    await app.keyboard.press('Escape')
    await cards(app).first().waitFor()
    await openRecipe(app, 'Testbrötchen')
    await shot(`${scheme}-rezept`)
    await app.locator('.block').first().scrollIntoViewIfNeeded()
    await shot(`${scheme}-zutaten`)
    await app.getByRole('button', { name: 'Kochen' }).click()
    await shot(`${scheme}-kochmodus`)
    await app.getByRole('button', { name: 'Kochmodus beenden' }).click()
    await app.getByRole('button', { name: 'Einkaufen' }).click()
    await app.getByRole('button', { name: 'Planen' }).click()
    await shot(`${scheme}-planen`)
    await app.locator('.day-pick:not([disabled])').first().click()
    await app.goto('#/einkauf')
    await shot(`${scheme}-einkauf`)
    await app.goto('#/plan')
    await shot(`${scheme}-woche`)
    await app.goto('#/mehr')
    await shot(`${scheme}-mehr`)
  }
})

test('Screenshots Abgleich @screens', async ({ blank, github }, info) => {
  test.setTimeout(120_000)
  const { fixtureRepoFiles, inviteCode } = await import('./fixtures.ts')
  github.write(fixtureRepoFiles())
  const dir = `screenshots/${info.project.name}`
  const shot = async (name: string) => {
    await blank.waitForTimeout(300)
    await blank.screenshot({ path: `${dir}/sync-${name}.png` })
  }
  await shot('1-leer')
  await blank.getByRole('button', { name: 'Sammlung verbinden' }).click()
  await blank.getByPlaceholder(/einladen/).fill(inviteCode(github))
  await shot('2-verbinden')
  await blank.getByRole('button', { name: 'Verbinden', exact: true }).click()
  await cards(blank).first().waitFor()
  await shot('3-verbunden')
  await blank.getByRole('link', { name: /Mehr/ }).click()
  await shot('4-mehr')
  await blank.getByRole('button', { name: 'Optionen für Familie' }).click()
  await shot('5-optionen')
  await blank.getByRole('button', { name: 'Jemanden einladen' }).click()
  await shot('6-einladen')
})
