// Prüfungen für JSON aus fremden Quellen (Rezeptseiten, Antworten der KI): nichts davon ist verlässlich,
// jedes Feld wird vor der Verwendung geprüft.

export type Json = Record<string, unknown>

/** ein JSON-Objekt (kein Array, nicht null) */
export const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)

/** Array oder leer */
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Array; ein einzelner Wert als Liste mit einem Eintrag (schema.org erlaubt beides), null/undefined als leer */
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v])

/** endliche Zahl über 0 und höchstens max, sonst undefined */
export const positive = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined)

/** Obergrenzen für Angaben der KI: Portionen bzw. Zeit in Minuten (zwei Wochen) */
export const MAX_SERVINGS = 1000
export const MAX_TIME_MIN = 60 * 24 * 14

/** gleicher Inhalt (über JSON verglichen – Reihenfolge der Schlüssel zählt) */
export const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
