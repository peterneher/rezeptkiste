import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy, isLegacyExport } from '../../src/lib/legacyImport.ts'

const recipes = fixture.recipes.map(convertLegacy)
const byName = (n: string) => recipes.find((r) => r.name === n)!

describe('isLegacyExport', () => {
  it('erkennt den Export', () => {
    expect(isLegacyExport(fixture)).toBe(true)
  })
  it('lehnt andere Daten ab', () => {
    expect(isLegacyExport({})).toBe(false)
    expect(isLegacyExport({ recipes: [{ foo: 1 }] })).toBe(false)
    expect(isLegacyExport(null)).toBe(false)
  })
})

describe('convertLegacy', () => {
  it('übernimmt alle Rezepte mit eindeutigen IDs', () => {
    expect(recipes).toHaveLength(4)
    expect(new Set(recipes.map((r) => r.id)).size).toBe(4)
    recipes.forEach((r) => expect(r.id).toMatch(/^r-[a-z0-9]{8}$/))
  })

  it('setzt Grunddaten', () => {
    const r = byName('Testbrötchen')
    expect(r.slug).toBe('testbroetchen')
    expect(r.category).toBe('Backen & Süßspeisen')
    expect(r.time_min).toBe(240)
    expect(r.created).toBe('2026-11-01')
    expect(r.nutrition_per_serving).toEqual({ kcal: 230, fat: 4, carbs: 40, protein: 8 })
  })

  it('macht aus Gebäck-„Personen“ ab 8 Stück', () => {
    expect(byName('Testbrötchen').servings).toEqual({ amount: 12, unit: 'Stück' })
    expect(byName('Schnelles Pesto').servings).toEqual({ amount: 4, unit: 'Portionen' })
  })

  it('übersetzt die Schwierigkeit (geht so = mittel)', () => {
    expect(byName('Schnelles Pesto').difficulty).toBe(1)
    expect(byName('Linsencurry').difficulty).toBe(2)
    expect(byName('Testbrötchen').difficulty).toBe(3)
    expect(byName('Sonntagsbraten').difficulty).toBe(4)
  })

  it('gruppiert Zutaten nach Abschnitten', () => {
    const r = byName('Testbrötchen')
    expect(r.ingredients.map((s) => s.title)).toEqual(['Vorteig', 'Hauptteig'])
    expect(r.ingredients[0].items).toEqual([
      { amount: 100, unit: 'g', name: 'Mehl' },
      { amount: 0.5, unit: 'g', name: 'Hefe' },
    ])
  })

  it('trennt Klammer-Zusätze als Notiz ab', () => {
    expect(byName('Testbrötchen').ingredients[1].items).toContainEqual({ amount: 250, unit: 'ml', name: 'Milch', note: 'lauwarm' })
    expect(byName('Schnelles Pesto').ingredients[0].items[0]).toEqual({ amount: 70, unit: 'g', name: 'Mandeln', note: 'blanchierte' })
  })

  it('lässt Menge und Einheit weg, wo keine angegeben sind', () => {
    const items = byName('Schnelles Pesto').ingredients[0].items
    expect(items[2]).toEqual({ unit: 'n.B.', name: 'Salz' })
    expect(byName('Testbrötchen').ingredients[1].items).toContainEqual({ amount: 1, name: 'Ei' })
  })

  it('gruppiert aufeinanderfolgende Schritte desselben Abschnitts', () => {
    const r = byName('Testbrötchen')
    expect(r.steps.map((s) => [s.title, s.steps.length])).toEqual([['Vorteig', 1], ['Hauptteig', 2], ['Backen', 1]])
    expect(byName('Linsencurry').steps).toEqual([{ title: '', steps: ['Zwiebeln anschwitzen.', 'Linsen und Kokosmilch zugeben und 20 Minuten köcheln.'] }])
  })

  it('übersetzt Ernährungs-Labels und Allergene', () => {
    expect(byName('Testbrötchen').diet).toEqual(['vegetarian'])
    expect(byName('Testbrötchen').allergens).toEqual(['gluten', 'egg', 'milk'])
    expect(byName('Linsencurry').diet).toEqual(['vegan', 'gluten-free'])
    expect(byName('Sonntagsbraten').allergens).toEqual(['celery', 'mustard'])
  })

  it('übernimmt Tags und Quelle', () => {
    expect(byName('Linsencurry').tags).toEqual(['Indisch', 'Curry', 'Schnell'])
    expect(byName('Sonntagsbraten').source).toBe('https://www.example.org/rezepte/sonntagsbraten')
    expect(byName('Linsencurry').source).toBeUndefined()
  })

  it('verwirft leere Nährwerte', () => {
    expect(byName('Sonntagsbraten').nutrition_per_serving).toBeUndefined()
  })
})
