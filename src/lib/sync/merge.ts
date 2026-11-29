// Drei-Wege-Zusammenführung: Basis (letzter gemeinsamer Stand), lokal, entfernt.
import type { Recipe } from '../model.ts'

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Felder, die zusammen mit dem Repo abgeglichen werden */
const RECIPE_FIELDS = [
  'name', 'description', 'category', 'servings', 'time_min', 'difficulty', 'tags', 'diet', 'allergens',
  'nutrition_per_serving', 'source', 'image_credit', 'created', 'ingredients', 'steps', 'tips',
] as const

export interface MergeResult<T> {
  value: T
  /** Felder/Einträge, die auf beiden Seiten unterschiedlich geändert wurden (lokal gewinnt) */
  conflicts: string[]
}

/**
 * Pro Feld: wer geändert hat, gewinnt. Haben beide dasselbe Feld unterschiedlich geändert,
 * gewinnt die lokale Fassung (die Änderung auf diesem Gerät ist die jüngere Absicht).
 */
export function mergeRecipe(base: Recipe | undefined, local: Recipe, remote: Recipe): MergeResult<Recipe> {
  const out: Recipe = { ...local }
  const conflicts: string[] = []
  for (const f of RECIPE_FIELDS) {
    const b = base?.[f]
    const l = local[f]
    const r = remote[f]
    if (same(l, r)) continue
    if (base && same(l, b)) (out as unknown as Record<string, unknown>)[f] = r
    else if (base && same(r, b)) continue
    else conflicts.push(f)
  }
  out.updated = [local.updated, remote.updated].sort().pop()!
  return { value: out, conflicts }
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
      if (same(l, r)) out.push(l)
      else if (b && same(l, b)) out.push(r)
      else if (b && same(r, b)) out.push(l)
      else {
        // beide geändert: feldweise
        const merged = { ...l } as Record<string, unknown>
        for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
          const lv = (l as Record<string, unknown>)[k]
          const rv = (r as Record<string, unknown>)[k]
          const bv = b ? (b as Record<string, unknown>)[k] : undefined
          if (same(lv, rv)) continue
          if (b && same(lv, bv)) merged[k] = rv
          else if (!(b && same(rv, bv))) conflicts.push(`${id}.${k}`)
        }
        out.push(merged as T)
      }
    } else if (l && !r) {
      // entfernt gelöscht: behalten nur, wenn lokal geändert oder neu
      if (!b || !same(l, b)) out.push(l)
    } else if (r && !l) {
      // lokal gelöscht: behalten nur, wenn entfernt geändert oder neu
      if (!b || !same(r, b)) out.push(r)
    }
  }
  return { value: out, conflicts }
}

/**
 * Listen ohne id (Vorrat) als Menge zusammenführen (ohne Groß/Klein): was eine Seite
 * hinzugefügt hat, kommt dazu; was eine Seite entfernt hat, fällt weg.
 */
export function mergeSet(base: string[], local: string[], remote: string[]): string[] {
  const key = (s: string) => s.trim().toLowerCase()
  const B = new Set(base.map(key))
  const L = new Set(local.map(key))
  const R = new Set(remote.map(key))
  const keep = (k: string) => (L.has(k) && R.has(k)) || (!B.has(k) && (L.has(k) || R.has(k)))
  const out: string[] = []
  const seen = new Set<string>()
  for (const s of [...remote, ...local]) {
    const k = key(s)
    if (seen.has(k) || !keep(k)) continue
    seen.add(k)
    out.push(s)
  }
  return out
}
