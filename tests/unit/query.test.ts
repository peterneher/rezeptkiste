import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { matches, SORT_KEYS, sortRecipes, tagCounts, toggleFilterValue, toggleIn } from '../../src/lib/query.ts'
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
  it('Favoriten stehen bei jeder Sortierung vorn, untereinander sortiert', () => {
    const list = recipes.map((r) => (['Testbrötchen', 'Sonntagsbraten'].includes(r.name) ? { ...r, favorite: true } : r))
    for (const k of SORT_KEYS) {
      expect(sortRecipes(list, k, 0.5).map((r) => !!r.favorite)).toEqual([true, true, false, false])
    }
    expect(sortRecipes(list, 'name', 0.5).map((r) => r.name)).toEqual(['Sonntagsbraten', 'Testbrötchen', 'Linsencurry', 'Schnelles Pesto'])
  })
  it('Zufall ist stabil pro Seed', () => {
    expect(sortRecipes(recipes, 'random', 0.1)).toEqual(sortRecipes(recipes, 'random', 0.1))
  })
})

describe('tagCounts', () => {
  it('zählt Tags absteigend', () => {
    expect(tagCounts(recipes)[0]).toEqual(['Schnell', 2])
  })
})

describe('Suche mit gemerktem Suchtext', () => {
  it('liefert bei wechselnder Suche jeweils das Richtige', () => {
    expect(names({}, 'pesto')).toEqual(['Schnelles Pesto'])
    expect(names({}, 'kokosmilch')).toEqual(['Linsencurry'])
    expect(names({}, 'pesto')).toEqual(['Schnelles Pesto'])
    expect(names({}, '  ')).toHaveLength(recipes.length)
  })

  it('ein geändertes Rezept (neues Objekt) wird mit seinem neuen Inhalt durchsucht', () => {
    const r = recipes[0]
    expect(matches(r, none(), 'zzzneu')).toBe(false)
    const changed = { ...r, tags: [...r.tags, 'zzzNeu'] }
    expect(matches(changed, none(), 'zzzneu')).toBe(true)
    expect(matches(r, none(), 'zzzneu')).toBe(false)
  })
})

describe('Sortier-Schlüssel', () => {
  it('jeder Schlüssel sortiert', () => {
    for (const k of SORT_KEYS) expect(sortRecipes(recipes, k, 0.5)).toHaveLength(recipes.length)
  })
})

describe('toggleFilterValue', () => {
  it('Listen: Wert ergänzen bzw. entfernen', () => {
    const f = toggleFilterValue(none(), 'tags', 'Schnell')
    expect(f.tags).toEqual(['Schnell'])
    expect(toggleFilterValue(f, 'tags', 'Curry').tags).toEqual(['Schnell', 'Curry'])
    expect(toggleFilterValue(f, 'tags', 'Schnell').tags).toEqual([])
    expect(toggleFilterValue(none(), 'diet', 'vegan').diet).toEqual(['vegan'])
    expect(toggleFilterValue({ ...none(), without: ['nuts', 'milk'] }, 'without', 'nuts').without).toEqual(['milk'])
  })

  it('einzelne Werte: setzen, ersetzen oder – bei gleichem Wert – entfernen', () => {
    const f = toggleFilterValue(none(), 'maxTime', 30)
    expect(f.maxTime).toBe(30)
    expect(toggleFilterValue(f, 'maxTime', 45).maxTime).toBe(45)
    expect(toggleFilterValue(f, 'maxTime', 30).maxTime).toBeUndefined()
    expect(toggleFilterValue(none(), 'category', 'Backen').category).toBe('Backen')
    expect(toggleFilterValue({ ...none(), difficulty: 2 }, 'difficulty', 2).difficulty).toBeUndefined()
  })

  it('lässt die übrigen Filter und den Ausgangswert unverändert', () => {
    const f0: Filters = { ...none(), tags: ['Schnell'], maxTime: 30 }
    const f = toggleFilterValue(f0, 'category', 'Backen')
    expect(f).toEqual({ ...f0, category: 'Backen' })
    expect(f0.category).toBeUndefined()
  })
})

describe('toggleIn', () => {
  it('schaltet einen Wert in der Liste um, ohne sie zu verändern', () => {
    const l = ['a', 'b']
    expect(toggleIn(l, 'a')).toEqual(['b'])
    expect(toggleIn(l, 'c')).toEqual(['a', 'b', 'c'])
    expect(l).toEqual(['a', 'b'])
  })
})
