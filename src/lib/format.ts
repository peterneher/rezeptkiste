// Lesen und Schreiben des Repo-Formats (docs/FORMAT.md):
// recipes/<slug>/recipe.md = YAML-Kopfdaten + Markdown-Schritte
import YAML, { isPair, isScalar, visit } from 'yaml'
import type { Allergen, Collection, Diet, Difficulty, Ingredient, IngredientSection, Recipe, StepSection } from './model.ts'
import { ALLERGENS, DIETS, slugify, today } from './model.ts'
import { t } from './i18n.ts'

export const FORMAT_VERSION = 1
const TIPS_HEADING = 'Tipps'

// ---------- Schreiben ----------

/** Felder ohne Wert (undefined) weglassen – andere leere Werte bleiben */
export const dropUndefined = <T extends Record<string, unknown>>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

function cleanIngredient(i: Ingredient): Record<string, unknown> {
  const o: Record<string, unknown> = {}
  if (i.amount != null) o.amount = i.amount
  if (i.unit) o.unit = i.unit
  o.name = i.name
  if (i.note) o.note = i.note
  return o
}

export function recipeToMarkdown(r: Recipe): string {
  const sections = r.ingredients.filter((s) => s.items.length)
  const flat = sections.length <= 1 && !sections[0]?.title
  const fm = dropUndefined({
    id: r.id,
    name: r.name,
    description: r.description,
    category: r.category,
    servings: { amount: r.servings.amount, unit: r.servings.unit },
    time_min: r.time_min,
    difficulty: r.difficulty,
    tags: r.tags.length ? r.tags : undefined,
    diet: r.diet.length ? r.diet : undefined,
    allergens: r.allergens.length ? r.allergens : undefined,
    nutrition_per_serving: r.nutrition_per_serving,
    source: r.source,
    image_credit: r.image_credit,
    created: r.created,
    updated: r.updated,
    ingredients: flat
      ? (sections[0]?.items ?? []).map(cleanIngredient)
      : sections.map((s) => ({ section: s.title, items: s.items.map(cleanIngredient) })),
  })

  const doc = new YAML.Document(fm)
  // kurze Strukturen – nur aus Einzelwerten – einzeilig: { amount: 70, unit: g, name: Mandeln }, [ vegan, ... ]
  visit(doc, {
    Collection(_, node) {
      if (node.items.every((item) => isScalar(isPair(item) ? item.value : item))) node.flow = true
    },
  })
  const yaml = doc.toString({ lineWidth: 0, flowCollectionPadding: true })

  const body: string[] = []
  for (const s of r.steps) {
    if (!s.steps.length) continue
    if (s.title) body.push(`## ${s.title}`, '')
    s.steps.forEach((text, i) => body.push(`${i + 1}. ${text.replace(/\n/g, '\n   ')}`))
    body.push('')
  }
  if (r.tips?.trim()) body.push(`## ${TIPS_HEADING}`, '', r.tips.trim(), '')

  return `---\n${yaml}---\n\n${body.join('\n').trimEnd()}\n`
}

export function collectionToYaml(c: Collection): string {
  return YAML.stringify({ format: FORMAT_VERSION, name: c.name, icon: c.icon, categories: c.categories }, { lineWidth: 0 })
}

// ---------- Lesen ----------

export class FormatError extends Error {}

function num(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined
  if (typeof v !== 'string' || !v.trim()) return undefined
  const n = Number(v.trim().replace(',', '.')) // deutsches Komma erlauben
  return Number.isFinite(n) ? n : undefined // auch "Infinity" ablehnen
}
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined)
const strList = (v: unknown) => (Array.isArray(v) ? v.map(str).filter((x): x is string => !!x) : [])
const date = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : str(v))

/** Unterobjekt mit festen Feldern (nutrition_per_serving, image_credit): Unlesbares fällt weg, ganz leer -> undefined */
function record<K extends string, V>(v: unknown, keys: readonly K[], read: (x: unknown) => V | undefined): Partial<Record<K, V>> | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const out = Object.fromEntries(keys.map((k) => [k, read(o[k])]).filter(([, x]) => x != null))
  return Object.keys(out).length ? (out as Partial<Record<K, V>>) : undefined
}

function parseIngredient(v: unknown): Ingredient | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  const name = str(o.name)
  if (!name) return undefined
  const i: Ingredient = { name }
  const amount = num(o.amount)
  if (amount != null) i.amount = amount
  const unit = str(o.unit)
  if (unit) i.unit = unit
  const note = str(o.note)
  if (note) i.note = note
  return i
}

function parseIngredients(v: unknown): IngredientSection[] {
  if (!Array.isArray(v)) return []
  const out: IngredientSection[] = []
  for (const entry of v) {
    if (entry && typeof entry === 'object' && 'items' in entry) {
      const e = entry as { section?: unknown; items?: unknown }
      out.push({ title: str(e.section) ?? '', items: (Array.isArray(e.items) ? e.items : []).map(parseIngredient).filter((x): x is Ingredient => !!x) })
    } else {
      const i = parseIngredient(entry)
      if (!i) continue
      const last = out[out.length - 1]
      if (last && last.title === '') last.items.push(i)
      else out.push({ title: '', items: [i] })
    }
  }
  return out
}

function parseBody(body: string): { steps: StepSection[]; tips?: string } {
  const steps: StepSection[] = []
  let current: StepSection = { title: '', steps: [] }
  let tips: string[] | null = null
  const flush = () => {
    if (current.steps.length) steps.push(current)
  }
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trimEnd()
    const h = line.match(/^##\s+(.+)$/)
    if (h) {
      flush()
      if (h[1].trim().toLowerCase() === TIPS_HEADING.toLowerCase()) {
        tips = []
        current = { title: '', steps: [] }
      } else {
        tips = null
        current = { title: h[1].trim(), steps: [] }
      }
      continue
    }
    if (tips) {
      tips.push(line)
      continue
    }
    const item = line.match(/^\s{0,3}\d+[.)]\s+(.*)$/)
    if (item) current.steps.push(item[1].trim())
    else if (line.trim() && current.steps.length) current.steps[current.steps.length - 1] += '\n' + line.trim()
  }
  flush()
  const t = tips?.join('\n').trim()
  return { steps, ...(t ? { tips: t } : {}) }
}

export function markdownToRecipe(text: string, slug: string): Recipe {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const m = clean.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!m) throw new FormatError(t().errors.missingFrontmatter(slug))
  let fm: Record<string, unknown>
  try {
    fm = (YAML.parse(m[1]) ?? {}) as Record<string, unknown>
  } catch (e) {
    throw new FormatError(t().errors.yaml(slug, (e as Error).message))
  }
  const id = str(fm.id)
  const name = str(fm.name)
  if (!id) throw new FormatError(t().errors.missingField(slug, 'id'))
  if (!name) throw new FormatError(t().errors.missingField(slug, 'name'))

  // üblich { amount, unit }; eine bloße Zahl ("servings: 6") ist auch erlaubt und gilt als Portionen
  const servings = (fm.servings && typeof fm.servings === 'object' ? fm.servings : { amount: fm.servings }) as Record<string, unknown>
  const servingsAmount = num(servings.amount)
  const difficulty = num(fm.difficulty)
  const { steps, tips } = parseBody(m[2])

  const r: Recipe = {
    id,
    slug: slug || slugify(name),
    name,
    servings: { amount: servingsAmount && servingsAmount > 0 ? servingsAmount : 4, unit: str(servings.unit) ?? 'Portionen' },
    tags: strList(fm.tags),
    diet: strList(fm.diet).filter((d): d is Diet => (DIETS as readonly string[]).includes(d)),
    allergens: strList(fm.allergens).filter((a): a is Allergen => (ALLERGENS as readonly string[]).includes(a)),
    created: date(fm.created) ?? today(),
    updated: date(fm.updated) ?? date(fm.created) ?? today(),
    ingredients: parseIngredients(fm.ingredients),
    steps,
    images: [],
  }
  const description = str(fm.description)
  if (description) r.description = description
  const category = str(fm.category)
  if (category) r.category = category
  const time = num(fm.time_min)
  if (time) r.time_min = time
  if (difficulty && difficulty >= 1 && difficulty <= 4) r.difficulty = Math.round(difficulty) as Difficulty
  const nutrition = record(fm.nutrition_per_serving, ['kcal', 'fat', 'carbs', 'protein'], num)
  if (nutrition) r.nutrition_per_serving = nutrition
  const source = str(fm.source)
  if (source) r.source = source
  const credit = record(fm.image_credit, ['author', 'license', 'url'], str)
  if (credit) r.image_credit = credit
  if (tips) r.tips = tips
  return r
}

export function yamlToCollection(text: string, id: string): Collection {
  const o = (YAML.parse(text) ?? {}) as Record<string, unknown>
  return { id, name: str(o.name) ?? id, icon: str(o.icon) ?? '📚', categories: strList(o.categories) }
}

/**
 * Erster freier Name: `first`, sonst nth(start), nth(start + 1) … –
 * üblich „name“, „name-2“, „name-3“ …
 */
export function uniqueName(first: string, isTaken: (name: string) => boolean, nth = (n: number) => `${first}-${n}`, start = 2): string {
  let name = first
  for (let n = start; isTaken(name); n++) name = nth(n)
  return name
}

/** Eindeutige Ordnernamen vergeben (name, name-2, ...) */
export function uniqueSlugs(recipes: Recipe[]): Recipe[] {
  const used = new Set<string>()
  return recipes.map((r) => {
    const slug = uniqueName(r.slug || slugify(r.name), (s) => used.has(s))
    used.add(slug)
    return { ...r, slug }
  })
}

