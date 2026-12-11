import { describe, expect, it } from 'vitest'
import { newId, slugify } from '../../src/lib/model.ts'
import {
  addDays, dayLabel, dayMonth, isoDate, isoWeek, mondayOf, parseDate, weekDays, weekdayLong, weekdayShort, weekLabel,
} from '../../src/lib/dates.ts'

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

describe('Wochentage', () => {
  it('Montag und sieben Tage, relativ zur aktuellen Woche', () => {
    const now = parseDate('2026-12-03') // Donnerstag
    const { monday, days } = weekDays(0, now)
    expect(isoDate(monday)).toBe('2026-11-30')
    expect(days.map(isoDate)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06'])
    expect(isoDate(weekDays(1, now).monday)).toBe('2026-12-07')
    expect(isoDate(weekDays(-1, now).days[6])).toBe('2026-11-29')
  })
  it('ohne Datum: ab heute', () => {
    expect(isoDate(weekDays(0).monday)).toBe(isoDate(mondayOf(new Date())))
  })
})

describe('Tagesbeschriftung', () => {
  it('Wochentag und Datum, lang oder kurz', () => {
    const d = parseDate('2026-11-30')
    expect(dayLabel(d)).toBe(`${weekdayLong(d)}, ${dayMonth(d)}`)
    expect(dayLabel(d, 'short')).toBe(`${weekdayShort(d)}, ${dayMonth(d)}`)
    expect(dayLabel(d)).toBe('Montag, 30. Nov.')
  })
})
