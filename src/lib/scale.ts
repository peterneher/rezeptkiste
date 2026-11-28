import type { Ingredient } from './model.ts'
import { locale } from './i18n.ts'

const FRACTIONS: [number, string][] = [
  [1 / 4, '¼'], [1 / 3, '⅓'], [1 / 2, '½'], [2 / 3, '⅔'], [3 / 4, '¾'],
]

/** Einheiten, bei denen Brüche (½, ¼) natürlicher sind als Dezimalzahlen */
const FRACTION_UNITS = new Set([
  '', 'el', 'tl', 'tasse', 'tasse(n)', 'tassen', 'prise', 'prise(n)', 'msp', 'bund', 'dose', 'dosen',
  'pkt.', 'pck.', 'würfel', 'zehe', 'zehen', 'zehe(n)', 'stück', 'stück(e)', 'becher', 'glas', 'gläser',
  'scheibe', 'scheiben', 'stange(n)', 'stiel(e)', 'zweige', 'blätter', 'handvoll', 'kugel(n)', 'tafel', 'beutel', 'flasche',
])

const num = (n: number, digits: number) =>
  n.toLocaleString(locale(),{ maximumFractionDigits: digits, minimumFractionDigits: 0 })

function asFraction(n: number): string | null {
  const whole = Math.floor(n)
  const rest = n - whole
  if (rest < 0.06) return whole > 0 ? String(whole) : null
  if (rest > 0.94) return String(whole + 1)
  for (const [v, s] of FRACTIONS) {
    if (Math.abs(rest - v) < 0.06) return whole > 0 ? `${whole} ${s}` : s
  }
  return null
}

/** Rundet auf "küchentaugliche" Werte */
function roundMetric(n: number) {
  if (n >= 500) return Math.round(n / 10) * 10
  if (n >= 100) return Math.round(n / 5) * 5
  if (n >= 10) return Math.round(n)
  return Math.round(n * 10) / 10
}

export interface ScaledAmount {
  amount: string
  unit: string
}

export function formatAmount(ing: Ingredient, factor: number): ScaledAmount {
  const unit = ing.unit ?? ''
  if (ing.amount == null) return { amount: '', unit }
  let n = ing.amount * factor
  let u = unit
  const lu = unit.toLowerCase()

  if (lu === 'g' || lu === 'ml') {
    n = roundMetric(n)
    if (n >= 1000) return { amount: num(n / 1000, 2), unit: lu === 'g' ? 'kg' : 'l' }
    return { amount: num(n, 1), unit: u }
  }
  if (lu === 'kg' || lu === 'l') {
    if (n < 1) return { amount: num(roundMetric(n * 1000), 0), unit: lu === 'kg' ? 'g' : 'ml' }
    return { amount: num(Math.round(n * 100) / 100, 2), unit: u }
  }
  if (FRACTION_UNITS.has(lu)) {
    // Stück, Löffel & Co.: auf ¼ (klein), ½ (mittel) oder ganze Zahlen runden
    const step = n < 1 ? 0.25 : n < 5 ? 0.5 : 1
    const r = Math.max(0.25, Math.round(n / step) * step)
    const f = asFraction(r)
    if (f) return { amount: f, unit: u }
  }
  return { amount: num(n < 10 ? Math.round(n * 10) / 10 : Math.round(n), 1), unit: u }
}

export function scaleFactor(base: number, target: number) {
  return base > 0 ? target / base : 1
}
