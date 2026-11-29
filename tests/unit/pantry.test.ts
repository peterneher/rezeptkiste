import { describe, expect, it } from 'vitest'
import { cleanPantry, defaultPantry, isPantry, pantryOf, splitPantry } from '../../src/lib/pantry.ts'
import { pantryToText, parsePantry } from '../../src/lib/sync/files.ts'
import { mergeSet } from '../../src/lib/sync/merge.ts'

const LIST = ['Wasser', 'Salz', 'Pfeffer', 'Öl']

describe('isPantry', () => {
  it('erkennt Einträge ohne Rücksicht auf Groß/Klein und Leerzeichen', () => {
    expect(isPantry('Wasser', LIST)).toBe(true)
    expect(isPantry('  salz ', LIST)).toBe(true)
    expect(isPantry('ÖL', LIST)).toBe(true)
  })

  it('ignoriert Beiwörter wie „heißes“ oder „frisch gemahlener schwarzer“', () => {
    expect(isPantry('heißes Wasser', LIST)).toBe(true)
    expect(isPantry('lauwarmes Wasser', LIST)).toBe(true)
    expect(isPantry('frisch gemahlener schwarzer Pfeffer', LIST)).toBe(true)
    expect(isPantry('Pfeffer (schwarz)', LIST)).toBe(true)
    expect(isPantry('Öl zum Braten', LIST)).toBe(true)
  })

  it('mehrere Vorratszutaten in einer Zeile', () => {
    expect(isPantry('Salz und Pfeffer', LIST)).toBe(true)
    expect(isPantry('Salz, Pfeffer', LIST)).toBe(true)
    expect(isPantry('Salz und Zucker', LIST)).toBe(false) // Zucker steht nicht in der Liste
  })

  it('zusammengesetzte Wörter und andere Zutaten zählen nicht', () => {
    expect(isPantry('Mineralwasser', LIST)).toBe(false)
    expect(isPantry('Kokoswasser', LIST)).toBe(false)
    expect(isPantry('Olivenöl', LIST)).toBe(false)
    expect(isPantry('Wassermelone', LIST)).toBe(false)
    expect(isPantry('Pfefferminze', LIST)).toBe(false)
    expect(isPantry('Mehl', LIST)).toBe(false)
  })

  it('nur Beiwörter oder leer ist keine Vorratszutat', () => {
    expect(isPantry('etwas', LIST)).toBe(false)
    expect(isPantry('', LIST)).toBe(false)
    expect(isPantry('Wasser', [])).toBe(false)
  })

  it('Einträge mit Beiwort in der Liste passen auch ohne', () => {
    expect(isPantry('frisch gemahlener schwarzer Pfeffer', ['Schwarzer Pfeffer'])).toBe(true)
    expect(isPantry('Schwarzer Pfeffer', ['Schwarzer Pfeffer'])).toBe(true)
  })
})

describe('splitPantry', () => {
  it('teilt in Einkaufen und Übersprungen, nennt Übersprungenes nur einmal', () => {
    const items = [
      { name: 'Mehl', amount: 500, unit: 'g' },
      { name: 'Wasser', amount: 300, unit: 'ml' },
      { name: 'Salz' },
      { name: 'wasser', amount: 50, unit: 'ml' },
    ]
    const { buy, skipped } = splitPantry(items, LIST)
    expect(buy.map((i) => i.name)).toEqual(['Mehl'])
    expect(skipped).toEqual(['Wasser', 'Salz'])
  })
})

describe('Standardliste', () => {
  it('gilt, solange die Sammlung keine eigene Liste hat', () => {
    expect(pantryOf({})).toEqual(defaultPantry())
    expect(defaultPantry()).toContain('Wasser')
    expect(pantryOf({ pantry: [] })).toEqual([])
    expect(pantryOf({ pantry: ['Essig'] })).toEqual(['Essig'])
  })
})

describe('cleanPantry', () => {
  it('trimmt, entfernt Leeres und Doppelte', () => {
    expect(cleanPantry([' Salz ', '', 'salz', 'Olivenöl ', '  '])).toEqual(['Salz', 'Olivenöl'])
  })
})

describe('pantry.yaml', () => {
  it('schreibt und liest die Liste', () => {
    const text = pantryToText(['Wasser', 'Salz', 'Öl'])
    expect(text).toBe('pantry:\n  - Wasser\n  - Salz\n  - Öl\n')
    expect(parsePantry(text)).toEqual(['Wasser', 'Salz', 'Öl'])
  })

  it('leere Liste bleibt eine (gewollt leere) Liste', () => {
    expect(pantryToText([])).toBe('pantry: []\n')
    expect(parsePantry('pantry: []\n')).toEqual([])
  })

  it('liest Unpassendes robust', () => {
    expect(parsePantry('pantry: Salz\n')).toEqual([])
    expect(parsePantry('- Salz\n')).toEqual([])
    expect(parsePantry('pantry: [Salz, salz, "", 42, { a: 1 }]\n')).toEqual(['Salz', '42'])
  })
})

describe('mergeSet', () => {
  it('übernimmt Hinzufügen und Entfernen beider Seiten', () => {
    const base = ['Wasser', 'Salz', 'Pfeffer']
    const local = ['Wasser', 'Salz', 'Pfeffer', 'Olivenöl'] // Olivenöl dazu
    const remote = ['Wasser', 'Pfeffer', 'Essig'] // Salz weg, Essig dazu
    expect(mergeSet(base, local, remote)).toEqual(['Wasser', 'Pfeffer', 'Essig', 'Olivenöl'])
  })

  it('ohne gemeinsame Basis: Vereinigung ohne Doppelte', () => {
    expect(mergeSet([], ['Salz', 'Öl'], ['salz', 'Zucker'])).toEqual(['salz', 'Zucker', 'Öl'])
  })
})
