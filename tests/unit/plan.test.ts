import { describe, expect, it } from 'vitest'
import type { Plan } from '../../src/lib/model.ts'
import { movePlanEntry, swapPlanEntries } from '../../src/lib/plan.ts'

const plan = (): Plan => ({
  '2026-11-30': [
    { id: 'p1', meal: 'Abendessen', recipe: 'curry', servings: 4 },
    { id: 'p2', meal: 'Mittagessen', text: 'Reste' },
  ],
  '2026-12-01': [{ id: 'p3', meal: 'Abendessen', recipe: 'pasta', servings: 2 }],
})

describe('movePlanEntry', () => {
  it('hängt den Eintrag unverändert an den Zieltag', () => {
    const p = movePlanEntry(plan(), { date: '2026-11-30', id: 'p1' }, '2026-12-01')
    expect(p['2026-11-30']).toEqual([{ id: 'p2', meal: 'Mittagessen', text: 'Reste' }])
    expect(p['2026-12-01']).toEqual([
      { id: 'p3', meal: 'Abendessen', recipe: 'pasta', servings: 2 },
      { id: 'p1', meal: 'Abendessen', recipe: 'curry', servings: 4 },
    ])
  })

  it('legt einen neuen Tag an und entfernt den leer gewordenen', () => {
    const p = movePlanEntry(plan(), { date: '2026-12-01', id: 'p3' }, '2026-12-07')
    expect(p['2026-12-01']).toBeUndefined()
    expect(p['2026-12-07']).toEqual([{ id: 'p3', meal: 'Abendessen', recipe: 'pasta', servings: 2 }])
  })

  it('ändert nichts bei gleichem Tag oder unbekanntem Eintrag', () => {
    const p0 = plan()
    expect(movePlanEntry(p0, { date: '2026-11-30', id: 'p1' }, '2026-11-30')).toBe(p0)
    expect(movePlanEntry(p0, { date: '2026-11-30', id: 'xx' }, '2026-12-01')).toBe(p0)
  })

  it('verändert den Ausgangsplan nicht', () => {
    const p0 = plan()
    movePlanEntry(p0, { date: '2026-11-30', id: 'p1' }, '2026-12-01')
    expect(p0).toEqual(plan())
  })
})

describe('swapPlanEntries', () => {
  it('tauscht zwei Einträge an ihre jeweilige Position', () => {
    const p = swapPlanEntries(plan(), { date: '2026-11-30', id: 'p1' }, { date: '2026-12-01', id: 'p3' })
    expect(p['2026-11-30'].map((e) => e.id)).toEqual(['p3', 'p2'])
    expect(p['2026-12-01'].map((e) => e.id)).toEqual(['p1'])
    expect(p['2026-12-01'][0]).toEqual({ id: 'p1', meal: 'Abendessen', recipe: 'curry', servings: 4 })
  })

  it('behält die Positionen bei mehreren Einträgen und verändert den Ausgangsplan nicht', () => {
    const p0: Plan = {
      ...plan(),
      '2026-12-01': [{ id: 'p3', meal: 'Mittagessen', text: 'Suppe' }, { id: 'p4', meal: 'Abendessen', text: 'Pizza' }],
    }
    const before = structuredClone(p0)
    const p = swapPlanEntries(p0, { date: '2026-11-30', id: 'p2' }, { date: '2026-12-01', id: 'p3' })
    expect(p['2026-11-30'].map((e) => e.id)).toEqual(['p1', 'p3'])
    expect(p['2026-12-01'].map((e) => e.id)).toEqual(['p2', 'p4'])
    expect(p0).toEqual(before)
  })

  it('ändert nichts am selben Tag oder bei unbekannten Einträgen', () => {
    const p0 = plan()
    expect(swapPlanEntries(p0, { date: '2026-11-30', id: 'p1' }, { date: '2026-11-30', id: 'p2' })).toBe(p0)
    expect(swapPlanEntries(p0, { date: '2026-11-30', id: 'p1' }, { date: '2026-12-01', id: 'xx' })).toBe(p0)
  })
})
