// Farbthema und Hell/Dunkel – eine Geräte-Einstellung, daher in localStorage statt IndexedDB:
// Das Startskript in index.html liest sie synchron vor dem ersten Zeichnen (kein Aufblitzen).
import { useSyncExternalStore } from 'react'

export const PALETTES = [
  { id: 'terracotta', name: 'Terrakotta' },
  { id: 'basil', name: 'Basilikum' },
  { id: 'mint', name: 'Minze' },
  { id: 'lemon', name: 'Zitrone' },
  { id: 'raspberry', name: 'Himbeere' },
  { id: 'blueberry', name: 'Blaubeere' },
] as const

export type PaletteId = (typeof PALETTES)[number]['id']
export type Scheme = 'auto' | 'light' | 'dark'

export interface Theme {
  palette: PaletteId
  scheme: Scheme
}

/** muss zum Startskript in index.html passen */
export const THEME_KEY = 'rezeptkiste-theme'
const DEFAULT: Theme = { palette: 'terracotta', scheme: 'auto' }
const darkQuery = matchMedia('(prefers-color-scheme: dark)')

function read(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(THEME_KEY) ?? '{}') as Partial<Theme>
    return {
      palette: PALETTES.some((p) => p.id === t.palette) ? t.palette! : DEFAULT.palette,
      scheme: t.scheme === 'light' || t.scheme === 'dark' ? t.scheme : 'auto',
    }
  } catch {
    return DEFAULT
  }
}

let theme = read()
const listeners = new Set<() => void>()

export const resolvedScheme = (t: Theme = theme): 'light' | 'dark' =>
  t.scheme === 'auto' ? (darkQuery.matches ? 'dark' : 'light') : t.scheme

function apply() {
  const root = document.documentElement
  root.dataset.palette = theme.palette
  root.dataset.scheme = resolvedScheme()
  // App-Icon passend zum Thema (Dateien aus scripts/make-icons.mjs). iOS übernimmt das
  // apple-touch-icon beim „Zum Home-Bildschirm“, Android/Desktop das Manifest beim Installieren.
  const base = import.meta.env.BASE_URL
  const name = `${theme.palette}-${root.dataset.scheme}`
  const link = (rel: string, href: string) => document.querySelector(`link[rel="${rel}"]`)?.setAttribute('href', href)
  link('icon', `${base}icons/${name}.svg`)
  link('apple-touch-icon', `${base}icons/${name}-180.png`)
  link('manifest', `${base}manifest-${name}.webmanifest`) // nur im Build vorhanden (vite-plugin-pwa)
  // Statusleiste/Fensterrahmen an den Seitenhintergrund anpassen –
  // einen Frame später, damit das Stylesheet sicher geladen ist
  requestAnimationFrame(() => {
    const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
    if (!bg) return
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.removeAttribute('media')
      m.setAttribute('content', bg)
    })
  })
}

export function setTheme(patch: Partial<Theme>) {
  theme = { ...theme, ...patch }
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(theme))
  } catch {
    // privater Modus o.ä.: gilt dann nur für diese Sitzung
  }
  apply()
  listeners.forEach((l) => l())
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => theme,
  )
}

darkQuery.addEventListener('change', () => theme.scheme === 'auto' && apply())
apply()
