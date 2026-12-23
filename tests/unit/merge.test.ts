import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { deviceFields, mergeById, mergeFields, mergeRecipe, mergeSet } from '../../src/lib/sync/merge.ts'

describe('mergeFields', () => {
  const base = { a: 1, b: [1], c: 'x' }

  it('wer geändert hat, gewinnt – feldweise', () => {
    const m = mergeFields(base, { ...base, a: 2 }, { ...base, b: [1, 2] }, ['a', 'b', 'c'])
    expect(m).toEqual({ value: { a: 2, b: [1, 2], c: 'x' }, conflicts: [] })
  })

  it('beide verschieden geändert: lokal bleibt, Konflikt', () => {
    const m = mergeFields(base, { ...base, c: 'lokal' }, { ...base, c: 'entfernt' }, ['a', 'b', 'c'])
    expect(m).toEqual({ value: { a: 1, b: [1], c: 'lokal' }, conflicts: ['c'] })
  })

  it('ohne Basis ist jeder Unterschied ein Konflikt', () => {
    const m = mergeFields(undefined, { ...base, a: 2 }, { ...base, a: 3 }, ['a', 'c'])
    expect(m).toEqual({ value: { a: 2, b: [1], c: 'x' }, conflicts: ['a'] })
  })

  it('nur die genannten Felder; das Lokale wird nicht verändert', () => {
    const local = { ...base, b: [9] }
    const m = mergeFields(base, local, { ...base, a: 5, b: [7] }, ['a'])
    expect(m.value).toEqual({ a: 5, b: [9], c: 'x' })
    expect(local.a).toBe(1)
  })
})

describe('mergeRecipe', () => {
  const [r] = fixture.recipes.map(convertLegacy)

  it('Geräte-Felder und Ordner bleiben lokal, updated = das jüngere Datum', () => {
    const local = { ...r, images: ['img-1'], lastCooked: '2026-12-01', slug: 'lokal', updated: '2026-12-02' }
    const remote = { ...r, images: [], slug: 'repo', updated: '2026-12-05', time_min: 99 }
    const m = mergeRecipe(r, local, remote)
    expect(m.conflicts).toEqual([])
    expect(m.value).toMatchObject({ images: ['img-1'], lastCooked: '2026-12-01', slug: 'lokal', updated: '2026-12-05', time_min: 99 })
  })

  it('deviceFields: nur, was nicht im Repo steht', () => {
    expect(deviceFields({ ...r, images: ['a'], lastCooked: '2026-12-01', favorite: true })).toEqual({ images: ['a'], lastCooked: '2026-12-01', favorite: true })
  })
})

describe('mergeById', () => {
  it('beide ändern denselben Eintrag: feldweise, Konflikt mit id', () => {
    const b = [{ id: 's-1', name: 'Milch', done: false }]
    const m = mergeById(b, [{ ...b[0], done: true, name: 'Hafermilch' }], [{ ...b[0], name: 'Vollmilch' }])
    expect(m).toEqual({ value: [{ id: 's-1', name: 'Hafermilch', done: true }], conflicts: ['s-1.name'] })
  })
})

describe('mergeSet', () => {
  it('Unicode-Schreibweisen gelten als gleich (wie beim Vorrat in der App)', () => {
    expect(mergeSet(['Öl'], ['O\u0308l', 'Salz'], ['Öl'])).toEqual(['Öl', 'Salz'])
  })
})
