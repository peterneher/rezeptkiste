import { describe, expect, it } from 'vitest'
import { newId, slugify } from '../../src/lib/model.ts'
import { addDays, isoDate, isoWeek, mondayOf, parseDate, weekLabel } from '../../src/lib/dates.ts'

describe('slugify', () => {
  it('transliteriert Umlaute und entfernt Akzente', () => {
    expect(slugify('Käsespätzle à la Großmutter (Friederike)')).toBe('kaesespaetzle-a-la-grossmutter-friederike')
    expect(slugify('Crème brûlée')).toBe('creme-brulee')
  })
  it('liefert einen Ersatz für leere Namen', () => {
    expect(slugify('!!!')).toBe('rezept')
  })
})

describe('newId', () => {
  it('erzeugt Präfix + 8 Zeichen', () => {
    expect(newId('r')).toMatch(/^r-[a-z0-9]{8}$/)
    expect(newId('r')).not.toBe(newId('r'))
  })
})

describe('Datum', () => {
  it('ISO-Woche', () => {
    expect(isoWeek(parseDate('2026-11-28'))).toEqual({ year: 2026, week: 48 })
    expect(isoWeek(parseDate('2027-01-01'))).toEqual({ year: 2026, week: 53 })
  })
  it('Montag der Woche', () => {
    expect(isoDate(mondayOf(parseDate('2026-11-28')))).toBe('2026-11-23')
    expect(isoDate(mondayOf(parseDate('2026-11-23')))).toBe('2026-11-23')
    expect(isoDate(mondayOf(parseDate('2026-11-29')))).toBe('2026-11-23')
  })
  it('Tage addieren über Monatsgrenzen', () => {
    expect(isoDate(addDays(parseDate('2026-11-30'), 1))).toBe('2026-12-01')
  })
  it('Wochenbeschriftung', () => {
    expect(weekLabel(parseDate('2026-11-23')).week).toBe('KW 48')
  })
})
