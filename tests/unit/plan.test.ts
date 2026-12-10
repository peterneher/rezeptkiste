import { describe, expect, it } from 'vitest'
import type { Plan } from '../../src/lib/model.ts'
import {
  addPlanEntry, dayAt, insertPlanEntry, movePlanEntry, removePlanEntry, swapPlanEntries, updatePlanEntry,
} from '../../src/lib/plan.ts'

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

describe('insertPlanEntry', () => {
  // Mo–So, 30.11.–6.12.2026: je ein Abendessen als Notiz
  const D = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']
  const dinner = (id: string) => ({ id, meal: 'Abendessen', text: id })
  const week = (...ids: (string | null)[]): Plan =>
    Object.fromEntries(ids.flatMap((id, i) => (id ? [[D[i], [dinner(id)]]] : [])))
  const ids = (p: Plan) => D.map((d) => (p[d] ?? []).map((e) => e.id).join('+') || '-')

  it('nach oben ziehen: die anderen rutschen einen Tag runter', () => {
    const p = insertPlanEntry(week('A', 'B', 'C', 'D'), { date: D[3], id: 'D' }, D[0])
    expect(ids(p)).toEqual(['D', 'A', 'B', 'C', '-', '-', '-'])
  })

  it('nach unten ziehen: die anderen rutschen einen Tag hoch', () => {
    const p = insertPlanEntry(week('A', 'B', 'C', 'D'), { date: D[0], id: 'A' }, D[2])
    expect(ids(p)).toEqual(['B', 'C', 'A', 'D', '-', '-', '-'])
  })

  it('das Nachrücken endet an der nächsten Lücke', () => {
    const p = insertPlanEntry(week('A', 'B', null, 'C', 'D'), { date: D[4], id: 'D' }, D[0])
    expect(ids(p)).toEqual(['D', 'A', 'B', 'C', '-', '-', '-'])
    const q = insertPlanEntry(week('A', null, 'B', 'C', 'D'), { date: D[4], id: 'D' }, D[0])
    expect(ids(q)).toEqual(['D', 'A', 'B', 'C', '-', '-', '-'])
  })

  it('auf einen leeren Tag: nur verschieben, sonst rückt nichts', () => {
    const p = insertPlanEntry(week('A', 'B', null, 'C'), { date: D[0], id: 'A' }, D[2])
    expect(ids(p)).toEqual(['-', 'B', 'A', 'C', '-', '-', '-'])
  })

  it('andere Mahlzeiten bleiben stehen und behalten ihren Platz', () => {
    const p0: Plan = {
      [D[0]]: [{ id: 'L', meal: 'Mittagessen', text: 'L' }, dinner('A')],
      [D[1]]: [dinner('B'), { id: 'F', meal: 'Frühstück', text: 'F' }],
    }
    const p = insertPlanEntry(p0, { date: D[1], id: 'B' }, D[0])
    expect(p[D[0]].map((e) => e.id)).toEqual(['L', 'B'])
    expect(p[D[1]].map((e) => e.id)).toEqual(['A', 'F'])
    // Mittagessen auf einen Tag mit Abendessen: nichts wird verdrängt
    const q = insertPlanEntry(p0, { date: D[0], id: 'L' }, D[1])
    expect(q[D[0]].map((e) => e.id)).toEqual(['A'])
    expect(q[D[1]].map((e) => e.id)).toEqual(['B', 'F', 'L'])
  })

  it('mehrere Einträge derselben Mahlzeit rücken gemeinsam; am Ausgangstag endet die Kette', () => {
    const p0: Plan = { [D[0]]: [dinner('A1'), dinner('A2')], [D[1]]: [dinner('B'), dinner('B2')] }
    const p = insertPlanEntry(p0, { date: D[1], id: 'B' }, D[0])
    expect(p[D[0]].map((e) => e.id)).toEqual(['B'])
    expect(p[D[1]].map((e) => e.id)).toEqual(['A1', 'A2', 'B2'])
  })

  it('funktioniert über Monats- und Wochengrenzen und verändert den Ausgangsplan nicht', () => {
    const p0: Plan = { '2026-11-29': [dinner('A')], '2026-11-30': [dinner('B')], '2026-12-01': [dinner('C')] }
    const before = structuredClone(p0)
    const p = insertPlanEntry(p0, { date: '2026-12-01', id: 'C' }, '2026-11-29')
    expect(p['2026-11-29'][0].id).toBe('C')
    expect(p['2026-11-30'][0].id).toBe('A')
    expect(p['2026-12-01'][0].id).toBe('B')
    expect(p0).toEqual(before)
  })

  it('ändert nichts bei gleichem Tag oder unbekanntem Eintrag', () => {
    const p0 = week('A', 'B')
    expect(insertPlanEntry(p0, { date: D[0], id: 'A' }, D[0])).toBe(p0)
    expect(insertPlanEntry(p0, { date: D[0], id: 'x' }, D[1])).toBe(p0)
  })
})

describe('addPlanEntry', () => {
  it('hängt hinten an, auch an einen neuen Tag, ohne den Ausgangsplan zu ändern', () => {
    const p0 = plan()
    const before = structuredClone(p0)
    const p = addPlanEntry(p0, '2026-12-01', { id: 'p4', meal: 'Frühstück', text: 'Müsli' })
    expect(p['2026-12-01'].map((e) => e.id)).toEqual(['p3', 'p4'])
    expect(addPlanEntry(p0, '2026-12-05', { id: 'p5', meal: 'Snack', text: 'Obst' })['2026-12-05']).toEqual([
      { id: 'p5', meal: 'Snack', text: 'Obst' },
    ])
    expect(p0).toEqual(before)
  })
})

describe('removePlanEntry', () => {
  it('entfernt den Eintrag; ein leerer Tag verschwindet', () => {
    const p0 = plan()
    const before = structuredClone(p0)
    const p = removePlanEntry(p0, { date: '2026-11-30', id: 'p1' })
    expect(p['2026-11-30']).toEqual([{ id: 'p2', meal: 'Mittagessen', text: 'Reste' }])
    const q = removePlanEntry(p0, { date: '2026-12-01', id: 'p3' })
    expect('2026-12-01' in q).toBe(false)
    expect(p0).toEqual(before)
  })

  it('unbekannte Einträge und Tage ändern nichts am Inhalt', () => {
    expect(removePlanEntry(plan(), { date: '2026-11-30', id: 'xx' })).toEqual(plan())
    expect(removePlanEntry(plan(), { date: '2026-12-09', id: 'p1' })).toEqual(plan())
  })
})

describe('updatePlanEntry', () => {
  it('ändert nur den gewählten Eintrag', () => {
    const p0 = plan()
    const before = structuredClone(p0)
    const p = updatePlanEntry(p0, { date: '2026-11-30', id: 'p1' }, { servings: 6 })
    expect(p['2026-11-30']).toEqual([
      { id: 'p1', meal: 'Abendessen', recipe: 'curry', servings: 6 },
      { id: 'p2', meal: 'Mittagessen', text: 'Reste' },
    ])
    expect(p['2026-12-01']).toBe(p0['2026-12-01'])
    expect(p0).toEqual(before)
  })

  it('legt für einen unbekannten Tag keinen leeren Tag an', () => {
    const p = updatePlanEntry(plan(), { date: '2026-12-09', id: 'p1' }, { servings: 6 })
    expect('2026-12-09' in p).toBe(false)
  })
})

describe('dayAt', () => {
  const days = [
    { date: '2026-11-30', top: 100, bottom: 200 },
    { date: '2026-12-01', top: 210, bottom: 300 },
  ]

  it('findet den Tag unter dem Finger', () => {
    expect(dayAt(days, 100)).toBe('2026-11-30')
    expect(dayAt(days, 199)).toBe('2026-11-30')
    expect(dayAt(days, 250)).toBe('2026-12-01')
  })

  it('über dem ersten und unter dem letzten Tag zählt dieser', () => {
    expect(dayAt(days, 0)).toBe('2026-11-30')
    expect(dayAt(days, 300)).toBe('2026-12-01')
    expect(dayAt(days, 5000)).toBe('2026-12-01')
  })

  it('in einer Lücke zwischen zwei Tagen kein Ziel', () => {
    expect(dayAt(days, 205)).toBeUndefined()
    expect(dayAt([], 5)).toBeUndefined()
  })
})
