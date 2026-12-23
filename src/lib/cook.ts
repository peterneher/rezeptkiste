// Kochmodus: Schritte des ganzen Rezepts oder nur eines Abschnitts („Soße“), dazu der zuletzt gezeigte Schritt
import type { Recipe } from './model.ts'

export interface CookStep {
  /** Stelle im ganzen Rezept (ab 0) – Nummern und Timer bleiben so auch beim Kochen eines Abschnitts dieselben */
  index: number
  title: string
  text: string
}

type Steps = Pick<Recipe, 'steps'>

/** alle Schritte bzw. nur die des Abschnitts */
export function cookSteps(recipe: Steps, section?: number): CookStep[] {
  let index = 0
  const all = recipe.steps.map((s) => s.steps.map((text) => ({ index: index++, title: s.title, text })))
  return section === undefined ? all.flat() : all[section] ?? []
}

/** Lässt sich der Abschnitt einzeln kochen? Nur mit Überschrift und wenn es noch andere Schritte gibt. */
export function canCookSection(recipe: Steps, section: number): boolean {
  const sec = recipe.steps[section]
  return !!sec?.title && sec.steps.length > 0 && recipe.steps.some((s, i) => i !== section && s.steps.length > 0)
}

/** Abschnitt aus der Adresse (#/r/<id>/kochen/<Abschnitt>); undefined = ganzes Rezept */
export const sectionFromRoute = (part: string | undefined): number | undefined =>
  part !== undefined && /^\d+$/.test(part) ? Number(part) : undefined

export const cookPath = (id: string, section?: number) => `/r/${id}/kochen${section === undefined ? '' : `/${section}`}`

// ---------- zuletzt gezeigter Schritt ----------

/** pro Rezept und Abschnitt (undefined = ganzes Rezept) – wer den Kochmodus kurz verlässt oder zwischen
 *  Abschnitten wechselt, landet wieder beim selben Schritt.
 *  Gilt nur einige Stunden: Wer das Rezept ein andermal kocht, beginnt wieder vorn. */
const memory = new Map<string, Map<number | undefined, { step: number; at: number }>>()
const MEMORY_MS = 4 * 3600_000

export function rememberStep(id: string, section: number | undefined, step: number) {
  const entries = memory.get(id) ?? new Map()
  // neu einfügen: der letzte Eintrag ist immer der zuletzt benutzte
  entries.delete(section)
  entries.set(section, { step, at: Date.now() })
  memory.set(id, entries)
}

export function forgetStep(id: string, section: number | undefined) {
  memory.get(id)?.delete(section)
}

export function rememberedStep(id: string, section: number | undefined): number {
  const m = memory.get(id)?.get(section)
  return m && Date.now() - m.at < MEMORY_MS ? m.step : 0
}

/** Adresse, unter der das Rezept zuletzt gekocht wurde (ganz oder ein Abschnitt) */
export function lastCookPath(id: string): string {
  const last = [...(memory.get(id) ?? [])].at(-1)
  return cookPath(id, last && Date.now() - last[1].at < MEMORY_MS ? last[0] : undefined)
}
