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

/** benannte HTML-Entities, die auf Rezeptseiten vorkommen (Groß-/Kleinschreibung zählt) */
const ENTITIES: Record<string, string> = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  eacute: 'é', egrave: 'è', ecirc: 'ê', aacute: 'á', agrave: 'à', acirc: 'â', ccedil: 'ç', ntilde: 'ñ',
  iacute: 'í', oacute: 'ó', uacute: 'ú',
  deg: '°', ndash: '–', mdash: '—', minus: '−', times: '×', middot: '·', bull: '•', hellip: '…', euro: '€',
  frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bdquo: '„', sbquo: '‚', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™',
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
  })
}

/** nur echte Tags ("<b>", "</p>", "<br/>") entfernen – "< 5 °C" oder "> 100" bleiben stehen */
function stripTags(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div)>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
}

/** HTML-Reste und Entities aus Texten der Seite entfernen, Leerraum zusammenfassen */
export function cleanText(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  // Tags vor und nach dem Dekodieren entfernen: manche Seiten kodieren HTML doppelt ("&lt;b&gt;")
  return stripTags(decodeEntities(stripTags(String(v))))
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
  let min = 0
  if (iso && s !== 'P' && s !== 'PT') min = n(iso[1]) * 1440 + n(iso[2]) * 60 + n(iso[3]) + n(iso[4]) / 60
  else {
    const plain = /^(\d+)\s*(MIN|MINUTEN|MINUTES)?\.?$/.exec(s)
    if (plain) min = Number(plain[1])
  }
  const rounded = Math.round(min)
  return rounded > 0 ? rounded : undefined
}

/** recipeYield: 4 | "4" | "4 Portionen" | ["4", "4 Portionen"] | "Für 12 Stück" | "2 bis 3 Personen" */
export function parseYield(v: unknown, defaultUnit: string): { amount: number; unit: string } | undefined {
  let best: { amount: number; unit: string } | undefined
  for (const item of list(v)) {
    const s = oneLine(item)
    const m = /(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|bis|to)\s*\d+(?:[.,]\d+)?)?\s*([^,;(]*)/i.exec(s)
    if (!m) continue
    const n = Number(m[1].replace(',', '.'))
    if (!(n > 0)) continue
    // Portionen sind in der Rezeptkiste ganze Zahlen ab 1 ("2,5 Liter" -> 3)
    const amount = Math.max(1, Math.round(n))
    // "Portionen (à 250 g)" -> "Portionen"; Einheit höchstens zwei Wörter
    const unit = m[2].replace(/^(x|×)\s+/i, '').trim().split(/\s+/).slice(0, 2).join(' ')
    if (!best || (!best.unit && unit)) best = { amount, unit }
  }
  return best && { amount: best.amount, unit: best.unit || defaultUnit }
}

/** "18,9 g" -> 18.9; mit thousands: "1,234 calories" -> 1234 */
function numberIn(s: string, thousands = false): number | undefined {
  const m = /(\d[\d.,]*)/.exec(s)
  if (!m) return undefined
  let raw = m[1].replace(/[.,]$/, '')
  if (thousands && /^\d{1,3}([.,]\d{3})+$/.test(raw)) raw = raw.replace(/[.,]/g, '')
  const n = Number(raw.replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

const grams = (v: unknown): number | undefined => {
  const n = numberIn(oneLine(v))
  return n == null ? undefined : Math.round(n * 10) / 10
}

/** "564 kcal", "1500 kJ / 358 kcal", "1000 kJ", "1,234 calories" -> Kilokalorien */
export function parseCalories(v: unknown): number | undefined {
  const s = oneLine(v)
  const kcal = /(\d[\d.,]*)\s*(kcal|kilokalorien|cal\b|calories|kalorien)/i.exec(s)
  if (kcal) return roundOrUndef(numberIn(kcal[1], true))
  const kj = /(\d[\d.,]*)\s*kj/i.exec(s)
  if (kj) {
    const n = numberIn(kj[1], true)
    return n == null ? undefined : Math.round(n / 4.184)
  }
  return roundOrUndef(numberIn(s, true))
}
const roundOrUndef = (n?: number) => (n == null ? undefined : Math.round(n))

function parseNutrition(v: unknown): Nutrition | undefined {
  if (!isObj(v)) return undefined
  const kcal = parseCalories(v.calories)
  const n: Nutrition = {
    ...(kcal != null ? { kcal } : {}),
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

/** Einheiten, wie sie auf deutschen und englischen Rezeptseiten vorkommen (Kleinschreibung, ohne Pluralmarker) */
const UNITS = [
  'g', 'gr', 'gr.', 'kg', 'mg', 'ml', 'cl', 'dl', 'l', 'liter',
  'el', 'tl', 'msp', 'msp.', 'prise', 'prisen', 'pck', 'pck.', 'pkt', 'pkt.', 'päckchen', 'packung', 'packungen', 'pkg.',
  'dose', 'dosen', 'becher', 'bund', 'stück', 'stücke', 'stk', 'stk.', 'zehe', 'zehen',
  'scheibe', 'scheiben', 'tasse', 'tassen', 'glas', 'gläser', 'handvoll', 'würfel',
  'stange', 'stangen', 'stängel', 'stiel', 'stiele', 'zweig', 'zweige',
  'blatt', 'blätter', 'tropfen', 'schuss', 'spritzer', 'kugel', 'kugeln', 'tafel', 'tafeln', 'beutel', 'flasche', 'flaschen',
  'knolle', 'knollen', 'kopf', 'köpfe', 'netz', 'schale', 'schälchen', 'portion', 'portionen',
  'cup', 'cups', 'tbsp', 'tbsp.', 'tsp', 'tsp.', 'oz', 'lb', 'lbs', 'pinch', 'clove', 'cloves', 'can', 'cans', 'slice', 'slices',
  'teaspoon', 'teaspoons', 'tablespoon', 'tablespoons',
]
const UNIT_SET = new Set(UNITS)
/** Schreibweise in der Rezeptkiste */
const UNIT_CANON: Record<string, string> = { el: 'EL', tl: 'TL', gr: 'g', 'gr.': 'g', liter: 'l', msp: 'Msp.', 'msp.': 'Msp.', stk: 'Stück', 'stk.': 'Stück' }

/** Angaben ohne Menge, die vor dem Namen stehen ("n. B. Parmesan", "etwas Salz") */
const VAGUE = /^(n\.\s?b\.?|nach belieben|etwas|evtl\.?|eventuell|optional|some|a little)\s+/i

/** "n. B." / "nach Belieben" vorn oder hinten, auch mit Komma oder in Klammern */
const NB = String.raw`\(?(?:n\.\s?b\.?|nach belieben)\)?`
const NB_HEAD = new RegExp(String.raw`^${NB}(?:,?\s+|$)`, 'i')
const NB_TAIL = new RegExp(String.raw`(?:^|\s*,\s*|\s+)${NB}$`, 'i')

/** "Salz n. B.", "Pfeffer, nach Belieben", "(n.B.) Zucker" -> Text ohne die Angabe; undefined, wenn keine da ist */
export function stripNachBelieben(text: string): string | undefined {
  const s = text.trim()
  const m = NB_HEAD.exec(s) ?? NB_TAIL.exec(s)
  return m ? (s.slice(0, m.index) + s.slice(m.index + m[0].length)).trim() : undefined
}

/** eine Mengenangabe am Anfang: "1,5", "½", "1 ½", "1/2", "1-2" */
const AMOUNT = /^(\d+\s+\d+\s*\/\s*\d+|\d+\s*\/\s*\d+|\d+(?:[.,]\d+)?(?:\s*[¼½¾⅓⅔⅛])?|[¼½¾⅓⅔⅛])(?:\s*(?:-|–|bis)\s*(\d+(?:[.,]\d+)?|[¼½¾⅓⅔⅛]))?(?=\s|[a-zäöü]|$)/i

/**
 * Pluralmarker wie bei Chefkoch: "Zwiebel(n)", "Ei(er)", "Zehe/n".
 * Bei Menge bis 1 Einzahl ("1 Zehe"), sonst Mehrzahl ("2 Zehen", "4 Eier").
 */
const PLURAL_MARKER = /(\p{L})(?:\((n|e|en|er|s|nen)\)|\/(n|e|en|er|s|nen))(?=[\s,.;:)]|$)/gu

function amountValue(s: string): number | undefined {
  const t = s.trim()
  let m = /^(\d+)\s+(\d+)\s*\/\s*(\d+)$/.exec(t)
  if (m) return Number(m[3]) ? Number(m[1]) + Number(m[2]) / Number(m[3]) : undefined
  m = /^(\d+)\s*\/\s*(\d+)$/.exec(t)
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : undefined
  m = /^(\d+(?:[.,]\d+)?)?\s*([¼½¾⅓⅔⅛])?$/.exec(t)
  if (m && (m[1] || m[2])) return (m[1] ? Number(m[1].replace(',', '.')) : 0) + (m[2] ? VULGAR[m[2]] : 0)
  return undefined
}

/** bekannte Einheit am Anfang ("EL", "Pck.", "g." mit überzähligem Punkt) -> [Einheit, Länge] */
function leadingUnit(s: string): [string, number] | undefined {
  const u = /^([^\s,]+)\s*/.exec(s)
  if (!u) return undefined
  const lu = u[1].toLowerCase()
  const key = UNIT_SET.has(lu) ? lu : UNIT_SET.has(lu.replace(/\.$/, '')) ? lu.replace(/\.$/, '') : undefined
  if (!key) return undefined
  const written = key === lu ? u[1] : u[1].slice(0, -1)
  return [UNIT_CANON[key] ?? written, u[0].length]
}

/** "200 g Schinken (roher)" -> { amount: 200, unit: 'g', name: 'Schinken', note: 'roher' } */
export function parseIngredient(line: string): Ingredient | null {
  // Zeilen stammen von fremden Seiten: Länge begrenzen; "1⁄2" (Bruchstrich) wie "1/2"
  let s = oneLine(line).slice(0, 300).replace(/⁄/g, '/').replace(/^[-•*·]\s*/, '')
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
    }
  }
  const plural = amount == null || amount > 1 || notes.length > 0
  s = s.replace(PLURAL_MARKER, (_, last: string, a?: string, b?: string) => last + (plural ? (a ?? b ?? '') : ''))
  if (amount != null) {
    const u = leadingUnit(s)
    if (u) {
      unit = u[0]
      s = s.slice(u[1])
    }
  }
  // "n. B." hinter dem Namen ("Salz n. B.", "Pfeffer, nach Belieben") ist eine Mengenangabe, kein Namensteil
  const nb = stripNachBelieben(s)
  if (nb !== undefined) {
    s = nb
    if (amount == null && !unit) unit = 'n.B.'
    else notes.push('n.B.')
  }

  // Zusätze in Klammern (mit Leerzeichen davor, eine Ebene Verschachtelung) werden zum Hinweis
  s = s.replace(/\s+\(((?:[^()]|\([^()]*\))*)\)/g, (_, inner: string) => {
    if (inner.trim()) notes.unshift(inner.trim())
    return ''
  })
  // nach dem ersten Komma: Hinweis ("Kartoffeln, mehligkochend") – außer bei Aufzählungen
  // ohne Menge wie "Salz, Pfeffer" (großgeschriebenes Hauptwort nach dem Komma)
  const comma = s.indexOf(',')
  if (comma > 0) {
    const rest = s.slice(comma + 1).trim()
    if (!(amount == null && !unit && /^\p{Lu}/u.test(rest))) {
      notes.unshift(rest)
      s = s.slice(0, comma)
    }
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

/**
 * Ein Textblock mit Nummerierung "1. … 2. … 3. …" -> einzelne Schritte.
 * Nur wenn der Text mit 1 beginnt und die Nummern fortlaufen – "mit 2. Lage Butter" bleibt ganz.
 */
function splitNumbered(text: string): string[] | undefined {
  if (!/^1[.)]\s/.test(text)) return undefined
  const parts: string[] = []
  let rest = text.replace(/^1[.)]\s+/, '')
  for (let n = 2; ; n++) {
    const m = new RegExp(`\\s${n}[.)]\\s+`).exec(rest)
    if (!m) break
    parts.push(rest.slice(0, m.index).trim())
    rest = rest.slice(m.index + m[0].length)
  }
  parts.push(rest.trim())
  return parts.length > 1 ? parts.filter(Boolean) : undefined
}

/** recipeInstructions in allen üblichen Formen: Text, Liste von Texten, HowToStep, HowToSection, ItemList */
export function parseInstructions(v: unknown): StepSection[] {
  const sections: StepSection[] = []
  let loose: string[] = []
  const flush = () => {
    if (loose.length) sections.push({ title: '', steps: loose })
    loose = []
  }
  const stepTexts = (x: unknown, depth = 0): string[] => {
    if (typeof x === 'string') {
      // ein einziger Textblock: an Absätzen trennen, Nummerierung nur wenn eindeutig
      return cleanText(x).split(/\n+/).flatMap((p) => splitNumbered(p.trim()) ?? [p.trim()]).filter(Boolean)
    }
    if (isObj(x)) {
      // ListItem mit dem eigentlichen Schritt in "item"
      if (depth < 3 && (isObj(x.item) || typeof x.item === 'string') && x.text == null) return stepTexts(x.item, depth + 1)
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
        if (isObj(x) && Array.isArray(x.itemListElement)) return list(x.itemListElement).flatMap((y) => stepTexts(y))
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

/** Adresse relativ zur Rezeptseite auflösen ("/bilder/x.jpg", "//cdn…/x.jpg"); nur http(s) */
function absoluteUrl(u: unknown, base: string): string | undefined {
  if (typeof u !== 'string' || !u.trim()) return undefined
  try {
    const url = new URL(u.trim(), base)
    return httpUrl(url.href)?.href
  } catch {
    return undefined
  }
}

function imageUrlOf(v: unknown, base: string): string | undefined {
  for (const x of list(v)) {
    const u = absoluteUrl(typeof x === 'string' ? x : isObj(x) ? (x.contentUrl ?? x.url) : undefined, base)
    if (u) return u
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
  const name = oneLine(node.name) || oneLine(meta.title) || t().importRecipe.untitled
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
  const imageUrl = imageUrlOf(node.image, url) ?? absoluteUrl(meta.image, url)
  const author = authorName(node.author)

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
    ...(imageUrl ? { image_credit: { author: author ? `${author} / ${site}` : site, url } } : {}),
  }
  return { recipe, imageUrl }
}

/** schließende Klammern am Ende nur abschneiden, wenn sie nicht zur Adresse gehören */
function trimUrlEnd(u: string): string {
  let s = u.replace(/[.,;:!?'"]+$/, '')
  while (s.endsWith(')') && (s.match(/\)/g) ?? []).length > (s.match(/\(/g) ?? []).length) {
    s = s.slice(0, -1).replace(/[.,;:!?'"]+$/, '')
  }
  return s
}

/** erste Web-Adresse in einem geteilten Text ("Schau mal: https://… ") */
export function findUrl(text: string | null | undefined): string | undefined {
  const m = /https?:\/\/[^\s<>"]+/i.exec(text ?? '')
  const url = m && trimUrlEnd(m[0])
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

/** Fehler des Workers ({ error, code, status }) -> verständliche, übersetzte Meldung */
export function workerErrorMessage(httpStatus: number, data: { error?: string; code?: string; status?: number }): string {
  const m = t().importRecipe
  if (httpStatus === 401) return t().bring.wrongToken
  // ein Worker ohne Import-Endpunkte antwortet mit 404 „Unbekannter Pfad“
  if (httpStatus === 404 && !data.code) return m.workerOutdated
  switch (data.code) {
    case 'invalid_url': return m.invalidUrl
    case 'no_recipe': return m.noRecipe
    case 'unreachable': return m.siteUnreachable
    case 'site_status': return m.siteStatus(data.status ?? 0)
    case 'too_large': return m.tooLarge
    case 'not_image': return t().imageSearch.notImage
    case 'redirects': return m.tooManyRedirects
    case 'ai_missing': return t().aiImport.aiMissing
    case 'ai_quota': return t().aiImport.quota
    case 'ai_bad_output': return t().aiImport.badOutput
    case 'ai_error': return t().aiImport.aiError
  }
  if (httpStatus === 422) return m.noRecipe
  if (httpStatus === 400) return m.invalidUrl
  return data.error ? m.siteError(data.error) : t().bring.workerError(httpStatus)
}

/** Anfrage an den Worker; mit body als POST mit JSON. Fehler kommen als ImportError mit verständlicher Meldung. */
export async function workerFetch(link: BringLink, path: string, signal?: AbortSignal, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(link.url + path, {
      cache: 'no-store',
      signal,
      ...(body === undefined
        ? { headers: { Authorization: `Bearer ${link.token}` } }
        : { method: 'POST', headers: { Authorization: `Bearer ${link.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw new ImportError(t().importRecipe.unreachable)
  }
  if (res.ok) return res
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; status?: number }
  throw new ImportError(workerErrorMessage(res.status, data))
}

/** Rezeptseite über den Worker laden und umwandeln */
export async function importRecipe(link: BringLink, pageUrl: string, signal?: AbortSignal): Promise<ImportedRecipe> {
  const url = findUrl(pageUrl)
  if (!url) throw new ImportError(t().importRecipe.invalidUrl)
  const res = await workerFetch(link, `/recipe?url=${encodeURIComponent(url)}`, signal)
  const data = (await res.json().catch(() => ({}))) as { url?: string; recipes?: unknown[]; meta?: ImportMeta }
  // Seiten mit mehreren Rezepten: das mit den meisten Zutaten
  const nodes = (data.recipes ?? []).filter(isObj)
  const node = nodes.sort((a, b) => list(b.recipeIngredient).length - list(a.recipeIngredient).length)[0]
  if (!node) throw new ImportError(t().importRecipe.noRecipe)
  return fromSchemaRecipe(node, httpUrl(data.url)?.href ?? url, data.meta)
}

/** Bild der Rezeptseite über den Worker laden */
export async function fetchImportImage(link: BringLink, imageUrl: string, signal?: AbortSignal): Promise<Blob> {
  const res = await workerFetch(link, `/image?url=${encodeURIComponent(imageUrl)}`, signal)
  const blob = await res.blob()
  // der Worker prüft den Typ schon; manche Browser liefern hier einen leeren Typ
  if (blob.type && !blob.type.startsWith('image/')) throw new ImportError(t().imageSearch.notImage)
  return blob
}
