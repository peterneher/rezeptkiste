// Datumshelfer (lokale Zeit, Wochen beginnen am Montag)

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

export const weekdayLong = (d: Date) => d.toLocaleDateString('de-DE', { weekday: 'long' })
export const weekdayShort = (d: Date) => d.toLocaleDateString('de-DE', { weekday: 'short' })
export const dayMonth = (d: Date) => d.toLocaleDateString('de-DE', { day: 'numeric', month: 'short' })

export function weekLabel(monday: Date) {
  const sunday = addDays(monday, 6)
  const { week } = isoWeek(monday)
  const sameMonth = monday.getMonth() === sunday.getMonth()
  const from = sameMonth ? `${monday.getDate()}.` : dayMonth(monday)
  return { week: `KW ${week}`, range: `${from} – ${dayMonth(sunday)}` }
}
