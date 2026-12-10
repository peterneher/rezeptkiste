import { describe, expect, it } from 'vitest'
import {
  imagePath, isEmptyShopping, isMainImage, parsePantry, parsePlanFile, parseShopping, planToFiles, recipeFolder, recipePath, shoppingToText,
} from '../../src/lib/sync/files.ts'

describe('Repo-Dateien robust einlesen', () => {
  it('Einkaufsliste: items ohne Liste bricht nicht ab', () => {
    expect(parseShopping('items: { name: Mehl }\n')).toEqual([])
    expect(parseShopping('- Mehl\n- Zucker\n')).toEqual([])
    expect(parseShopping('Milch')).toEqual([])
  })

  it('Wochenplan: unlesbare Datumsangaben werden übersprungen', () => {
    const plan = parsePlanFile('days:\n  irgendwann:\n    - { id: p-1, meal: Abendessen, text: Pizza }\n  2026-11-30:\n    - { id: p-2, meal: Abendessen, text: Suppe }\n')
    expect(Object.keys(plan)).toEqual(['2026-11-30'])
    expect(Object.keys(planToFiles(plan))).toEqual(['plans/2026-W49.yaml'])
  })

  it('Wochenplan: Liste statt Objekt ergibt leeren Plan', () => {
    expect(parsePlanFile('- 1\n- 2\n')).toEqual({})
    expect(parsePlanFile('days: [1, 2]\n')).toEqual({})
  })
})

describe('Pfade im Repo', () => {
  it('Rezeptordner, recipe.md und Bilder', () => {
    expect(recipePath('suppe')).toBe(`${recipeFolder('suppe')}/recipe.md`)
    expect(imagePath('recipes/suppe')).toBe('recipes/suppe/image.jpg')
    expect(imagePath('recipes/suppe', 2)).toBe('recipes/suppe/image-2.jpg')
    expect(imagePath('recipes/suppe', 3, 'png')).toBe('recipes/suppe/image-3.png')
  })

  it('Hauptbild ist image.* (ohne Nummer)', () => {
    expect(isMainImage('recipes/suppe/image.jpg')).toBe(true)
    expect(isMainImage('recipes/suppe/image.PNG')).toBe(true)
    expect(isMainImage('recipes/suppe/image-2.jpg')).toBe(false)
  })
})

describe('Einkaufsliste und Vorrat', () => {
  it('leere Einkaufsliste gilt beim Abgleich wie keine Datei', () => {
    expect(isEmptyShopping(shoppingToText([]))).toBe(true)
    expect(isEmptyShopping('items: []  \n\n')).toBe(true)
    expect(isEmptyShopping(shoppingToText([{ id: 's-1', name: 'Milch', done: false }]))).toBe(false)
  })

  it('done ist immer gesetzt', () => {
    expect(parseShopping('items:\n  - { id: s-1, name: Milch }\n  - { id: s-2, name: Brot, done: true }\n').map((i) => i.done)).toEqual([false, true])
  })

  it('Vorrat: Doppelte auch in anderer Unicode-Schreibweise zählen einmal (wie in der App)', () => {
    expect(parsePantry('pantry: [Öl, "O\u0308l", öl, Salz]\n')).toEqual(['Öl', 'Salz'])
  })
})
