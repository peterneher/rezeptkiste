import { afterEach, describe, expect, it } from 'vitest'
import { getLang, getLanguageSetting, setLanguage, systemLang, t } from '../../src/lib/i18n.ts'
import { de } from '../../src/lib/messages/de.ts'
import { en } from '../../src/lib/messages/en.ts'
import { weekLabel, parseDate } from '../../src/lib/dates.ts'
import { formatAmount } from '../../src/lib/scale.ts'
import { DIET_LABELS, mealLabel } from '../../src/lib/labels.ts'

/** alle Schlüsselpfade eines Text-Objekts, z.B. "sync.connected" */
function keys(o: object, prefix = ''): string[] {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

describe('systemLang', () => {
  it('nimmt die erste unterstützte Sprache des Geräts', () => {
    expect(systemLang(['de-DE', 'en-US'])).toBe('de')
    expect(systemLang(['de-AT'])).toBe('de')
    expect(systemLang(['en-GB', 'de-DE'])).toBe('en')
    expect(systemLang(['fr-FR', 'de-CH', 'en'])).toBe('de')
  })

  it('fällt auf Englisch zurück', () => {
    expect(systemLang(['fr-FR', 'it'])).toBe('en')
    expect(systemLang([])).toBe('en')
  })
})

describe('Übersetzungen', () => {
  it('Englisch hat genau dieselben Texte wie Deutsch', () => {
    expect(keys(en).sort()).toEqual(keys(de).sort())
  })

  it('Texte mit Parametern sind in beiden Sprachen Funktionen gleicher Stelligkeit', () => {
    const get = (o: object, path: string) => path.split('.').reduce<unknown>((x, k) => (x as Record<string, unknown>)[k], o)
    for (const k of keys(de)) {
      const a = get(de, k)
      const b = get(en, k)
      expect(typeof b, k).toBe(typeof a)
      if (typeof a === 'function') expect((b as () => void).length, k).toBe(a.length)
    }
  })
})

describe('Sprachwechsel', () => {
  afterEach(() => setLanguage('de'))

  it('stellt Texte, Datum und Zahlen um', () => {
    expect(t().nav.recipes).toBe('Rezepte')
    expect(weekLabel(parseDate('2026-11-23')).week).toBe('KW 48')
    expect(formatAmount({ amount: 1.5, unit: 'kg', name: 'Mehl' }, 1).amount).toBe('1,5')
    expect(DIET_LABELS.vegetarian.name).toBe('Vegetarisch')
    expect(mealLabel('Abendessen')).toBe('Abendessen')

    setLanguage('en')
    expect(getLang()).toBe('en')
    expect(t().nav.recipes).toBe('Recipes')
    expect(weekLabel(parseDate('2026-11-23')).week).toBe('Week 48')
    expect(formatAmount({ amount: 1.5, unit: 'kg', name: 'Mehl' }, 1).amount).toBe('1.5')
    expect(DIET_LABELS.vegetarian.name).toBe('Vegetarian')
    // gespeicherte (deutsche) Mahlzeit wird übersetzt angezeigt, Unbekanntes bleibt
    expect(mealLabel('Abendessen')).toBe('Dinner')
    expect(mealLabel('Brunch')).toBe('Brunch')
  })

  it('"auto" folgt dem Gerät', () => {
    setLanguage('auto')
    expect(getLanguageSetting()).toBe('auto')
    expect(getLang()).toBe(systemLang())
  })
})
