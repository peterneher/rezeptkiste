import { afterEach, describe, expect, it, vi } from 'vitest'
import { canCookSection, cookPath, cookSteps, forgetStep, lastCookPath, rememberedStep, rememberStep, sectionFromRoute } from '../../src/lib/cook.ts'

const recipe = {
  steps: [
    { title: 'Braten', steps: ['anbraten', 'schmoren'] },
    { title: 'Soße', steps: ['reduzieren', 'binden'] },
    { title: '', steps: ['anrichten'] },
    { title: 'Leer', steps: [] },
  ],
}

afterEach(() => vi.useRealTimers())

describe('cookSteps', () => {
  it('ganzes Rezept: alle Schritte durchgezählt', () => {
    expect(cookSteps(recipe).map((s) => [s.index, s.title, s.text])).toEqual([
      [0, 'Braten', 'anbraten'], [1, 'Braten', 'schmoren'], [2, 'Soße', 'reduzieren'], [3, 'Soße', 'binden'], [4, '', 'anrichten'],
    ])
  })

  it('ein Abschnitt behält die Nummern des Rezepts', () => {
    expect(cookSteps(recipe, 1).map((s) => [s.index, s.text])).toEqual([[2, 'reduzieren'], [3, 'binden']])
    expect(cookSteps(recipe, 9)).toEqual([])
  })
})

describe('canCookSection', () => {
  it('nur Abschnitte mit Überschrift und Schritten', () => {
    expect([0, 1, 2, 3, 4].map((i) => canCookSection(recipe, i))).toEqual([true, true, false, false, false])
  })

  it('nicht, wenn der Abschnitt schon das ganze Rezept ist', () => {
    expect(canCookSection({ steps: [{ title: 'Teig', steps: ['kneten'] }, { title: 'Leer', steps: [] }] }, 0)).toBe(false)
  })
})

describe('Adresse', () => {
  it('mit und ohne Abschnitt', () => {
    expect(cookPath('r1')).toBe('/r/r1/kochen')
    expect(cookPath('r1', 0)).toBe('/r/r1/kochen/0')
    expect(sectionFromRoute('0')).toBe(0)
    expect(sectionFromRoute(undefined)).toBeUndefined()
    expect(sectionFromRoute('x')).toBeUndefined()
  })
})

describe('gemerkter Schritt', () => {
  it('je Abschnitt getrennt, zuletzt benutzter zuerst', () => {
    expect(lastCookPath('a')).toBe('/r/a/kochen')
    rememberStep('a', 0, 1)
    rememberStep('a', 1, 2)
    expect([rememberedStep('a', 0), rememberedStep('a', 1), rememberedStep('a', undefined)]).toEqual([1, 2, 0])
    expect(lastCookPath('a')).toBe('/r/a/kochen/1')
    rememberStep('a', 0, 0)
    expect(lastCookPath('a')).toBe('/r/a/kochen/0')
    forgetStep('a', 0)
    expect(lastCookPath('a')).toBe('/r/a/kochen/1')
  })

  it('gilt nur einige Stunden', () => {
    vi.useFakeTimers()
    rememberStep('b', 1, 2)
    vi.advanceTimersByTime(5 * 3600_000)
    expect(rememberedStep('b', 1)).toBe(0)
    expect(lastCookPath('b')).toBe('/r/b/kochen')
  })
})
