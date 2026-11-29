// Rezept von einer Webseite importieren (Chefkoch & Co.).
// Fast alle Rezeptseiten betten ihre Daten maschinenlesbar ein (JSON-LD nach schema.org/Recipe).
// Die Seite selbst holt der Worker (bring-proxy/worker.js, GET /recipe), weil der Browser fremde
// Seiten nicht lesen darf. Hier wird aus den schema.org-Daten ein Rezept der Rezeptkiste.
import type { BringLink } from './bring.ts'
import type { Diet, Ingredient, IngredientSection, Nutrition, Recipe, StepSection } from './model.ts'
import { newId, slugify, today } from './model.ts'
import { t } from './i18n.ts'
import { httpUrl } from './url.ts'

export class ImportError extends Error {}

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v])

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }

/** HTML-Reste und Entities aus Texten der Seite entfernen, Leerraum zusammenfassen */
export function cleanText(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  return String(v)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      const k = e.toLowerCase()
      if (k[0] !== '#') return ENTITIES[k] ?? m
      const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    })
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const oneLine = (v: unknown) => cleanText(v).replace(/\s*\n\s*/g, ' ')

// ---------- Zeiten, Portionen, Nährwerte ----------

/** ISO-8601-Dauer ("PT1H30M", "P0DT0H20M") in Minuten; auch "45" oder "45 Min." */
export function parseDuration(v: unknown): number | undefined {
  const s = oneLine(v).toUpperCase()
  if (!s) return undefined
  const iso = /^P(?:(\d+(?:[.,]\d+)?)D)?(?:T(?:(\d+(?:[.,]\d+)?)H)?(?:(\d+(?:[.,]\d+)?)M)?(?:(\d+(?:[.,]\d+)?)S)?)?$/.exec(s)
  const n = (x?: string) => (x ? Number(x.replace(',', '.')) : 0)
  let min: number | undefined
  if (iso && s !== 'P' && s !== 'PT') min = n(iso[1]) * 1440 + n(iso[2]) * 60 + n(iso[3]) + n(iso[4]) / 60
  else {
    const plain = /^(\d+)\s*(MIN|MINUTEN|MINUTES)?\.?$/.exec(s)
    if (plain) min = Number(plain[1])
  }
  return min && min > 0 ? Math.round(min) : undefined
}

/** recipeYield: 4 | "4" | "4 Portionen" | ["4", "4 Portionen"] | "Für 12 Stück" */
export function parseYield(v: unknown, defaultUnit: string): { amount: number; unit: string } | undefined {
  let best: { amount: number; unit: string } | undefined
  for (const item of list(v)) {
    const s = oneLine(item)
    const m = /(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*\d+)?\s*(.*)$/.exec(s)
    if (!m) continue
    const amount = Number(m[1].replace(',', '.'))
    if (!(amount > 0)) continue
    // "Portionen (à 250 g)" -> "Portionen"; Einheit höchstens ein paar Wörter
    const unit = m[2].replace(/\(.*$/, '').replace(/^(x|×)\s+/i, '').trim().split(/\s+/).slice(0, 2).join(' ')
    if (!best || (!best.unit && unit)) best = { amount, unit }
  }
  return best && { amount: best.amount, unit: best.unit || defaultUnit }
}

const grams = (v: unknown): number | undefined => {
  const m = /(\d+(?:[.,]\d+)?)/.exec(oneLine(v))
  if (!m) return undefined
  const n = Number(m[1].replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 10) / 10 : undefined
}

function parseNutrition(v: unknown): Nutrition | undefined {
  if (!isObj(v)) return undefined
  // Kilojoule statt Kalorien: umrechnen
  const cal = oneLine(v.calories)
  let kcal = grams(cal)
  if (kcal != null && /kj/i.test(cal) && !/kcal/i.test(cal)) kcal = Math.round(kcal / 4.184)
  const n: Nutrition = {
    ...(kcal != null ? { kcal: Math.round(kcal) } : {}),
    ...(grams(v.proteinContent) != null ? { protein: grams(v.proteinContent) } : {}),
    ...(grams(v.carbohydrateContent) != null ? { carbs: grams(v.carbohydrateContent) } : {}),
    ...(grams(v.fatContent) != null ? { fat: grams(v.fatContent) } : {}),
  }
  return Object.keys(n).length ? n : undefined
}

const DIET_MAP: Record<string, Diet> = {
  vegandiet: 'vegan', vegetariandiet: 'vegetarian', glutenfreediet: 'gluten-free',
  lowlactosediet: 'lactose-free', lowcaloriediet: 'low-carb',
}

// ---------- Zutaten ----------

const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 }

/** Einheiten, wie sie auf deutschen und englischen Rezeptseiten vorkommen (Kleinschreibung) */
const UNITS = [
  'g', 'gr', 'gr.', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'liter',
  'el', 'tl', 'msp', 'msp.', 'prise', 'prisen', 'prise(n)', 'pck', 'pck.', 'pkt', 'pkt.', 'päckchen', 'packung', 'packungen', 'pkg.',
  'dose', 'dosen', 'dose(n)', 'becher', 'bund', 'stück', 'stk', 'stk.', 'stück(e)', 'zehe', 'zehen', 'zehe(n)',
  'scheibe', 'scheiben', 'scheibe(n)', 'tasse', 'tassen', 'tasse(n)', 'glas', 'gläser', 'handvoll', 'würfel',
  'stange', 'stangen', 'stange(n)', 'stängel', 'stiel', 'stiele', 'stiel(e)', 'zweig', 'zweige', 'zweig(e)',
  'blatt', 'blätter', 'tropfen', 'schuss', 'spritzer', 'kugel', 'kugeln', 'kugel(n)', 'tafel', 'tafeln', 'beutel', 'flasche', 'flaschen',
  'knolle', 'knollen', 'kopf', 'köpfe', 'netz', 'schale', 'schälchen', 'portion', 'portionen',
  'cup', 'cups', 'tbsp', 'tbsp.', 'tsp', 'tsp.', 'oz', 'lb', 'lbs', 'pinch', 'clove', 'cloves', 'can', 'cans', 'slice', 'slices',
  'teaspoon', 'teaspoons', 'tablespoon', 'tablespoons',
]
const UNIT_SET = new Set(UNITS)
/** Schreibweise in der Rezeptkiste */
const UNIT_CANON: Record<string, string> = { el: 'EL', tl: 'TL', gr: 'g', 'gr.': 'g', liter: 'l', msp: 'Msp.', 'msp.': 'Msp.', stk: 'Stück', 'stk.': 'Stück' }

/** Angaben ohne Menge, die vor dem Namen stehen ("n. B. Parmesan", "etwas Salz") */
const VAGUE = /^(n\.\s?b\.?|nach belieben|etwas|evtl\.?|eventuell|optional|some|a little)\s+/i

/** eine Mengenangabe am Anfang: "1,5", "½", "1 ½", "1/2", "1-2" */
const AMOUNT = /^(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?(?:\s*[¼½¾⅓⅔⅛])?|[¼½¾⅓⅔⅛])(?:\s*(?:-|–|bis)\s*(\d+(?:[.,]\d+)?|[¼½¾⅓⅔⅛]))?(?=\s|[a-zäöü]|$)/i

function amountValue(s: string): number | undefined {
  const t = s.trim()
  let m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(t)
  if (m) return Number(m[1]) + Number(m[2]) / Number(m[3])
  m = /^(\d+)\s*\/\s*(\d+)$/.exec(t)
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : undefined
  m = /^(\d+(?:[.,]\d+)?)?\s*([¼½¾⅓⅔⅛])?$/.exec(t)
  if (m && (m[1] || m[2])) return (m[1] ? Number(m[1].replace(',', '.')) : 0) + (m[2] ? VULGAR[m[2]] : 0)
  return undefined
}

/** "200 g Schinken (roher)" -> { amount: 200, unit: 'g', name: 'Schinken', note: 'roher' } */
export function parseIngredient(line: string): Ingredient | null {
  // Zeilen stammen von fremden Seiten: Länge begrenzen
  let s = oneLine(line).slice(0, 300).replace(/^[-•*·]\s*/, '')
  if (!s) return null
  const notes: string[] = []
  let amount: number | undefined
  let unit: string | undefined

  const vague = VAGUE.exec(s)
  if (vague) {
    unit = /^n\.\s?b|^nach/i.test(vague[1]) ? 'n.B.' : vague[1].toLowerCase()
    s = s.slice(vague[0].length)
  } else {
    const m = AMOUNT.exec(s)
    if (m) {
      amount = amountValue(m[1])
      if (m[2]) notes.push(`${m[1].trim()}–${m[2]}`)
      s = s.slice(m[0].length).trim()
      // Einheit: erstes Wort, wenn bekannt ("EL", "Prise(n)", "Pck.")
      const u = /^([^\s,]+)\s*/.exec(s)
      if (u && UNIT_SET.has(u[1].toLowerCase())) {
        const lu = u[1].toLowerCase()
        unit = UNIT_CANON[lu] ?? u[1]
        s = s.slice(u[0].length)
      }
    }
  }

  // Zusätze in Klammern und nach dem ersten Komma werden zum Hinweis
  s = s.replace(/\s*\(([^)]*)\)/g, (_, inner: string) => {
    if (inner.trim()) notes.unshift(inner.trim())
    return ''
  })
  const comma = s.indexOf(',')
  if (comma > 0) {
    notes.unshift(s.slice(comma + 1).trim())
    s = s.slice(0, comma)
  }
  const name = s.trim()
  if (!name) return null
  const note = notes.filter(Boolean).join(', ')
  return {
    ...(amount != null && amount > 0 ? { amount } : {}),
    ...(unit ? { unit } : {}),
    name,
    ...(note ? { note } : {}),
  }
}

// ---------- Schritte ----------

/** recipeInstructions in allen üblichen Formen: Text, Liste von Texten, HowToStep, HowToSection */
export function parseInstructions(v: unknown): StepSection[] {
  const sections: StepSection[] = []
  let loose: string[] = []
  const flush = () => {
    if (loose.length) sections.push({ title: '', steps: loose })
    loose = []
  }
  const stepTexts = (x: unknown): string[] => {
    if (typeof x === 'string') {
      // ein einziger Textblock: an Absätzen bzw. Nummerierungen trennen
      return cleanText(x).split(/\n+|\s(?=\d+\.\s)/).map((p) => p.replace(/^\d+[.)]\s*/, '').trim()).filter(Boolean)
    }
    if (isObj(x)) {
      const text = cleanText(x.text ?? x.name ?? x.description)
      return text ? [text.replace(/\s*\n\s*/g, ' ')] : []
    }
    return []
  }
  for (const item of list(v)) {
    const type = isObj(item) ? list(item['@type']).map(String) : []
    if (isObj(item) && (type.includes('HowToSection') || Array.isArray(item.itemListElement))) {
      flush()
      const steps = list(item.itemListElement).flatMap((x) => {
        if (isObj(x) && Array.isArray(x.itemListElement)) return list(x.itemListElement).flatMap(stepTexts)
        return stepTexts(x)
      })
      if (steps.length) sections.push({ title: oneLine(item.name), steps })
    } else loose.push(...stepTexts(item))
  }
  flush()
  // eine einzige Überschrift wie "Zubereitung" bringt nichts
  if (sections.length === 1 && /^(zubereitung|anleitung|instructions?|method|directions?)$/i.test(sections[0].title)) sections[0].title = ''
  return sections
}

// ---------- Rezept ----------

function imageUrlOf(v: unknown): string | undefined {
  for (const x of list(v)) {
    const u = typeof x === 'string' ? x : isObj(x) ? (x.contentUrl ?? x.url) : undefined
    if (typeof u === 'string' && /^https?:\/\//i.test(u.trim())) return u.trim()
  }
  return undefined
}

function authorName(v: unknown): string | undefined {
  for (const x of list(v)) {
    const n = typeof x === 'string' ? oneLine(x) : isObj(x) ? oneLine(x.name) : ''
    if (n) return n
  }
  return undefined
}

export interface ImportMeta {
  title?: string
  image?: string
  siteName?: string
}

export interface ImportedRecipe {
  recipe: Recipe
  /** Adresse des Hauptbilds – wird separat über den Worker geladen */
  imageUrl?: string
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return undefined
  }
}

/** schema.org/Recipe -> Rezept der Rezeptkiste (ohne Bild; das kommt über imageUrl) */
export function fromSchemaRecipe(node: Json, url: string, meta: ImportMeta = {}): ImportedRecipe {
  const d = today()
  const name = oneLine(node.name) || meta.title || t().importRecipe.untitled
  const items = list(node.recipeIngredient ?? node.ingredients)
    .flatMap((x) => (typeof x === 'string' ? [parseIngredient(x)] : []))
    .filter((x): x is Ingredient => !!x)
  const ingredients: IngredientSection[] = items.length ? [{ title: '', items }] : []
  const time = parseDuration(node.totalTime) ?? ((parseDuration(node.prepTime) ?? 0) + (parseDuration(node.cookTime) ?? 0) || undefined)
  const keywords = list(node.keywords).flatMap((k) => oneLine(k).split(','))
  const tags = [...new Set([...list(node.recipeCuisine).map(oneLine), ...keywords].map((k) => k.trim()).filter((k) => k && k.length <= 30))].slice(0, 8)
  const diet = [...new Set(list(node.suitableForDiet).flatMap((x) => {
    const key = oneLine(isObj(x) ? x['@id'] ?? x.name : x).split('/').pop()?.toLowerCase() ?? ''
    return DIET_MAP[key] ? [DIET_MAP[key]] : []
  }))]
  const nutrition = parseNutrition(node.nutrition)
  const description = cleanText(node.description)
  const site = meta.siteName || hostOf(url)
  const imageUrl = imageUrlOf(node.image) ?? meta.image

  const recipe: Recipe = {
    id: newId('r'),
    slug: slugify(name),
    name,
    ...(description ? { description } : {}),
    servings: parseYield(node.recipeYield ?? node.yield, t().editor.servingsUnit) ?? { amount: 4, unit: t().editor.servingsUnit },
    ...(time ? { time_min: time } : {}),
    tags,
    diet,
    allergens: [],
    ...(nutrition ? { nutrition_per_serving: nutrition } : {}),
    source: url,
    created: d,
    updated: d,
    ingredients,
    steps: parseInstructions(node.recipeInstructions),
    images: [],
    ...(imageUrl ? { image_credit: { author: authorName(node.author) ? `${authorName(node.author)} / ${site}` : site, url } } : {}),
  }
  return { recipe, imageUrl }
}

/** erste Web-Adresse in einem geteilten Text ("Schau mal: https://… ") */
export function findUrl(text: string | null | undefined): string | undefined {
  const m = /https?:\/\/[^\s<>"]+/i.exec(text ?? '')
  const url = m?.[0].replace(/[).,;!?]+$/, '')
  return url && httpUrl(url) ? url : undefined
}

// ---------- Teilen an die App (Web Share Target, siehe vite.config.ts) ----------

/** Namen der Parameter, mit denen Android einen geteilten Link an die App schickt */
export const SHARE_PARAMS = { title: 'share_title', text: 'share_text', url: 'share_url' } as const

/**
 * "?share_text=Lecker%20https%3A%2F%2F…" -> "/neu/import/https%3A%2F%2F…" (Ziel im Hash-Routing);
 * ohne Teilen-Parameter undefined. Viele Apps schicken die Adresse im Text statt im url-Feld.
 */
export function shareTargetRoute(search: string): string | undefined {
  const p = new URLSearchParams(search)
  if (!Object.values(SHARE_PARAMS).some((k) => p.has(k))) return undefined
  const url = findUrl(p.get(SHARE_PARAMS.url)) ?? findUrl(p.get(SHARE_PARAMS.text)) ?? findUrl(p.get(SHARE_PARAMS.title))
  return url ? `/neu/import/${encodeURIComponent(url)}` : '/neu'
}

/** Gegenstück: Routen-Abschnitt -> Adresse (nur gültige Web-Adressen) */
export function shareUrlFromRoute(segment: string | undefined): string | undefined {
  if (!segment) return undefined
  try {
    return findUrl(decodeURIComponent(segment))
  } catch {
    return undefined
  }
}

// ---------- Anfragen an den Worker ----------

async function workerFetch(link: BringLink, path: string): Promise<Response> {
  let res: Response
  try {
    res = await fetch(link.url + path, { cache: 'no-store', headers: { Authorization: `Bearer ${link.token}` } })
  } catch {
    throw new ImportError(t().importRecipe.unreachable)
  }
  if (res.ok) return res
  const data = (await res.json().catch(() => ({}))) as { error?: string }
  if (res.status === 401) throw new ImportError(t().bring.wrongToken)
  if (res.status === 404) throw new ImportError(t().importRecipe.workerOutdated)
  if (res.status === 422) throw new ImportError(t().importRecipe.noRecipe)
  if (res.status === 400) throw new ImportError(t().importRecipe.invalidUrl)
  throw new ImportError(data.error ? t().importRecipe.siteError(data.error) : t().bring.workerError(res.status))
}

/** Rezeptseite über den Worker laden und umwandeln */
export async function importRecipe(link: BringLink, pageUrl: string): Promise<ImportedRecipe> {
  const url = findUrl(pageUrl)
  if (!url) throw new ImportError(t().importRecipe.invalidUrl)
  const res = await workerFetch(link, `/recipe?url=${encodeURIComponent(url)}`)
  const data = (await res.json().catch(() => ({}))) as { url?: string; recipes?: unknown[]; meta?: ImportMeta }
  // Seiten mit mehreren Rezepten: das mit den meisten Zutaten
  const nodes = (data.recipes ?? []).filter(isObj)
  const node = nodes.sort((a, b) => list(b.recipeIngredient).length - list(a.recipeIngredient).length)[0]
  if (!node) throw new ImportError(t().importRecipe.noRecipe)
  return fromSchemaRecipe(node, data.url ?? url, data.meta)
}

/** Bild der Rezeptseite über den Worker laden */
export async function fetchImportImage(link: BringLink, imageUrl: string): Promise<Blob> {
  const res = await workerFetch(link, `/image?url=${encodeURIComponent(imageUrl)}`)
  const blob = await res.blob()
  // der Worker prüft den Typ schon; manche Browser liefern hier einen leeren Typ
  if (blob.type && !blob.type.startsWith('image/')) throw new ImportError(t().imageSearch.notImage)
  return blob
}
