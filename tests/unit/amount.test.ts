import { describe, expect, it } from 'vitest'
import { AMOUNT_PATTERN, amountInText, FRACTION_CLASS, FRACTIONS, parseAmount } from '../../src/lib/amount.ts'

describe('parseAmount', () => {
  it.each([
    ['200', 200], ['1,5', 1.5], ['1.5', 1.5], ['½', 0.5], ['1½', 1.5], ['1 ½', 1.5],
    ['3/4', 0.75], ['1 1/2', 1.5], [' 2 ', 2],
  ])('%s -> %d', (t, n) => expect(parseAmount(t)).toBeCloseTo(n))

  it('leer bedeutet „ohne Menge“', () => expect(parseAmount('  ')).toBeNull())

  it.each(['etwas', '2-3', '1/0', '12/4x', '1,2,3'])('„%s“ ist ungültig', (t) => expect(parseAmount(t)).toBeUndefined())

  it('„12/4“ ist 3, nicht 1 + 2/4', () => expect(parseAmount('12/4')).toBe(3))
})

describe('Bruchzeichen', () => {
  it('jedes Zeichen der Tabelle wird gelesen, auch hinter einer ganzen Zahl', () => {
    for (const [glyph, value] of Object.entries(FRACTIONS)) {
      expect(parseAmount(glyph)).toBeCloseTo(value)
      expect(parseAmount(`2 ${glyph}`)).toBeCloseTo(2 + value)
    }
    expect(parseAmount('⅛')).toBe(0.125)
  })
  it('die Zeichenklasse passt auf genau diese Zeichen', () => {
    const re = new RegExp(`^${FRACTION_CLASS}$`)
    for (const glyph of Object.keys(FRACTIONS)) expect(re.test(glyph)).toBe(true)
    expect(re.test('/')).toBe(false)
    expect(re.test('1')).toBe(false)
  })
})

describe('AMOUNT_PATTERN', () => {
  const whole = new RegExp(`^${AMOUNT_PATTERN}$`)
  const found = (text: string) => new RegExp(AMOUNT_PATTERN).exec(text)?.[0]

  it('findet Mengen im Text, die parseAmount liest', () => {
    for (const [text, n] of [['1 1/2', 1.5], ['3/4', 0.75], ['1,5', 1.5], ['1.5', 1.5], ['1 ½', 1.5], ['1½', 1.5], ['½', 0.5], ['200', 200]] as const) {
      expect(whole.test(text)).toBe(true)
      expect(parseAmount(text)).toBeCloseTo(n)
    }
    expect(found('etwa 1 1/2 Tassen')).toBe('1 1/2')
    expect(found('¾ Liter')).toBe('¾')
  })
  it('ist eine Gruppe: dahinter angehängte Teile gelten für jede Form', () => {
    expect(new RegExp(`^${AMOUNT_PATTERN}x$`).test('3/4x')).toBe(true)
    expect(new RegExp(`^${AMOUNT_PATTERN}x$`).test('3/4')).toBe(false)
  })
  it('Dezimalzahl mit Bruchzeichen: im Formular ungültig, in fremdem Text zusammengezählt', () => {
    expect(whole.test('1,5 ½')).toBe(true)
    expect(parseAmount('1,5 ½')).toBeUndefined()
    expect(parseAmount('1,5½')).toBeUndefined()
    expect(amountInText('1,5 ½')).toBe(2)
    expect(amountInText('1.5½')).toBe(2)
  })
})

describe('amountInText', () => {
  it('liest sonst dasselbe wie parseAmount', () => {
    for (const text of ['200', '1,5', '½', '1 ½', '3/4', '1 1/2']) expect(amountInText(text)).toBe(parseAmount(text))
    expect(amountInText('etwas')).toBeUndefined()
    expect(amountInText('')).toBeUndefined()
  })
})
