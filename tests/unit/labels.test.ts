import { describe, expect, it } from 'vitest'
import {
  ALLERGEN_LABELS, allergenLabel, DEFAULT_MEAL, DIET_LABELS, dietLabel, MEALS, mealOrder, recipeEmoji,
} from '../../src/lib/labels.ts'

describe('Beschriftungen', () => {
  it('Ernährung und Allergene: Symbol und Name', () => {
    expect(dietLabel('vegan')).toBe('🌱 Vegan')
    expect(dietLabel('vegetarian')).toBe(`${DIET_LABELS.vegetarian.icon} ${DIET_LABELS.vegetarian.name}`)
    expect(allergenLabel('peanuts')).toBe('🥜 Erdnüsse')
    expect(allergenLabel('milk')).toBe(`${ALLERGEN_LABELS.milk.icon} ${ALLERGEN_LABELS.milk.name}`)
  })
})

describe('Mahlzeiten', () => {
  it('Reihenfolge wie MEALS, unbekannte zuletzt', () => {
    expect(MEALS.map(mealOrder)).toEqual([0, 1, 2, 3])
    expect(mealOrder('Brunch')).toBeGreaterThan(mealOrder('Snack'))
    const sorted = ['Snack', 'Brunch', 'Frühstück', 'Abendessen'].sort((a, b) => mealOrder(a) - mealOrder(b))
    expect(sorted).toEqual(['Frühstück', 'Abendessen', 'Snack', 'Brunch'])
  })
  it('vorausgewählt ist das Abendessen', () => {
    expect(DEFAULT_MEAL).toBe('Abendessen')
    expect(MEALS).toContain(DEFAULT_MEAL)
  })
})

describe('recipeEmoji', () => {
  it('erstes passendes Stichwort aus Tags, Kategorie oder Name', () => {
    expect(recipeEmoji({ tags: [], name: 'Pizza Margherita' })).toBe('🍕')
    expect(recipeEmoji({ tags: ['Suppe'], name: 'Omas Beste' })).toBe('🍲')
    expect(recipeEmoji({ tags: [], category: 'Backen', name: 'Schokokuchen' })).toBe('🍰')
    expect(recipeEmoji({ tags: [], name: 'Rührei' })).toBe('🍳')
    expect(recipeEmoji({ tags: [], name: 'Etwas' })).toBe('🍽️')
  })
  it('liefert bei wiederholten Aufrufen dasselbe', () => {
    const r = { tags: ['vegan'], name: 'Bowl' }
    expect(recipeEmoji(r)).toBe(recipeEmoji(r))
  })
})
