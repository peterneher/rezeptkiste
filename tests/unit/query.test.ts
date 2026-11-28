import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { matches, sortRecipes, tagCounts } from '../../src/lib/query.ts'
import type { Filters } from '../../src/lib/store.ts'

const recipes = fixture.recipes.map(convertLegacy)
const none = (): Filters => ({ tags: [], diet: [], without: [] })
const names = (f: Partial<Filters>, search = '') =>
  recipes.filter((r) => matches(r, { ...none(), ...f }, search)).map((r) => r.name).sort()

describe('Suche', () => {
  it('findet nach Name, Zutat und Tag', () => {
    expect(names({}, 'pesto')).toEqual(['Schnelles Pesto'])
    expect(names({}, 'kokosmilch')).toEqual(['Linsencurry'])
    expect(names({}, 'familienrezept')).toEqual(['Sonntagsbraten'])
  })
  it('ignoriert Groß-/Kleinschreibung und Umlaute', () => {
    expect(names({}, 'BROTCHEN')).toEqual(['Testbrötchen'])
    expect(names({}, 'brötchen')).toEqual(['Testbrötchen'])
  })
  it('verlangt alle Suchwörter', () => {
    expect(names({}, 'mehl hefe')).toEqual(['Testbrötchen'])
    expect(names({}, 'mehl kokosmilch')).toEqual([])
  })
})

describe('Filter', () => {
  it('Zeit', () => {
    expect(names({ maxTime: 30 })).toEqual(['Linsencurry', 'Schnelles Pesto'])
  })
  it('Ernährung muss vollständig zutreffen', () => {
    expect(names({ diet: ['vegan'] })).toEqual(['Linsencurry', 'Schnelles Pesto'])
    expect(names({ diet: ['vegan', 'gluten-free'] })).toEqual(['Linsencurry'])
  })
  it('Allergene schließen aus', () => {
    expect(names({ without: ['nuts'] })).toEqual(['Linsencurry', 'Sonntagsbraten', 'Testbrötchen'])
  })
  it('Tags, Kategorie und Schwierigkeit', () => {
    expect(names({ tags: ['Schnell'] })).toEqual(['Linsencurry', 'Schnelles Pesto'])
    expect(names({ tags: ['Schnell', 'Curry'] })).toEqual(['Linsencurry'])
    expect(names({ category: 'Kochen & Braten' })).toEqual(['Linsencurry', 'Sonntagsbraten'])
    expect(names({ difficulty: 2 })).toEqual(['Linsencurry', 'Schnelles Pesto'])
  })
})

describe('Sortierung', () => {
  const order = (k: Parameters<typeof sortRecipes>[1]) => sortRecipes(recipes, k, 0.5).map((r) => r.name)
  it('A–Z', () => expect(order('name')).toEqual(['Linsencurry', 'Schnelles Pesto', 'Sonntagsbraten', 'Testbrötchen']))
  it('Neueste', () => expect(order('newest')[0]).toBe('Schnelles Pesto'))
  it('Schnellste', () => expect(order('time')).toEqual(['Schnelles Pesto', 'Linsencurry', 'Sonntagsbraten', 'Testbrötchen']))
  it('Einfachste', () => expect(order('difficulty')[0]).toBe('Schnelles Pesto'))
  it('Zufall ist stabil pro Seed', () => {
    expect(sortRecipes(recipes, 'random', 0.1)).toEqual(sortRecipes(recipes, 'random', 0.1))
  })
})

describe('tagCounts', () => {
  it('zählt Tags absteigend', () => {
    expect(tagCounts(recipes)[0]).toEqual(['Schnell', 2])
  })
})
