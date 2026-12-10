// „Immer im Haus“: Zutaten, die man normalerweise vorrätig hat (Wasser, Salz, Pfeffer …).
// Sie werden beim Einkaufen aller Zutaten eines Rezepts oder einer Woche übersprungen.
// Die Liste gehört zur Sammlung (pantry.yaml); solange sie nie bearbeitet wurde, gilt die Standardliste.
import type { NewShoppingItem } from './shop.ts'

/**
 * Standardliste – bewusst unabhängig von der Sprache der Oberfläche: Sie gilt für die ganze
 * Sammlung (auch Geräte mit englischer Oberfläche), und Rezeptinhalte sind deutsch (docs/FORMAT.md).
 */
const DEFAULT_PANTRY = [
  'Wasser', 'Leitungswasser', 'Eiswasser', 'Salzwasser', 'Salz', 'Pfeffer',
  'Öl', 'Speiseöl', 'Pflanzenöl', 'Rapsöl', 'Sonnenblumenöl', 'Zucker',
] as const

export const defaultPantry = (): string[] => [...DEFAULT_PANTRY]

/** Vorratsliste einer Sammlung (nie bearbeitet -> Standardliste) */
export const pantryOf = (d: { pantry?: string[] }) => d.pantry ?? defaultPantry()

/**
 * Vergleichsschlüssel für Vorrats-Einträge (Liste, pantry.yaml, Zusammenführen beim Abgleich): wie norm() in shop.ts,
 * zusätzlich Unicode vereinheitlicht (Ö als ein Zeichen oder als O + ¨)
 */
export const pantryKey = (s: string) => s.normalize('NFC').trim().toLowerCase()

/** Eigenschaftswörter in allen Endungen: „heiß“, „heißes“, „heißem“ … */
const ADJECTIVES = [
  'heiß', 'heiss', 'warm', 'lauwarm', 'kalt', 'eiskalt', 'kochend', 'frisch', 'gemahlen', 'schwarz', 'grob', 'fein', 'neutral',
]
/** Beiwörter, die an der Zutat nichts ändern: „heißes Wasser“, „frisch gemahlener schwarzer Pfeffer“ */
const FILLER = new Set([
  ...ADJECTIVES.flatMap((a) => ['', 'e', 'em', 'en', 'er', 'es'].map((end) => a + end)),
  'etwas', 'wenig', 'ein', 'eine', 'einige', 'prise', 'schuss', 'nach', 'belieben', 'geschmack', 'evtl', 'ggf',
  'aus', 'der', 'mühle',
  'some', 'a', 'pinch', 'of', 'to', 'taste', 'hot', 'cold', 'lukewarm', 'boiling', 'fresh', 'freshly', 'ground',
  'black', 'coarse', 'fine',
])
/** trennen mehrere Zutaten in einer Zeile: „Salz und Pfeffer“ */
const JOINERS = new Set(['und', 'oder', 'and', 'or'])
/** ab hier nur noch Zweck/Hinweis: „Öl zum Anbraten“, „Wasser für den Teig“ */
const PURPOSE = new Set(['zum', 'zur', 'zu', 'für', 'for'])

/** Teile eines Namens ohne Beiwörter, z. B. „Salz und frisch gemahlener Pfeffer zum Abschmecken“ -> ['salz', 'pfeffer'] */
function parts(name: string): string[] {
  const out: string[] = []
  let cur: string[] = []
  let note = false
  const flush = () => {
    if (cur.length) out.push(cur.join(' '))
    cur = []
    note = false
  }
  // „Salz, Pfeffer“ wie „Salz und Pfeffer“; Klammern und Satzzeichen nur als Worttrenner: „Pfeffer (schwarz)“, „Salz.“
  for (const raw of pantryKey(name).replace(/[,;/&+]/g, ' und ').split(/[\s().!?:"„“”]+/)) {
    if (!raw) continue
    if (JOINERS.has(raw)) flush()
    else if (note) continue
    else if (PURPOSE.has(raw)) note = true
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
  const n = pantryKey(name)
  if (!n) return false
  const list = new Set(pantry.flatMap((p) => [pantryKey(p), parts(p).join(' ')]).filter(Boolean))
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
      if (!skipped.has(pantryKey(it.name))) skipped.set(pantryKey(it.name), it.name.trim())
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
    if (!s || seen.has(pantryKey(s))) continue
    seen.add(pantryKey(s))
    out.push(s)
  }
  return out
}
