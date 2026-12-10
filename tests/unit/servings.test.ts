import { describe, expect, it } from 'vitest'
import { rememberServings, servingsFor } from '../../src/lib/servings.ts'

const recipe = { servings: { amount: 2, unit: 'Portionen' } }

describe('servingsFor', () => {
  it('ohne gemerkte Portionen die des Rezepts', () => {
    expect(servingsFor('r-neu', recipe)).toBe(2)
  })

  it('gemerkte Portionen gehen vor', () => {
    rememberServings('r-gemerkt', 6)
    expect(servingsFor('r-gemerkt', recipe)).toBe(6)
    rememberServings('r-gemerkt', 3)
    expect(servingsFor('r-gemerkt', recipe)).toBe(3)
    // pro Rezept getrennt
    expect(servingsFor('r-anderes', recipe)).toBe(2)
  })

  it('ohne Rezept: gemerkt oder 4', () => {
    expect(servingsFor('r-fehlt', undefined)).toBe(4)
    rememberServings('r-weg', 5)
    expect(servingsFor('r-weg', undefined)).toBe(5)
  })
})
