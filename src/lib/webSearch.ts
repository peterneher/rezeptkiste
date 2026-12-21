// Rezept im Web suchen: Die App öffnet nur die Suchseite einer Suchmaschine in einem neuen Fenster.
// In der installierten App zeigen Android (Chrome-Tab) und iPhone (Safari-Ansicht) fremde Seiten
// dabei über der App an; zurück kommt der Link per „Teilen“ (Android) oder Kopieren und Einfügen.
// Keine API, kein Schlüssel, kein Worker. Die gewählte Suchmaschine ist eine Geräte-Einstellung.

export const SEARCH_ENGINES = ['ecosia', 'duckduckgo', 'google', 'startpage', 'qwant'] as const
export type SearchEngine = (typeof SEARCH_ENGINES)[number]

export const ENGINE_NAMES: Record<SearchEngine, string> = {
  ecosia: 'Ecosia',
  duckduckgo: 'DuckDuckGo',
  google: 'Google',
  startpage: 'Startpage',
  qwant: 'Qwant',
}

const ENGINE_URLS: Record<SearchEngine, string> = {
  ecosia: 'https://www.ecosia.org/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  startpage: 'https://www.startpage.com/sp/search?query=',
  qwant: 'https://www.qwant.com/?q=',
}

export const SEARCH_ENGINE_KEY = 'rezeptkiste-search-engine'
const DEFAULT_ENGINE: SearchEngine = 'ecosia'

export function readSearchEngine(): SearchEngine {
  try {
    const v = globalThis.localStorage?.getItem(SEARCH_ENGINE_KEY)
    return SEARCH_ENGINES.includes(v as SearchEngine) ? (v as SearchEngine) : DEFAULT_ENGINE
  } catch {
    return DEFAULT_ENGINE
  }
}

export function saveSearchEngine(engine: SearchEngine) {
  try {
    globalThis.localStorage?.setItem(SEARCH_ENGINE_KEY, engine)
  } catch {
    // privater Modus o.ä.: gilt dann nur bis zum Schließen
  }
}

/**
 * Suchbegriff mit dem Wort „Rezept“ (bzw. „recipe“), damit Rezeptseiten oben landen –
 * außer es steht schon drin („Rezept für Linsensuppe“, „Rezepte mit Kürbis“).
 */
export function recipeQuery(query: string, recipeWord: string): string {
  const q = query.replace(/\s+/g, ' ').trim()
  if (!q) return ''
  return q.toLowerCase().includes(recipeWord.toLowerCase()) ? q : `${q} ${recipeWord}`
}

/** Adresse der Suchseite, leer ohne Suchbegriff */
export function searchUrl(engine: SearchEngine, query: string, recipeWord: string): string {
  const q = recipeQuery(query, recipeWord)
  return q ? ENGINE_URLS[engine] + encodeURIComponent(q) : ''
}
