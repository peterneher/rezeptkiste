import type { Page } from '@playwright/test'
import { cards, expect, fixtureRecipes, newLocalCollection, openRecipe, seedFixture, test } from './fixtures.ts'

/**
 * Wartet, bis die Zeilen im Wochenplan nach einem Ziehen an ihren Platz geglitten sind (FLIP-Animation).
 * Wer vorher die Lage eines Griffs misst oder die Maus drückt, greift daneben.
 */
const planSettled = (page: Page) => page.waitForFunction(() =>
  !document.getAnimations().some((a) => (a.effect as KeyframeEffect | null)?.target?.closest('.days')),
undefined, { timeout: 5000 })

test.describe('Galerie', () => {
  test('neue Installation: leere Sammlung „Privat“ mit Verbinden und Beispielen', async ({ blank }) => {
    await expect(blank.locator('.collection-switch')).toHaveText(/Privat/)
    await expect(blank.getByText('Noch keine Rezepte')).toBeVisible()
    await expect(blank.getByRole('button', { name: 'Sammlung verbinden' })).toBeVisible()
    await blank.getByRole('button', { name: 'Beispielrezepte laden' }).click()
    await expect(cards(blank)).toHaveCount(4)
  })

  test('zeigt die Rezepte der Standard-Sammlung „Privat“', async ({ app }) => {
    await expect(app.locator('.collection-switch')).toHaveText(/Privat/)
    await expect(cards(app)).toHaveCount(4)
    await expect(app.locator('.result-count')).toHaveText('4 Rezepte')
  })

  test('zeigt an, dass eine lokale Sammlung keine Sicherung hat', async ({ app }) => {
    await expect(app.getByRole('button', { name: /keine Sicherung/ })).toBeVisible()
    await app.getByRole('button', { name: /keine Sicherung/ }).click()
    await expect(app.locator('.collection-row', { hasText: 'Privat' })).toContainText('nur auf diesem Gerät, keine Sicherung')
  })

  test('neue Rezepte überleben sofortiges Neuladen', async ({ blank }) => {
    await blank.getByRole('button', { name: 'Beispielrezepte laden' }).click()
    await expect(cards(blank)).toHaveCount(4)
    await blank.reload()
    await expect(cards(blank)).toHaveCount(4)
  })

  test('wechselt zwischen Liste und drei Kachelgrößen und merkt sich die Wahl', async ({ app }) => {
    await app.getByRole('radio', { name: 'Liste' }).click()
    await expect(app.locator('.recipe-list li')).toHaveCount(4)

    const widths: number[] = []
    for (const [label, size] of [['Kleine Kacheln', 's'], ['Mittlere Kacheln', 'm'], ['Große Kacheln', 'l']] as const) {
      await app.getByRole('radio', { name: label }).click()
      await expect(app.locator(`.gallery.size-${size} .card`)).toHaveCount(4)
      await expect(app.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true')
      widths.push((await app.locator(`.gallery.size-${size} .card`).first().boundingBox())!.width)
    }
    // Die Größen müssen wirklich unterschiedlich breite Kacheln ergeben (nicht nur die Klasse wechseln)
    expect(widths[0]).toBeLessThan(widths[1])
    expect(widths[1]).toBeLessThan(widths[2])

    await app.waitForTimeout(400) // Speichern ist entprellt
    await app.reload()
    await expect(app.locator('.gallery.size-l .card')).toHaveCount(4)
  })

  test('Listenansicht passt in die Bildschirmbreite', async ({ app }) => {
    await app.getByRole('radio', { name: 'Liste' }).click()
    const overflow = await app.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(0)
  })
})

test.describe('Suche, Filter, Sortierung', () => {
  test('Textsuche, auch ohne Umlaute', async ({ app }) => {
    const search = app.getByPlaceholder('Rezept, Zutat oder Tag suchen')
    await search.fill('pesto')
    await expect(cards(app)).toHaveCount(1)
    await search.fill('brotchen')
    await expect(cards(app)).toHaveText([/Testbrötchen/])
    await search.fill('gibtsnicht')
    await expect(app.getByText('Nichts gefunden')).toBeVisible()
    await app.getByRole('button', { name: 'Filter zurücksetzen' }).click()
    await expect(cards(app)).toHaveCount(4)
    await expect(app.locator('.result-count')).toHaveText('4 Rezepte')
  })

  test('Schnellfilter-Badges per Antippen', async ({ app }) => {
    await app.locator('.chip-row').getByRole('button', { name: /bis 30 min/ }).click()
    await expect(cards(app)).toHaveCount(2)
    await expect(app.getByText('2 von 4 Rezepten')).toBeVisible()
    await app.locator('.chip-row').getByRole('button', { name: 'Schnell', exact: true }).click()
    await expect(cards(app)).toHaveCount(2)
    // aktiven Filter wieder entfernen
    await app.locator('.chip-row .chip.is-active', { hasText: 'bis 30 min' }).click()
    await expect(cards(app)).toHaveCount(2)
  })

  test('Filter-Panel: Ernährung und Allergene', async ({ app }) => {
    await app.locator('.chip-row').getByRole('button', { name: /^Filter/ }).click()
    const sheet = app.getByRole('dialog', { name: 'Filter' })
    await sheet.getByRole('button', { name: /Vegan/ }).click()
    await expect(sheet.getByRole('button', { name: '2 Rezepte anzeigen' })).toBeVisible()
    await sheet.getByRole('button', { name: /Nüsse/ }).click()
    await sheet.getByRole('button', { name: '1 Rezept anzeigen' }).click()
    await expect(cards(app)).toHaveText([/Linsencurry/])
    await expect(app.locator('.chip-row .chip', { hasText: 'ohne Nüsse' })).toBeVisible()
  })

  test('Badge im Rezept filtert die Galerie', async ({ app }) => {
    await openRecipe(app, 'Linsencurry')
    await app.locator('.badges').getByRole('button', { name: 'Schnell', exact: true }).click()
    await expect(cards(app)).toHaveCount(2)
  })

  test('Sortierung', async ({ app }) => {
    await app.locator('.chip-select select').selectOption('time')
    await expect(cards(app).first()).toContainText('Schnelles Pesto')
    await app.locator('.chip-select select').selectOption('name')
    await expect(cards(app).first()).toContainText('Linsencurry')
  })

  test('Favoriten stehen immer vorn, auch nach Neustart', async ({ app }) => {
    const star = (name: string) => app.getByRole('button', { name: `Favorit: ${name}` })
    await expect(cards(app).first()).toContainText('Linsencurry')
    await star('Testbrötchen').click()
    await expect(star('Testbrötchen')).toHaveAttribute('aria-pressed', 'true')
    // der Tipp auf den Stern öffnet das Rezept nicht
    await expect(cards(app).first()).toContainText('Testbrötchen')
    for (const sort of ['newest', 'time', 'difficulty', 'cooked', 'random']) {
      await app.locator('.chip-select select').selectOption(sort)
      await expect(cards(app).first()).toContainText('Testbrötchen')
    }

    await app.locator('.chip-select select').selectOption('group')
    await expect(app.locator('.group-heading')).toHaveText(['Favoriten 1', 'Currys 1', 'Fleisch 1', 'Saucen, Dips & Aufstriche 1'])

    await app.reload()
    await expect(app.locator('.group-heading').first()).toHaveText('Favoriten 1')
    await app.getByRole('radio', { name: 'Liste' }).click()
    await expect(app.locator('.row-card').first()).toContainText('Testbrötchen')
    await star('Testbrötchen').click()
    await expect(app.locator('.group-heading').first()).toHaveText('Brot & Brötchen 1')
  })

  test('Favorit markieren: lange Galerie springt nicht an den Anfang', async ({ blank }) => {
    const [r] = fixtureRecipes()
    await seedFixture(blank, Array.from({ length: 60 }, (_, i) => {
      const n = String(i + 1).padStart(2, '0')
      return { ...r, id: `r-${n}`, slug: `rezept-${n}`, name: `Rezept ${n}` }
    }))
    for (const view of ['Mittlere Kacheln', 'Liste']) {
      await blank.getByRole('radio', { name: view }).click()
      const star = blank.getByRole('button', { name: view === 'Liste' ? 'Favorit: Rezept 31' : 'Favorit: Rezept 30' })
      await star.evaluate((el) => el.scrollIntoView({ block: 'center' }))
      const y = await blank.evaluate(() => window.scrollY)
      expect(y).toBeGreaterThan(500)
      await star.click()
      await expect(star).toHaveAttribute('aria-pressed', 'true')
      // die Verankerung des Browsers greift erst beim nächsten Zeichnen
      await blank.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))))
      expect(await blank.evaluate(() => window.scrollY)).toBe(y)
    }
  })

  test('Favorit per Tastatur: Fokus bleibt auf dem Stern, auch beim Wechsel der Gruppe', async ({ app }) => {
    await app.locator('.chip-select select').selectOption('group')
    const star = app.getByRole('button', { name: 'Favorit: Sonntagsbraten' })
    await star.focus()
    for (const pressed of ['true', 'false']) {
      await app.keyboard.press('Space')
      await expect(star).toHaveAttribute('aria-pressed', pressed)
      await expect(star).toBeFocused()
    }
  })

  test('Nach Gruppen: Überschriften je Gruppe, Sortierung bleibt nach Neustart, Filter nicht', async ({ app }) => {
    await app.locator('.chip-select select').selectOption('group')
    await expect(app.locator('.group-heading')).toHaveText(['Brot & Brötchen 1', 'Currys 1', 'Fleisch 1', 'Saucen, Dips & Aufstriche 1'])
    await expect(app.locator('.recipe-group', { hasText: 'Currys' }).locator('.card')).toHaveText([/Linsencurry/])
    await app.locator('.chip-row .chip', { hasText: 'bis 30' }).click()
    await expect(cards(app)).toHaveCount(2)

    await app.reload()
    await expect(app.locator('.chip-select select')).toHaveValue('group')
    await expect(app.locator('.group-heading')).toHaveCount(4)
    await expect(cards(app)).toHaveCount(4)

    // auch in der Listenansicht
    await app.getByRole('radio', { name: 'Liste' }).click()
    await expect(app.locator('.group-heading')).toHaveCount(4)
    await expect(app.locator('.recipe-group', { hasText: 'Fleisch' }).locator('.row-card')).toHaveText([/Sonntagsbraten/])
  })
})

test.describe('Rezept', () => {
  test('zeigt Abschnitte und rechnet Portionen um', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await expect(app.locator('.section-title', { hasText: 'Vorteig' }).first()).toBeVisible()
    await expect(app.locator('.servings')).toContainText('12')
    await expect(app.locator('.servings')).toContainText('Stück')
    await app.getByRole('button', { name: 'mehr' }).click()
    await expect(app.getByText('Umgerechnet von 12 auf 13 Stück')).toBeVisible()
    const rows = app.locator('.ingredients li')
    await expect(rows.filter({ hasText: 'Mehl' }).last()).toContainText('540 g')
    await expect(rows.filter({ hasText: 'Ei' }).first()).toContainText('1')
    await expect(rows.filter({ hasText: 'Ei' }).first()).not.toContainText('1,1')
    await app.getByRole('button', { name: 'Original' }).click()
    await expect(rows.filter({ hasText: 'Mehl' }).last()).toContainText('500 g')
  })

  test('Bring!-Link nur bei Rezepten mit Quelle', async ({ app }) => {
    await openRecipe(app, 'Sonntagsbraten')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    const bring = app.getByRole('link', { name: /An Bring! senden/ })
    await expect(bring).toHaveAttribute('href', /api\.getbring\.com.*example\.org.*baseQuantity=6&requestedQuantity=6/)
    await app.keyboard.press('Escape')
    await app.goBack()
    await openRecipe(app, 'Linsencurry')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await expect(app.getByRole('link', { name: /An Bring! senden/ })).toHaveCount(0)
  })

  test('Kochmodus Schritt für Schritt', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Kochen' }).click()
    await expect(app.getByText('Schritt 1 von 4')).toBeVisible()
    await expect(app.locator('.cook-section')).toHaveText('Vorteig')
    await app.getByRole('button', { name: /Weiter/ }).click()
    await expect(app.getByText('Schritt 2 von 4')).toBeVisible()
    await app.getByRole('button', { name: /Zutaten/ }).click()
    await expect(app.getByRole('dialog')).toContainText('Mehl')
    await app.keyboard.press('Escape')
    for (let i = 0; i < 3; i++) await app.getByRole('button', { name: /Weiter/ }).click()
    await expect(app.getByText('Guten Appetit!')).toBeVisible()
    await app.getByRole('button', { name: 'Fertig' }).click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()
  })

  test('Abschnitte einzeln abspielen, jeder merkt sich seinen Schritt', async ({ app }) => {
    // nur ein Abschnitt: kein eigener Knopf
    await openRecipe(app, 'Schnelles Pesto')
    await expect(app.getByRole('button', { name: /^Nur „/ })).toHaveCount(0)
    await app.goBack()

    await openRecipe(app, 'Testbrötchen')
    const play = (title: string) => app.getByRole('button', { name: `Nur „${title}“ abspielen` })
    const weiter = app.getByRole('button', { name: /Weiter/ })
    const no = app.locator('.cook-step-no')
    const exit = app.getByRole('button', { name: 'Kochmodus beenden' })
    const scrollY = () => app.evaluate(() => window.scrollY)

    await play('Hauptteig').scrollIntoViewIfNeeded()
    const y = await scrollY()
    expect(y).toBeGreaterThan(0)
    await play('Hauptteig').click()
    await expect(no).toHaveText('Schritt 2 · 1 von 2')
    await weiter.click()
    await expect(no).toHaveText('Schritt 3 · 2 von 2')
    await exit.click()
    // zurück an der Stelle im Rezept, an der der Abschnitt gestartet wurde
    await expect(play('Vorteig')).toBeVisible()
    await expect.poll(async () => Math.abs((await scrollY()) - y)).toBeLessThan(150)

    // anderer Abschnitt beginnt vorn, der erste bleibt bei seinem Schritt
    await play('Vorteig').click()
    await expect(no).toHaveText('Schritt 1 · 1 von 1')
    await exit.click()
    await play('Hauptteig').click()
    await expect(no).toHaveText('Schritt 3 · 2 von 2')

    // nach „Fertig“ beginnt der Abschnitt wieder vorn
    await weiter.click()
    await expect(app.getByText('Abschnitt „Hauptteig“ ist fertig.')).toBeVisible()
    await app.getByRole('button', { name: 'Fertig' }).click()
    await play('Hauptteig').click()
    await expect(no).toHaveText('Schritt 2 · 1 von 2')
    await exit.click()

    // Timer heißt nach der Nummer im Rezept; der Hinweis führt zurück in den Abschnitt
    await play('Backen').click()
    await app.getByRole('button', { name: 'Timer starten: 20 Minuten' }).click()
    await expect(app.getByRole('list', { name: 'Timer' }).getByRole('listitem')).toHaveText([/Schritt 4$/])
    await exit.click()
    await app.getByRole('button', { name: /1 Timer läuft/ }).click()
    await expect(no).toHaveText('Schritt 4 · 1 von 1')
    await exit.click()

    // „Zum Schritt“ aus einem anderen Abschnitt wechselt ins ganze Rezept
    await play('Vorteig').click()
    await app.getByRole('button', { name: 'Timer', exact: true }).click()
    await app.getByRole('dialog', { name: 'Timer' }).getByRole('button', { name: 'Zum Schritt' }).click()
    await expect(no).toHaveText('Schritt 4 von 4')
    await exit.click()
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()

    // neu geöffnet beginnt das Rezept oben
    await app.goBack()
    await openRecipe(app, 'Testbrötchen')
    await expect.poll(scrollY).toBe(0)
  })

  test('Timer im Kochmodus: aus Zeitangaben starten, anhalten, Alarm ausschalten', async ({ app }) => {
    // simulierte Uhr, damit niemand 20 Minuten wartet; Neuladen, damit die App sie von Anfang an nutzt.
    // Zwischen den Sprüngen läuft sie in Echtzeit weiter – Sekunden daher mit etwas Spielraum prüfen.
    await app.clock.install()
    await app.reload()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Kochen' }).click()
    const weiter = app.getByRole('button', { name: /Weiter/ })
    const bar = app.getByRole('list', { name: 'Timer' })

    // „über Nacht“ ist keine feste Zeit
    await expect(app.locator('.cook-text')).toContainText('über Nacht')
    await expect(app.locator('.cook-time')).toHaveCount(0)
    await weiter.click()
    await weiter.click()
    await expect(app.getByText('Schritt 3 von 4')).toBeVisible()
    await app.getByRole('button', { name: 'Timer starten: 2 Stunden' }).click()
    await expect(bar.getByRole('listitem')).toHaveText([/^(2:00:00|1:59:5\d)Schritt 3$/])
    await expect(app.getByRole('button', { name: /^Timer läuft, noch (2:00:00|1:59:5\d)$/ })).toBeVisible()

    await weiter.click()
    await app.getByRole('button', { name: 'Timer starten: 20 Minuten' }).click()
    await expect(bar.getByRole('listitem')).toHaveCount(2)

    // nach 20 Minuten: Alarm, mit einem Tipp aus
    await app.clock.fastForward('20:01')
    await expect(bar.getByRole('listitem').first()).toHaveAccessibleName('Schritt 4: Zeit ist um! Alarm aus')
    await bar.getByRole('listitem', { name: /Schritt 4/ }).click()
    await expect(bar.getByRole('listitem')).toHaveText([/^1:39:[45]\dSchritt 3$/])

    // im Panel anhalten: die Zeit bleibt stehen
    await app.getByRole('button', { name: 'Timer', exact: true }).click()
    const sheet = app.getByRole('dialog', { name: 'Timer' })
    await sheet.getByRole('button', { name: 'Anhalten' }).click()
    await expect(sheet.locator('.timer-row')).toContainText('Schritt 3 · angehalten')
    const time = sheet.locator('.timer-row-time')
    const stopped = await time.textContent()
    await app.clock.fastForward('10:00')
    await expect(time).toHaveText(stopped!)
    await sheet.getByRole('button', { name: 'Fortsetzen' }).click()
    await sheet.getByRole('button', { name: 'Eine Minute dazu' }).click()
    await expect(time).toHaveText(/^1:40:[45]\d$/)
    await sheet.getByRole('button', { name: 'Zum Schritt' }).click()
    await expect(app.getByText('Schritt 3 von 4')).toBeVisible()

    // Kochmodus verlassen: Hinweis im Rezept führt zurück zum gleichen Schritt
    await app.getByRole('button', { name: 'Kochmodus beenden' }).click()
    await app.getByRole('button', { name: /1 Timer läuft/ }).click()
    await expect(app.getByText('Schritt 3 von 4')).toBeVisible()
    await app.getByRole('button', { name: 'Kochmodus beenden' }).click()

    // läuft er außerhalb des Kochmodus ab, erscheint ein Banner zum Ausschalten
    await app.goBack()
    await app.clock.fastForward('01:41:00')
    const alert = app.getByRole('alert')
    await expect(alert).toContainText('Zeit ist um! Testbrötchen · Schritt 3')
    await alert.getByRole('button', { name: 'Alarm aus' }).click()
    await expect(alert).toHaveCount(0)

    // nach „Fertig“ beginnt der Kochmodus wieder vorn
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Kochen' }).click()
    await expect(app.getByText('Schritt 3 von 4')).toBeVisible()
    await weiter.click()
    await weiter.click()
    await app.getByRole('button', { name: 'Fertig' }).click()
    await app.getByRole('button', { name: 'Kochen' }).click()
    await expect(app.getByText('Schritt 1 von 4')).toBeVisible()
  })

  test('zwei Timer aus einem Schritt heißen verschieden', async ({ app }) => {
    await openRecipe(app, 'Sonntagsbraten')
    await app.getByRole('button', { name: 'Kochen', exact: true }).click()
    await app.getByRole('button', { name: /Weiter/ }).click()
    await app.getByRole('button', { name: 'Timer starten: 3 Stunden' }).click()
    await app.getByRole('button', { name: 'Timer starten: 15 Minuten' }).click()
    // in der Reihenfolge im Text: a, b; die Leiste sortiert nach Restzeit
    const bar = app.getByRole('list', { name: 'Timer' })
    await expect(bar.getByRole('listitem')).toHaveText([/^(15:00|14:5\d)Schritt 2b$/, /^(3:00:00|2:59:5\d)Schritt 2a$/])
    // die Buchstaben gehören zum Timer und überstehen ein Neuladen
    await app.reload()
    await expect(bar.getByRole('listitem')).toHaveText([/Schritt 2b$/, /Schritt 2a$/])
  })

  test('eigener Timer im Kochmodus übersteht ein Neuladen', async ({ app }) => {
    await openRecipe(app, 'Schnelles Pesto')
    await app.getByRole('button', { name: 'Kochen' }).click()
    await app.getByRole('button', { name: 'Timer', exact: true }).click()
    const sheet = app.getByRole('dialog', { name: 'Timer' })
    await expect(sheet).toContainText('Noch keine Timer')
    await sheet.getByRole('button', { name: '30 Min.' }).click()
    await expect(sheet.locator('.stepper-value')).toHaveText('30')
    await sheet.getByRole('button', { name: '10 Min.' }).click()
    await sheet.getByRole('button', { name: 'weniger' }).click()
    await sheet.getByRole('button', { name: 'Starten' }).click()
    await expect(sheet.locator('.timer-row')).toContainText('Eigener Timer')
    await expect(sheet.locator('.timer-row-time')).toHaveText(/^(9:00|8:5\d)$/)
    await app.reload()
    await expect(app.getByRole('list', { name: 'Timer' }).getByRole('listitem')).toHaveText(/Eigener Timer/)
    await app.getByRole('button', { name: 'Timer', exact: true }).click()
    await app.getByRole('dialog', { name: 'Timer' }).getByRole('button', { name: 'Timer löschen' }).click()
    await expect(app.getByRole('list', { name: 'Timer' })).toHaveCount(0)
  })

  test('Rezept löschen mit Bestätigung', async ({ app }) => {
    await openRecipe(app, 'Schnelles Pesto')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('button', { name: 'Rezept löschen' }).click()
    // geschlossen und wieder geöffnet: Die Rückfrage steht nicht mehr bereit
    await app.keyboard.press('Escape')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await expect(app.getByRole('button', { name: /Wirklich löschen/ })).toHaveCount(0)
    await app.getByRole('button', { name: 'Rezept löschen' }).click()
    await app.getByRole('button', { name: /Wirklich löschen/ }).click()
    await expect(cards(app)).toHaveCount(3)
  })
})

test.describe('Einkaufsliste', () => {
  test('Zutaten aus Rezepten zusammenfassen, abhaken, leeren', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Einkaufen' }).click()
    // Salz ist „immer im Haus“ und wird übersprungen
    await expect(app.getByText('5 Zutaten auf der Einkaufsliste – ohne Salz (immer im Haus)')).toBeVisible()
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await expect(app.locator('.shop-row', { hasText: 'Salz' })).toHaveCount(0)

    // Mehl aus Vorteig (100 g) und Hauptteig (500 g) zusammengefasst
    const mehl = app.locator('.shop-row', { hasText: 'Mehl' })
    await expect(mehl).toHaveCount(1)
    await expect(mehl).toContainText('600 g')
    await expect(app.locator('.tab-badge')).toHaveText('4')

    await mehl.getByRole('button', { name: 'Abhaken' }).click()
    await expect(app.getByText('Erledigt (1)')).toBeVisible()
    await app.getByRole('button', { name: 'Leeren' }).click()
    await expect(app.getByText(/Erledigt/)).toHaveCount(0)

    await app.getByPlaceholder(/Hinzufügen/).fill('2 l Milch')
    await app.getByRole('button', { name: 'Hinzufügen' }).click()
    // 250 ml aus dem Rezept + 2 l von Hand = eine Zeile
    const milch = app.locator('.shop-row', { hasText: 'Milch' })
    await expect(milch).toHaveCount(1)
    await expect(milch).toContainText('2,25 l')
  })

  test('einzelne Zutat hinzufügen und wieder entfernen', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Milch auf die Einkaufsliste' }).click()
    await expect(app.getByText('Milch auf der Einkaufsliste')).toBeVisible()
    await expect(app.locator('.tab-badge')).toHaveText('1')

    const off = app.getByRole('button', { name: 'Milch von der Einkaufsliste nehmen' })
    await expect(off).toHaveAttribute('aria-pressed', 'true')
    await off.click()
    await expect(app.locator('.tab-badge')).toHaveCount(0)

    // Erneut hinzufügen und auf der Liste prüfen
    await app.getByRole('button', { name: 'Milch auf die Einkaufsliste' }).click()
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await expect(app.locator('.shop-row')).toHaveCount(1)
    await expect(app.locator('.shop-row', { hasText: 'Milch' })).toContainText('250 ml')
  })
})

test.describe('Immer im Haus', () => {
  test('Liste bearbeiten: Entferntes wird wieder eingekauft, Ergänztes übersprungen', async ({ app }) => {
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await app.getByRole('button', { name: /Immer im Haus/ }).click()
    const sheet = app.getByRole('dialog', { name: 'Immer im Haus' })
    await expect(sheet.getByRole('button', { name: 'Wasser entfernen', exact: true })).toBeVisible()

    await sheet.getByRole('button', { name: 'Salz entfernen', exact: true }).click()
    await expect(sheet.getByRole('button', { name: 'Salz entfernen', exact: true })).toHaveCount(0)
    // Fokus springt zum nächsten Eintrag
    await expect(sheet.getByRole('button', { name: 'Pfeffer entfernen', exact: true })).toBeFocused()
    await sheet.getByPlaceholder(/Olivenöl/).fill('Hefe, Ei')
    await sheet.getByRole('button', { name: 'Hinzufügen' }).click()
    await expect(sheet.getByRole('button', { name: 'Hefe entfernen', exact: true })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Ei entfernen', exact: true })).toBeVisible()
    await app.keyboard.press('Escape')

    // bleibt nach dem Neuladen
    await app.reload()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Einkaufen' }).click()
    await expect(app.getByText('4 Zutaten auf der Einkaufsliste – ohne Hefe, Ei (immer im Haus)')).toBeVisible()
    await app.getByRole('link', { name: /Einkauf/ }).click()
    await expect(app.locator('.shop-row', { hasText: 'Salz' })).toHaveCount(1)
    await expect(app.locator('.shop-row', { hasText: 'Hefe' })).toHaveCount(0)

    // Standardliste wiederherstellen – mit Rückfrage; danach ist der Knopf überflüssig
    await app.getByRole('button', { name: /Immer im Haus/ }).click()
    await sheet.getByRole('button', { name: 'Standardliste' }).click()
    await expect(sheet.getByRole('button', { name: 'Hefe entfernen', exact: true })).toBeVisible()
    await sheet.getByRole('button', { name: 'Eigene Änderungen verwerfen?' }).click()
    await expect(sheet.getByRole('button', { name: 'Salz entfernen', exact: true })).toBeVisible()
    await expect(sheet.getByRole('button', { name: 'Hefe entfernen', exact: true })).toHaveCount(0)
    await expect(sheet.getByRole('button', { name: /Standardliste|verwerfen/ })).toHaveCount(0)
  })

  test('einzelne Vorratszutat lässt sich weiter gezielt einkaufen', async ({ app }) => {
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Salz auf die Einkaufsliste' }).click()
    await expect(app.getByText('Salz auf der Einkaufsliste')).toBeVisible()
  })
})

test.describe('Wochenplan', () => {
  test('Rezept einplanen und Wocheneinkauf erzeugen', async ({ app }) => {
    await openRecipe(app, 'Linsencurry')
    await app.getByRole('button', { name: 'Planen' }).click()
    const sheet = app.getByRole('dialog', { name: 'In den Wochenplan' })
    await sheet.getByRole('button', { name: 'Nächste Woche' }).click()
    await sheet.locator('.day-pick').first().click()

    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    await expect(app.locator('.plan-entry', { hasText: 'Linsencurry' })).toBeVisible()

    await app.getByRole('button', { name: /Zutaten der Woche einkaufen/ }).click()
    await expect(app.getByText('3 Zutaten auf der Einkaufsliste')).toBeVisible()
  })

  test('Notiz statt Rezept eintragen', async ({ app }) => {
    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    await app.locator('.day-empty').first().click()
    await app.getByPlaceholder(/Rezept suchen oder Notiz/).fill('Reste')
    await app.getByRole('button', { name: /„Reste“ als Notiz/ }).click()
    await expect(app.locator('.plan-entry', { hasText: 'Reste' })).toBeVisible()
  })

  test('Einträge zwischen Tagen verschieben und tauschen', async ({ app }) => {
    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    for (const note of ['Reste', 'Pizza']) {
      await app.locator('.day-empty').first().click()
      await app.getByPlaceholder(/Rezept suchen oder Notiz/).fill(note)
      await app.getByRole('button', { name: `„${note}“ als Notiz eintragen` }).click()
    }
    const day = (i: number) => app.locator('.days > .day').nth(i)
    await expect(day(0)).toContainText('Reste')
    await expect(day(1)).toContainText('Pizza')

    // verschieben: Montag → Mittwoch
    await app.getByRole('button', { name: 'Reste verschieben' }).click()
    await expect(app.locator('.move-bar')).toContainText('Reste verschieben')
    await day(2).getByRole('button', { name: /Hierher verschieben/ }).click()
    await expect(day(0)).not.toContainText('Reste')
    await expect(day(2)).toContainText('Reste')

    // tauschen: Dienstag ↔ Mittwoch
    await app.getByRole('button', { name: 'Pizza verschieben' }).click()
    await app.getByRole('button', { name: 'Mit Reste tauschen' }).click()
    await expect(day(1)).toContainText('Reste')
    await expect(day(2)).toContainText('Pizza')

    // abbrechen ändert nichts
    await app.getByRole('button', { name: 'Pizza verschieben' }).click()
    await app.locator('.move-bar').getByRole('button', { name: 'Abbrechen' }).click()
    await expect(app.locator('.move-bar')).toHaveCount(0)
    await app.getByRole('button', { name: 'Pizza verschieben' }).click()
    await app.keyboard.press('Escape')
    await expect(app.locator('.move-bar')).toHaveCount(0)
    await app.getByRole('button', { name: 'Pizza verschieben' }).click()
    await app.getByRole('button', { name: 'Abbrechen: Pizza verschieben' }).click()
    await expect(app.locator('.move-bar')).toHaveCount(0)
    await expect(day(2)).toContainText('Pizza')

    // in die nächste Woche verschieben
    await app.getByRole('button', { name: 'Pizza verschieben' }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    await day(0).getByRole('button', { name: /Hierher verschieben/ }).click()
    await expect(day(0)).toContainText('Pizza')
    await app.getByRole('button', { name: 'Vorherige Woche' }).click()
    await expect(app.locator('.days')).not.toContainText('Pizza')
  })

  test('Drag & Drop: hochziehen, die anderen rutschen nach', async ({ app }) => {
    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    for (const note of ['Nudeln', 'Suppe', 'Curry']) {
      await app.locator('.day-empty').first().click()
      await app.getByPlaceholder(/Rezept suchen oder Notiz/).fill(note)
      await app.getByRole('button', { name: `„${note}“ als Notiz eintragen` }).click()
    }
    const day = (i: number) => app.locator('.days > .day').nth(i)
    const dragTo = async (name: string, target: number) => {
      await planSettled(app)
      const h = (await app.getByRole('button', { name: `${name} verschieben` }).boundingBox())!
      const t = (await day(target).boundingBox())!
      const x = h.x + h.width / 2
      await app.mouse.move(x, h.y + h.height / 2)
      await app.mouse.down()
      await app.mouse.move(x, h.y + h.height / 2 + 12, { steps: 3 })
      await expect(app.locator('.drag-ghost')).toBeVisible()
      await app.mouse.move(x, t.y + t.height / 2, { steps: 12 })
      await expect(day(target)).toHaveClass(/is-drop-target/)
      await app.mouse.up()
      await expect(app.locator('.drag-ghost')).toHaveCount(0)
    }
    const texts = async () => Promise.all([0, 1, 2].map(async (i) => (await day(i).locator('.plan-entry').innerText()).split('\n').pop()))

    // Mittwoch auf Montag: Montag und Dienstag rutschen einen Tag runter
    await dragTo('Curry', 0)
    await expect.poll(texts).toEqual(['Curry', 'Nudeln', 'Suppe'])
    await expect(app.getByText(/Auf Montag, .* verschoben/)).toBeVisible()

    // und zurück nach unten: die anderen rutschen wieder hoch
    await dragTo('Curry', 2)
    await expect.poll(texts).toEqual(['Nudeln', 'Suppe', 'Curry'])

    // kurz antippen startet weiterhin den Tipp-Modus
    await app.getByRole('button', { name: 'Curry verschieben' }).click()
    await expect(app.locator('.move-bar')).toBeVisible()
  })

  test('Drag & Drop: Esc und Loslassen am Ausgangstag ändern nichts', async ({ app }) => {
    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    for (const note of ['Nudeln', 'Suppe']) {
      await app.locator('.day-empty').first().click()
      await app.getByPlaceholder(/Rezept suchen oder Notiz/).fill(note)
      await app.getByRole('button', { name: `„${note}“ als Notiz eintragen` }).click()
    }
    const day = (i: number) => app.locator('.days > .day').nth(i)
    const h = (await app.getByRole('button', { name: 'Suppe verschieben' }).boundingBox())!
    const t = (await day(0).boundingBox())!
    const x = h.x + h.width / 2
    const y = h.y + h.height / 2

    // Esc während des Ziehens: abgebrochen, nichts verschoben
    await app.mouse.move(x, y)
    await app.mouse.down()
    await app.mouse.move(x, t.y + t.height / 2, { steps: 12 })
    await expect(day(0)).toHaveClass(/is-drop-target/)
    await expect(day(0)).toContainText('Suppe') // Vorschau
    await app.keyboard.press('Escape')
    await expect(app.locator('.drag-ghost')).toHaveCount(0)
    await app.mouse.up()
    await expect(day(0)).toContainText('Nudeln')
    await expect(day(1)).toContainText('Suppe')

    // weg- und zurückziehen, am Ausgangstag loslassen: keine Änderung, kein Tipp-Modus
    await planSettled(app) // Suppe gleitet nach dem Abbruch erst zurück an ihren Platz
    await app.mouse.move(x, y)
    await app.mouse.down()
    await app.mouse.move(x, t.y + t.height / 2, { steps: 8 })
    await expect(day(0)).toHaveClass(/is-drop-target/)
    await app.mouse.move(x, y, { steps: 8 })
    await expect(day(1)).toHaveClass(/is-drop-target/)
    await app.mouse.up()
    await expect(app.locator('.drag-ghost')).toHaveCount(0)
    await expect(app.locator('.move-bar')).toHaveCount(0)
    await expect(day(0)).toContainText('Nudeln')
    await expect(day(1)).toContainText('Suppe')
    await expect(app.getByText(/verschoben$/)).toHaveCount(0)
  })

  test('Drag & Drop mit dem Finger (Touch)', async ({ app, browserName }) => {
    test.skip(browserName !== 'chromium', 'Touch-Gesten lassen sich nur unter Chromium (CDP) simulieren')
    await app.getByRole('link', { name: /Woche/ }).click()
    await app.getByRole('button', { name: 'Nächste Woche' }).click()
    for (const note of ['Nudeln', 'Suppe', 'Curry']) {
      await app.locator('.day-empty').first().click()
      await app.getByPlaceholder(/Rezept suchen oder Notiz/).fill(note)
      await app.getByRole('button', { name: `„${note}“ als Notiz eintragen` }).click()
    }
    const day = (i: number) => app.locator('.days > .day').nth(i)
    const cdp = await app.context().newCDPSession(app)
    const h = (await app.getByRole('button', { name: 'Curry verschieben' }).boundingBox())!
    const t = (await day(0).boundingBox())!
    const x = h.x + h.width / 2
    const y0 = h.y + h.height / 2
    const y1 = t.y + t.height / 2
    const touch = (type: string, y?: number) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: y == null ? [] : [{ x, y }] })
    const scrollBefore = await app.evaluate(() => window.scrollY)
    await touch('touchStart', y0)
    for (let i = 1; i <= 12; i++) await touch('touchMove', y0 + ((y1 - y0) * i) / 12)
    await expect(day(0)).toHaveClass(/is-drop-target/)
    expect(await app.evaluate(() => window.scrollY)).toBe(scrollBefore) // Seite scrollt nicht mit dem Finger mit
    await touch('touchEnd')
    await expect(day(0)).toContainText('Curry')
    await expect(day(1)).toContainText('Nudeln')
    await expect(day(2)).toContainText('Suppe')
    await expect(app.locator('.move-bar')).toHaveCount(0)
  })
})

test.describe('Sammlungen', () => {
  test('Standard-Sammlung festlegen – sie öffnet sich beim Start', async ({ app }) => {
    await newLocalCollection(app, 'Familie')
    await app.getByRole('button', { name: 'Optionen für Familie' }).click()
    await app.getByRole('button', { name: 'Als Standard festlegen' }).click()
    await app.keyboard.press('Escape')
    await expect(app.locator('.collection-row', { hasText: 'Familie' }).locator('.tag-default')).toHaveText('Standard')
    await expect(app.locator('.collection-row', { hasText: 'Privat' }).locator('.tag-default')).toHaveCount(0)

    await app.reload()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await expect(app.locator('.collection-switch')).toHaveText(/Familie/)
    await expect(app.getByText('Noch keine Rezepte')).toBeVisible()
  })

  test('alle Daten löschen: Rückfrage nennt Verluste, Abbrechen behält alles', async ({ app }) => {
    await app.getByRole('link', { name: /Mehr/ }).click()
    await app.getByRole('button', { name: 'Alle Daten auf diesem Gerät löschen' }).click()
    const sheet = app.getByRole('dialog', { name: 'Alle Daten löschen?' })
    await expect(sheet).toContainText('Unwiederbringlich verloren: 4 Rezepte')
    await expect(sheet).toContainText('Privat')

    await sheet.getByRole('button', { name: 'Abbrechen' }).click()
    await expect(sheet).toHaveCount(0)
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await expect(cards(app)).toHaveCount(4)

    await app.getByRole('link', { name: /Mehr/ }).click()
    await app.getByRole('button', { name: 'Alle Daten auf diesem Gerät löschen' }).click()
    await sheet.getByRole('button', { name: 'Alles löschen' }).click()
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await expect(app.getByText('Noch keine Rezepte')).toBeVisible()
  })

  test('neue Sammlung anlegen, Rezept hineinkopieren, wechseln', async ({ app }) => {
    await newLocalCollection(app, 'Weihnachten')
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.locator('.collection-switch').click()
    await app.getByRole('dialog').getByRole('button', { name: /Privat/ }).click()
    await openRecipe(app, 'Testbrötchen')
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('button', { name: /Weihnachten kopieren/ }).click()
    await expect(app.getByText('In „Weihnachten“ kopiert')).toBeVisible()

    await app.getByRole('button', { name: 'Zurück' }).click()
    await app.locator('.collection-switch').click()
    await app.getByRole('dialog').getByRole('button', { name: /Weihnachten/ }).click()
    await expect(cards(app)).toHaveText([/Testbrötchen/])
  })

  test('Kopie bekommt die Bilder mit; „Öffnen“ springt zur Kopie in der anderen Sammlung', async ({ app, browserName }) => {
    // WebKit im Test speichert keine Blobs in IndexedDB – dort ohne Foto
    const withImage = browserName !== 'webkit'
    await newLocalCollection(app, 'Weihnachten')
    await app.getByRole('link', { name: /Rezepte/ }).click()
    await app.locator('.collection-switch').click()
    await app.getByRole('dialog').getByRole('button', { name: /Privat/ }).click()
    await openRecipe(app, 'Testbrötchen')
    const originalUrl = app.url()
    if (withImage) {
      await app.getByTestId('photo-input').setInputFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(TINY_JPEG, 'base64') })
      await expect(app.locator('.hero-img img')).toBeVisible()
    }
    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    await app.getByRole('button', { name: /Weihnachten kopieren/ }).click()
    await expect(app.getByText('In „Weihnachten“ kopiert')).toBeVisible()
    // alle Bilder kamen mit – sonst hieße es „… nicht alle Bilder ließen sich mitkopieren“
    await expect(app.locator('.toast')).not.toContainText('nicht alle Bilder')
    await app.locator('.toast').getByRole('button', { name: 'Öffnen' }).click()
    await expect(app.locator('.toast')).toHaveCount(0)
    await expect(app).not.toHaveURL(originalUrl)
    await expect(app.getByRole('heading', { level: 1, name: 'Testbrötchen' })).toBeVisible()
    if (withImage) await expect(app.locator('.hero-img img')).toBeVisible()

    // „Zurück“ führt in die Übersicht von „Weihnachten“, nicht zum Original (das dort fehlt)
    await app.getByRole('button', { name: 'Zurück' }).click()
    await expect(app.locator('.collection-switch')).toContainText('Weihnachten')
    await expect(cards(app)).toHaveText([/Testbrötchen/])
  })
})

test.describe('Darstellung', () => {
  test('Farbthema und Hell/Dunkel wählen und nach Neuladen behalten', async ({ app }) => {
    const html = app.locator('html')
    await app.emulateMedia({ colorScheme: 'light' })
    await app.goto('#/mehr')
    await expect(html).toHaveAttribute('data-palette', 'terracotta')
    await expect(html).toHaveAttribute('data-scheme', 'light')

    // Automatisch folgt dem Gerät
    await app.emulateMedia({ colorScheme: 'dark' })
    await expect(html).toHaveAttribute('data-scheme', 'dark')

    await app.getByRole('radio', { name: 'Hell' }).click()
    await app.getByRole('radio', { name: 'Basilikum' }).click()
    await expect(html).toHaveAttribute('data-scheme', 'light')
    await expect(html).toHaveAttribute('data-palette', 'basil')
    await expect(app.locator('body')).toHaveCSS('background-color', 'rgb(241, 245, 238)')

    // App-Icon und Manifest folgen dem Thema
    await expect(app.locator('link[rel="icon"]')).toHaveAttribute('href', /icons\/basil-light\.svg$/)
    await expect(app.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /icons\/basil-light-180\.png$/)
    await expect(app.locator('link[rel="manifest"]')).toHaveAttribute('href', /manifest-basil-light\.webmanifest$/)
    await app.getByRole('radio', { name: 'Dunkel' }).click()
    await expect(app.locator('link[rel="icon"]')).toHaveAttribute('href', /icons\/basil-dark\.svg$/)
    for (const rel of ['icon', 'apple-touch-icon', 'manifest']) {
      const href = await app.locator(`link[rel="${rel}"]`).getAttribute('href')
      expect((await app.request.get(new URL(href!, app.url()).href)).ok(), href!).toBe(true)
    }
    await app.getByRole('radio', { name: 'Hell' }).click()

    await app.reload()
    await expect(html).toHaveAttribute('data-palette', 'basil')
    await expect(html).toHaveAttribute('data-scheme', 'light')
    await expect(app.getByRole('radio', { name: 'Basilikum' })).toHaveAttribute('aria-checked', 'true')
  })
})

test.describe('Sprache', () => {
  test('auf Englisch umstellen und nach Neuladen behalten', async ({ app }) => {
    await app.goto('#/mehr')
    await expect(app.locator('html')).toHaveAttribute('lang', 'de')
    await app.getByRole('radio', { name: 'English' }).click()
    await expect(app.locator('html')).toHaveAttribute('lang', 'en')
    await expect(app.getByRole('heading', { name: 'More' })).toBeVisible()
    await expect(app.getByRole('link', { name: 'Recipes' })).toBeVisible()

    await app.reload()
    await expect(app.getByRole('radio', { name: 'English' })).toHaveAttribute('aria-checked', 'true')
    await app.goto('#/plan')
    await expect(app.getByRole('heading', { name: 'Meal plan' })).toBeVisible()
    await expect(app.locator('.week-label strong')).toHaveText(/^Week \d+$/)

    await app.goto('#/mehr')
    await app.getByRole('radio', { name: 'Deutsch' }).click()
    await expect(app.getByRole('heading', { name: 'Mehr' })).toBeVisible()
  })
})

test.describe('Sprache des Geräts', () => {
  test.use({ locale: 'en-US' })

  test('englisches Gerät: App startet auf Englisch („Automatisch“)', async ({ app }) => {
    await expect(app.locator('html')).toHaveAttribute('lang', 'en')
    await expect(app.getByRole('link', { name: 'Shopping' })).toBeVisible()
    await app.goto('#/mehr')
    await expect(app.getByRole('radio', { name: 'Automatic' }).last()).toHaveAttribute('aria-checked', 'true')
    await expect(app.getByText('Follows the device language – currently English.')).toBeVisible()
  })
})

/** kleines JPEG (16×12, einfarbig) */
const TINY_JPEG = '/9j/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAMABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKABJN//2Q=='

test.describe('Rezeptbild', () => {
  test('Kamera-Knopf öffnet die Kamera, Galerie über das Menü', async ({ app, browserName }) => {
    await openRecipe(app, 'Linsencurry')
    // Ohne „capture“ zeigt Chrome auf Android nur die Fotoauswahl, ohne Kamera – deshalb zwei Felder
    await expect(app.getByTestId('photo-camera-input')).toHaveAttribute('capture', 'environment')
    await expect(app.getByTestId('photo-input')).not.toHaveAttribute('capture')
    const [camera] = await Promise.all([app.waitForEvent('filechooser'), app.getByRole('button', { name: 'Foto aufnehmen' }).click()])
    expect(await camera.element().getAttribute('data-testid')).toBe('photo-camera-input')
    // das aufgenommene Foto wird gespeichert (WebKit im Test speichert keine Blobs in IndexedDB)
    if (browserName !== 'webkit') {
      await camera.setFiles({ name: 'kamera.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(TINY_JPEG, 'base64') })
      await expect(app.getByText('Foto gespeichert')).toBeVisible()
      await expect(app.locator('.hero-img img')).toBeVisible()
    }

    await app.getByRole('button', { name: 'Weitere Aktionen' }).click()
    const menu = app.getByRole('dialog', { name: 'Linsencurry' })
    await expect(menu.getByRole('button', { name: 'Foto aufnehmen' })).toBeVisible()
    const [gallery] = await Promise.all([app.waitForEvent('filechooser'), menu.getByRole('button', { name: 'Foto aus Galerie' }).click()])
    expect(await gallery.element().getAttribute('data-testid')).toBe('photo-input')
  })
})
