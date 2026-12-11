import { describe, expect, it } from 'vitest'
import { findDurations, formatClock, splitDurations } from '../../src/lib/durations.ts'

const secs = (text: string) => findDurations(text).map((d) => d.seconds)
const texts = (text: string) => findDurations(text).map((d) => d.text)

describe('findDurations', () => {
  it('erkennt Minuten, Stunden und Sekunden', () => {
    expect(secs('Linsen zugeben und 20 Minuten köcheln.')).toEqual([1200])
    expect(secs('Teig 2 Stunden gehen lassen.')).toEqual([7200])
    expect(secs('30 Sekunden rühren')).toEqual([30])
    expect(secs('1 Minute ruhen lassen')).toEqual([60])
    expect(secs('Bake for 25 minutes.')).toEqual([1500])
    expect(secs('Simmer for 1 hour.')).toEqual([3600])
  })

  it('erkennt Abkürzungen', () => {
    expect(texts('10 Min. backen')).toEqual(['10 Min.'])
    expect(secs('ca. 1 Std. ruhen')).toEqual([3600])
    expect(secs('2 h schmoren, dann 15min offen')).toEqual([7200, 900])
    expect(secs('45 Sek. pürieren')).toEqual([45])
    expect(secs('cook 3 mins, rest 2 hrs')).toEqual([180, 7200])
  })

  it('Dezimalzahlen und Brüche', () => {
    expect(secs('1,5 Stunden')).toEqual([5400])
    expect(secs('1.5 hours')).toEqual([5400])
    expect(secs('½ Stunde')).toEqual([1800])
    expect(secs('1 ½ Stunden')).toEqual([5400])
    expect(secs('1 1/2 Stunden')).toEqual([5400])
    expect(secs('3/4 Stunde')).toEqual([2700])
    expect(secs('⅛ Stunde')).toEqual([450])
    expect(secs('1,5 ½ Stunden')).toEqual([7200])
  })

  it('Zahlwörter', () => {
    expect(secs('eine Stunde ziehen lassen')).toEqual([3600])
    expect(secs('nach zwei Minuten wenden')).toEqual([120])
    expect(secs('fünfzehn Minuten')).toEqual([900])
    expect(secs('eine halbe Stunde')).toEqual([1800])
    expect(secs('nach einer halben Stunde')).toEqual([1800])
    expect(secs('eine Viertelstunde')).toEqual([900])
    expect(secs('eine Dreiviertelstunde')).toEqual([2700])
    expect(secs('anderthalb Stunden')).toEqual([5400])
    expect(secs('rest for an hour')).toEqual([3600])
    expect(secs('half an hour')).toEqual([1800])
    expect(secs('ten minutes')).toEqual([600])
  })

  it('Spannen: der kleinere Wert', () => {
    expect(secs('5–7 Minuten')).toEqual([300])
    expect(secs('20-25 Min.')).toEqual([1200])
    expect(secs('10 bis 12 Minuten')).toEqual([600])
    expect(secs('ein bis zwei Stunden')).toEqual([3600])
    expect(secs('8 to 10 minutes')).toEqual([480])
    expect(texts('5 – 7 Minuten garen')).toEqual(['5 – 7 Minuten'])
  })

  it('fasst „1 Std. 30 Min.“ zusammen', () => {
    expect(findDurations('1 Std. 30 Min. backen')).toEqual([{ start: 0, end: 14, text: '1 Std. 30 Min.', seconds: 5400 }])
    expect(secs('1 Stunde und 20 Minuten')).toEqual([4800])
    expect(secs('1 hour, 15 minutes')).toEqual([4500])
    // aber nicht zwei getrennte Angaben
    expect(secs('20 Minuten backen, dann 10 Minuten ruhen')).toEqual([1200, 600])
    expect(secs('10 Minuten und 2 Stunden')).toEqual([600, 7200])
  })

  it('ignoriert alles ohne Zeiteinheit', () => {
    expect(findDurations('Brötchen formen und bei 200 °C backen.')).toEqual([])
    expect(findDurations('ein paar Minuten warten')).toEqual([])
    expect(findDurations('Teig über Nacht reifen lassen.')).toEqual([])
    expect(findDurations('2 EL Öl erhitzen')).toEqual([])
    expect(findDurations('Minute für Minute')).toEqual([])
    expect(findDurations('mindestens 0 Minuten')).toEqual([])
    expect(findDurations('Ahornsirup und Mehl')).toEqual([])
  })

  it('erkennt keine Zahlen mitten in Wörtern oder Zahlen', () => {
    expect(findDurations('Typ405 min')).toEqual([])
    expect(texts('Ofen 1,5 Stunden')).toEqual(['1,5 Stunden'])
    expect(findDurations('Schritt5h')).toEqual([])
  })

  it('verwirft unplausibel lange Dauern', () => {
    expect(findDurations('3 Tage marinieren, 100 Stunden')).toEqual([])
  })

  it('liefert die Position im Text', () => {
    const text = 'Brötchen formen und 20 Minuten bei 200 °C backen.'
    const [d] = findDurations(text)
    expect(text.slice(d.start, d.end)).toBe('20 Minuten')
  })
})

describe('splitDurations', () => {
  it('zerlegt den Text in Text und Zeitangaben', () => {
    const parts = splitDurations('Teig 2 Stunden gehen lassen, dann 10 Min. backen')
    expect(parts.map((p) => (typeof p === 'string' ? p : `[${p.text}]`)).join('')).toBe('Teig [2 Stunden] gehen lassen, dann [10 Min.] backen')
    expect(splitDurations('ohne Zeit')).toEqual(['ohne Zeit'])
  })
})

describe('formatClock', () => {
  it('Minuten:Sekunden, ab einer Stunde mit Stunden', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(59_001)).toBe('1:00')
    expect(formatClock(9 * 60_000 + 5_000)).toBe('9:05')
    expect(formatClock(3_723_000)).toBe('1:02:03')
    expect(formatClock(-500)).toBe('0:00')
  })
})
