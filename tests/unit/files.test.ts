import { describe, expect, it } from 'vitest'
import { parsePlanFile, parseShopping, planToFiles } from '../../src/lib/sync/files.ts'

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
