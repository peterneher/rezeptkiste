// „Immer im Haus“: Zutaten, die man normalerweise vorrätig hat (Wasser, Salz, Pfeffer …).
// Sie werden beim Einkaufen aller Zutaten eines Rezepts oder einer Woche übersprungen.
// Die Liste gehört zur Sammlung (pantry.yaml); solange sie nie bearbeitet wurde, gilt die Standardliste.
import type { NewShoppingItem } from './shop.ts'
import { norm } from './shop.ts'
import { t } from './i18n.ts'

export const defaultPantry = (): string[] => [...t().pantry.defaults]

/** Vorratsliste einer Sammlung (nie bearbeitet -> Standardliste) */
export const pantryOf = (d: { pantry?: string[] }) => d.pantry ?? defaultPantry()

/** Beiwörter, die an der Zutat nichts ändern: „heißes Wasser“, „frisch gemahlener schwarzer Pfeffer“ */
const FILLER = new Set([
  'etwas', 'wenig', 'ein', 'eine', 'prise', 'schuss', 'nach', 'belieben', 'geschmack', 'evtl', 'evtl.', 'ggf', 'ggf.',
  'heiß', 'heiss', 'heißes', 'heisses', 'warm', 'warmes', 'lauwarm', 'lauwarmes', 'kalt', 'kaltes', 'eiskalt', 'eiskaltes',
  'kochend', 'kochendes', 'frisch', 'frisches', 'frischer', 'gemahlen', 'gemahlener', 'schwarz', 'schwarzer',
  'weiß', 'weißer', 'grob', 'grober', 'fein', 'feiner', 'neutral', 'neutrales', 'aus', 'der', 'mühle', 'zum', 'braten',
  'some', 'a', 'pinch', 'of', 'to', 'taste', 'hot', 'cold', 'lukewarm', 'boiling', 'fresh', 'freshly', 'ground',
  'black', 'white', 'coarse', 'fine', 'for', 'frying',
])
/** trennen mehrere Zutaten in einer Zeile: „Salz und Pfeffer“ */
const JOINERS = new Set(['und', 'oder', 'and', 'or'])

/** Teile eines Namens ohne Beiwörter, z. B. „Salz und frisch gemahlener Pfeffer“ -> ['salz', 'pfeffer'] */
function parts(name: string): string[] {
  const out: string[] = []
  let cur: string[] = []
  const flush = () => {
    if (cur.length) out.push(cur.join(' '))
    cur = []
  }
  // „Salz, Pfeffer“ wie „Salz und Pfeffer“; Klammern nur als Worttrenner: „Pfeffer (schwarz)“
  for (const raw of norm(name).replace(/[,;/&+]/g, ' und ').split(/[\s()]+/)) {
    if (!raw) continue
    if (JOINERS.has(raw)) flush()
    else if (!FILLER.has(raw)) cur.push(raw)
  }
  flush()
  return out
}

/**
 * Ist die Zutat Vorrat? Ganzer Name oder jeder Teil (ohne Beiwörter) muss in der Liste stehen.
 * Zusammengesetzte Wörter zählen nicht: „Mineralwasser“ ist kein „Wasser“.
 */
export function isPantry(name: string, pantry: string[]): boolean {
  const n = norm(name)
  if (!n) return false
  const list = new Set(pantry.flatMap((p) => [norm(p), parts(p).join(' ')]).filter(Boolean))
  if (list.has(n)) return true
  const ps = parts(name)
  return ps.length > 0 && ps.every((p) => list.has(p))
}

/** Zutaten in „einkaufen“ und „übersprungen (Vorrat)“ aufteilen; skipped = Namen ohne Doppelte */
export function splitPantry<T extends NewShoppingItem>(items: T[], pantry: string[]): { buy: T[]; skipped: string[] } {
  const buy: T[] = []
  const skipped = new Map<string, string>()
  for (const it of items) {
    if (isPantry(it.name, pantry)) {
      if (!skipped.has(norm(it.name))) skipped.set(norm(it.name), it.name.trim())
    } else buy.push(it)
  }
  return { buy, skipped: [...skipped.values()] }
}

/** Eingaben aufräumen: trimmen, Leeres und Doppelte (ohne Groß/Klein) entfernen */
export function cleanPantry(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of list) {
    const s = raw.trim()
    if (!s || seen.has(norm(s))) continue
    seen.add(norm(s))
    out.push(s)
  }
  return out
}
