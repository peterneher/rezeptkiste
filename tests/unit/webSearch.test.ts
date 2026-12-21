import { afterEach, describe, expect, it, vi } from 'vitest'
import { readSearchEngine, recipeQuery, saveSearchEngine, SEARCH_ENGINE_KEY, SEARCH_ENGINES, searchUrl } from '../../src/lib/webSearch.ts'

describe('recipeQuery', () => {
  it('hängt „Rezept“ an', () => {
    expect(recipeQuery('Linsencurry', 'Rezept')).toBe('Linsencurry Rezept')
    expect(recipeQuery('  Linsen   curry ', 'Rezept')).toBe('Linsen curry Rezept')
  })

  it('nicht doppelt, wenn es schon drinsteht', () => {
    expect(recipeQuery('Rezept für Linsensuppe', 'Rezept')).toBe('Rezept für Linsensuppe')
    expect(recipeQuery('rezepte mit Kürbis', 'Rezept')).toBe('rezepte mit Kürbis')
    expect(recipeQuery('lentil soup Recipe', 'recipe')).toBe('lentil soup Recipe')
  })

  it('leer bleibt leer', () => {
    expect(recipeQuery('   ', 'Rezept')).toBe('')
  })
})

describe('searchUrl', () => {
  it('kodiert den Suchbegriff für jede Suchmaschine', () => {
    for (const engine of SEARCH_ENGINES) {
      const url = new URL(searchUrl(engine, 'Käse & Lauch', 'Rezept'))
      expect(url.protocol).toBe('https:')
      expect([...url.searchParams.values()]).toContain('Käse & Lauch Rezept')
    }
  })

  it('Ecosia: Adresse der Suchseite', () => {
    expect(searchUrl('ecosia', 'Linsencurry', 'Rezept')).toBe('https://www.ecosia.org/search?q=Linsencurry%20Rezept')
  })

  it('ohne Suchbegriff keine Adresse', () => {
    expect(searchUrl('google', ' ', 'Rezept')).toBe('')
  })
})

describe('Suchmaschine merken', () => {
  afterEach(() => { vi.unstubAllGlobals() })

  const fakeStorage = (initial: Record<string, string> = {}) => {
    const data = { ...initial }
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data[k] ?? null,
      setItem: (k: string, v: string) => { data[k] = v },
    })
    return data
  }

  it('Standard ist Ecosia, unbekannte Werte auch', () => {
    fakeStorage()
    expect(readSearchEngine()).toBe('ecosia')
    fakeStorage({ [SEARCH_ENGINE_KEY]: 'altavista' })
    expect(readSearchEngine()).toBe('ecosia')
  })

  it('gespeicherte Wahl gilt', () => {
    const data = fakeStorage()
    saveSearchEngine('duckduckgo')
    expect(data[SEARCH_ENGINE_KEY]).toBe('duckduckgo')
    expect(readSearchEngine()).toBe('duckduckgo')
  })

  it('ohne Speicher (privater Modus): kein Fehler', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('nope') },
      setItem: () => { throw new Error('nope') },
    })
    expect(readSearchEngine()).toBe('ecosia')
    expect(() => saveSearchEngine('google')).not.toThrow()
  })
})
