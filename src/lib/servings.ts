// Portionen pro Rezept merken, solange die App offen ist – Rezeptansicht und Kochmodus rechnen so gleich um
import type { Recipe } from './model.ts'

const memory = new Map<string, number>()

/** gemerkte Portionen, sonst die des Rezepts (4, wenn es das Rezept nicht gibt) */
export function servingsFor(id: string, recipe: Pick<Recipe, 'servings'> | undefined): number {
  return memory.get(id) ?? recipe?.servings.amount ?? 4
}

export function rememberServings(id: string, n: number) {
  memory.set(id, n)
}
