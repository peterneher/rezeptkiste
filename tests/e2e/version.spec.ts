import { expect, test } from './fixtures.ts'

test.describe('App-Version unter Mehr', () => {
  test('zeigt den laufenden Stand als neueste Version', async ({ blank }) => {
    await blank.getByRole('link', { name: /Mehr/ }).click()
    const box = blank.getByLabel('App-Version')
    await expect(box).toContainText(/Rezeptkiste \d+\.\d+\.\d+/)
    await expect(box).toContainText(/Stand \d\d\.\d\d\.\d{4}/)
    await expect(box.getByRole('status')).toContainText('Neueste Version')
  })

  test('meldet eine neue Version auf dem Server', async ({ blank }) => {
    await blank.route('**/version.json*', (route) =>
      route.fulfill({ json: { version: '0.2.0', commit: 'f00ba12', date: '2030-01-02T10:00:00Z', built: '2030-01-02T10:05:00Z' } }),
    )
    await blank.getByRole('link', { name: /Mehr/ }).click()
    const box = blank.getByLabel('App-Version')
    await expect(box.getByRole('status')).toContainText('Neue Version verfügbar (Stand 02.01.2030')
    await expect(box.getByRole('button', { name: 'Jetzt aktualisieren' })).toBeVisible()
  })

  test('sagt Bescheid, wenn offline nicht geprüft werden kann', async ({ blank }) => {
    await blank.context().setOffline(true)
    await blank.getByRole('link', { name: /Mehr/ }).click()
    const box = blank.getByLabel('App-Version')
    await expect(box.getByRole('status')).toContainText('Offline')
    await blank.context().setOffline(false)
    await box.getByRole('button', { name: 'Nach Updates suchen' }).click()
    await expect(box.getByRole('status')).toContainText('Neueste Version')
  })
})
