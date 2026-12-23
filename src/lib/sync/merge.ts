// Drei-Wege-Zusammenführung: Basis (letzter gemeinsamer Stand), lokal, entfernt.
import type { Recipe } from '../model.ts'
import { pantryKey } from '../pantry.ts'
import { sameJson } from '../json.ts'


/** Felder, die zusammen mit dem Repo abgeglichen werden */
const RECIPE_FIELDS = [
  'name', 'description', 'category', 'servings', 'time_min', 'difficulty', 'tags', 'diet', 'allergens',
  'nutrition_per_serving', 'source', 'image_credit', 'created', 'ingredients', 'steps', 'tips',
] as const

/** Felder, die es nur auf dem Gerät gibt: nie im Repo, beim Übernehmen aus dem Repo bleibt der Stand des Geräts */
export type DeviceField = 'images' | 'lastCooked' | 'favorite'

/** Felder mit eigener Regel: id und slug (Ordner) stehen fest, `updated` = das jüngere Datum */
type SpecialField = 'id' | 'slug' | 'updated'

/** Kompiliert nur, wenn T leer ist */
type ExpectNever<T extends never> = T
/**
 * Jedes Feld von Recipe muss in RECIPE_FIELDS, DeviceField oder SpecialField stehen – ein neues Feld
 * meldet der Compiler hier, statt dass es beim Abgleich still verloren geht.
 */
export type UnlistedRecipeFields = ExpectNever<Exclude<keyof Recipe, (typeof RECIPE_FIELDS)[number] | DeviceField | SpecialField>>

/** die Felder eines Rezepts, die nur auf dem Gerät existieren */
export const deviceFields = (r: Recipe): Pick<Recipe, DeviceField> => ({
  images: r.images, lastCooked: r.lastCooked, favorite: r.favorite,
})

export interface MergeResult<T> {
  value: T
  /** Felder/Einträge, die auf beiden Seiten unterschiedlich geändert wurden (lokal gewinnt) */
  conflicts: string[]
}

/**
 * Pro Feld: wer geändert hat, gewinnt. Haben beide dasselbe Feld unterschiedlich geändert,
 * gewinnt die lokale Fassung (die Änderung auf diesem Gerät ist die jüngere Absicht);
 * das Feld steht dann in `conflicts`. Ohne Basis gilt jeder Unterschied als Konflikt.
 */
export function mergeFields<T extends object>(base: T | undefined, local: T, remote: T, keys: Iterable<keyof T & string>): MergeResult<T> {
  const value = { ...local }
  const conflicts: string[] = []
  for (const k of keys) {
    if (sameJson(local[k], remote[k])) continue
    if (base && sameJson(local[k], base[k])) value[k] = remote[k]
    else if (!(base && sameJson(remote[k], base[k]))) conflicts.push(k)
  }
  return { value, conflicts }
}

/** Rezept feldweise zusammenführen (siehe mergeFields) */
export function mergeRecipe(base: Recipe | undefined, local: Recipe, remote: Recipe): MergeResult<Recipe> {
  const m = mergeFields(base, local, remote, RECIPE_FIELDS)
  m.value.updated = [local.updated, remote.updated].sort().pop()!
  return m
}

/** Listen mit `id` (Einkaufsliste, Wochenplan) eintragsweise zusammenführen */
export function mergeById<T extends { id: string }>(base: T[], local: T[], remote: T[]): MergeResult<T[]> {
  const B = new Map(base.map((x) => [x.id, x]))
  const L = new Map(local.map((x) => [x.id, x]))
  const R = new Map(remote.map((x) => [x.id, x]))
  const conflicts: string[] = []
  // Reihenfolge: lokale Reihenfolge, neue entfernte Einträge hinten an
  const ids = [...new Set([...local.map((x) => x.id), ...remote.map((x) => x.id)])]
  const out: T[] = []
  for (const id of ids) {
    const b = B.get(id)
    const l = L.get(id)
    const r = R.get(id)
    if (l && r) {
      if (sameJson(l, r)) out.push(l)
      else if (b && sameJson(l, b)) out.push(r)
      else if (b && sameJson(r, b)) out.push(l)
      else {
        // beide geändert: feldweise
        const m = mergeFields(b, l, r, new Set([...Object.keys(l), ...Object.keys(r)]) as Set<keyof T & string>)
        for (const k of m.conflicts) conflicts.push(`${id}.${k}`)
        out.push(m.value)
      }
    } else if (l && !r) {
      // entfernt gelöscht: behalten nur, wenn lokal geändert oder neu
      if (!b || !sameJson(l, b)) out.push(l)
    } else if (r && !l) {
      // lokal gelöscht: behalten nur, wenn entfernt geändert oder neu
      if (!b || !sameJson(r, b)) out.push(r)
    }
  }
  return { value: out, conflicts }
}

/**
 * Listen ohne id (Vorrat) als Menge zusammenführen (ohne Groß/Klein, wie überall beim Vorrat):
 * was eine Seite hinzugefügt hat, kommt dazu; was eine Seite entfernt hat, fällt weg.
 */
export function mergeSet(base: string[], local: string[], remote: string[]): string[] {
  const B = new Set(base.map(pantryKey))
  const L = new Set(local.map(pantryKey))
  const R = new Set(remote.map(pantryKey))
  const keep = (k: string) => (L.has(k) && R.has(k)) || (!B.has(k) && (L.has(k) || R.has(k)))
  const out: string[] = []
  const seen = new Set<string>()
  for (const s of [...remote, ...local]) {
    const k = pantryKey(s)
    if (seen.has(k) || !keep(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}
