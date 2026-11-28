import { describe, expect, it } from 'vitest'
import { formatAmount, scaleFactor } from '../../src/lib/scale.ts'
import type { Ingredient } from '../../src/lib/model.ts'

const fmt = (ing: Ingredient, factor = 1) => {
  const a = formatAmount(ing, factor)
  return `${a.amount} ${a.unit}`.trim()
}

describe('scaleFactor', () => {
  it('berechnet das Verhältnis von Ziel zu Basis', () => {
    expect(scaleFactor(4, 8)).toBe(2)
    expect(scaleFactor(12, 6)).toBe(0.5)
  })
  it('liefert 1 bei ungültiger Basis', () => {
    expect(scaleFactor(0, 4)).toBe(1)
  })
})

describe('formatAmount', () => {
  it('lässt Zutaten ohne Menge unverändert', () => {
    expect(fmt({ unit: 'n.B.', name: 'Salz' }, 3)).toBe('n.B.')
  })

  it('rundet Gramm küchentauglich', () => {
    expect(fmt({ amount: 70, unit: 'g', name: 'Mandeln' }, 0.5)).toBe('35 g')
    expect(fmt({ amount: 500, unit: 'g', name: 'Mehl' }, 13 / 12)).toBe('540 g')
    expect(fmt({ amount: 0.5, unit: 'g', name: 'Hefe' }, 1)).toBe('0,5 g')
  })

  it('wechselt ab 1000 g auf kg und ab 1000 ml auf l', () => {
    expect(fmt({ amount: 500, unit: 'g', name: 'Mehl' }, 3)).toBe('1,5 kg')
    expect(fmt({ amount: 250, unit: 'ml', name: 'Milch' }, 4)).toBe('1 l')
  })

  it('wechselt unter 1 kg/l auf g/ml', () => {
    expect(fmt({ amount: 1.5, unit: 'kg', name: 'Braten' }, 0.5)).toBe('750 g')
    expect(fmt({ amount: 1, unit: 'l', name: 'Brühe' }, 0.5)).toBe('500 ml')
  })

  it('zeigt Löffel und Stück als Brüche', () => {
    expect(fmt({ amount: 0.5, unit: 'TL', name: 'Salz' }, 0.5)).toBe('¼ TL')
    expect(fmt({ amount: 2, unit: 'EL', name: 'Öl' }, 0.75)).toBe('1 ½ EL')
    expect(fmt({ amount: 1, unit: 'Würfel', name: 'Hefe' }, 1.5)).toBe('1 ½ Würfel')
  })

  it('rundet krumme Stückzahlen statt „1,1 Ei“ zu zeigen', () => {
    expect(fmt({ amount: 1, name: 'Ei' }, 13 / 12)).toBe('1')
    expect(fmt({ amount: 1, unit: 'Prise', name: 'Salz' }, 13 / 12)).toBe('1 Prise')
    expect(fmt({ amount: 4, name: 'Tomaten' }, 1.5)).toBe('6')
  })

  it('zeigt sehr kleine Stückmengen mindestens als ¼', () => {
    expect(fmt({ amount: 1, name: 'Limette' }, 0.1)).toBe('¼')
  })
})
