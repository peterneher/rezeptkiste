// Datumshelfer (lokale Zeit, Wochen beginnen am Montag)
import { locale, t } from './i18n.ts'

export function isoDate(d: Date) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseDate(s: string) {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function mondayOf(d: Date) {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  r.setDate(r.getDate() - ((r.getDay() + 6) % 7))
  return r
}

export function addDays(d: Date, n: number) {
  const r = new Date(d)
  r.setDate(r.getDate() + n)
  return r
}

export function isoWeek(d: Date) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  const day = t.getUTCDay() || 7
  t.setUTCDate(t.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1))
  return { year: t.getUTCFullYear(), week: Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7) }
}

/** Montag und die sieben Tage einer Woche; offset in Wochen ab der aktuellen (0 = diese Woche) */
export function weekDays(offset: number, now = new Date()): { monday: Date; days: Date[] } {
  const monday = addDays(mondayOf(now), offset * 7)
  return { monday, days: Array.from({ length: 7 }, (_, i) => addDays(monday, i)) }
}

export const weekdayLong = (d: Date) => d.toLocaleDateString(locale(), { weekday: 'long' })
export const weekdayShort = (d: Date) => d.toLocaleDateString(locale(), { weekday: 'short' })
export const dayMonth = (d: Date) => d.toLocaleDateString(locale(), { day: 'numeric', month: 'short' })

/** „Montag, 30. Nov.“ bzw. mit weekday 'short' „Mo., 30. Nov.“ */
export const dayLabel = (d: Date, weekday: 'long' | 'short' = 'long') =>
  `${weekday === 'long' ? weekdayLong(d) : weekdayShort(d)}, ${dayMonth(d)}`

export function weekLabel(monday: Date) {
  const sunday = addDays(monday, 6)
  const { week } = isoWeek(monday)
  const sameMonth = monday.getMonth() === sunday.getMonth()
  // gleicher Monat: „23. – 29. Nov.“ bzw. „23 – 29 Nov“
  const from = sameMonth ? monday.toLocaleDateString(locale(), { day: 'numeric' }) : dayMonth(monday)
  return { week: t().dates.week(week), range: `${from} – ${dayMonth(sunday)}` }
}
