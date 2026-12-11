// Export einzelner Rezepte und ganzer Sammlungen (docs/FUNKTIONEN.md → Exportieren)
// - Rezeptkiste-Format: genau die Dateien eines Sammlungs-Repos (docs/FORMAT.md), als ZIP
// - schema.org/Recipe: ein Ordner pro Rezept mit recipe.json + full.jpg (Aufbau wie Nextcloud
//   Kochbuch) – lesen u. a. Nextcloud Kochbuch, Mealie und Tandoor
// - Text: zum Teilen per Messenger/E-Mail
import type { CollectionData } from './sync/engine.ts'
import type { Collection, Diet, Ingredient, Recipe } from './model.ts'
import { allIngredients, slugify, today } from './model.ts'
import { collectionToYaml, dropUndefined, recipeToMarkdown, uniqueSlugs } from './format.ts'
import {
  COLLECTION_PATH, imagePath, PANTRY_PATH, pantryToText, planToFiles, recipeFolder, recipePath, SHOPPING_PATH, shoppingToText,
} from './sync/files.ts'
import { difficultyLabel, formatTime } from './labels.ts'
import { formatAmount, scaleFactor } from './scale.ts'
import { t } from './i18n.ts'
// statisch, nicht nachgeladen: Der Export soll auch offline ohne Service Worker klappen (wenige KB)
import formatDoc from '../../docs/FORMAT.md?raw'
import type { ZipEntry } from './zip.ts'

/** liest ein Bild aus dem Bildspeicher der App; undefined = fehlt */
export type ReadImage = (key: string) => Promise<Uint8Array | undefined>

/** Dateiendung nach den ersten Bytes – die App speichert JPEGs, ältere Daten können anders sein */
export function imageExt(bytes: Uint8Array): 'jpg' | 'png' | 'webp' {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png'
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45) return 'webp'
  return 'jpg'
}

/** Dateiname für einen Export: „mandel-pesto.md“, „familie-2026-11-29.zip“ */
export function exportName(name: string, ext: string, dated = false) {
  return `${slugify(name)}${dated ? `-${today()}` : ''}.${ext}`
}

const byName = (a: Recipe, b: Recipe) => a.name.localeCompare(b.name, 'de')

// ---------- Rezeptkiste-Format (Repo) ----------

/** alle Dateien eines Sammlungs-Repos – entpackt direkt in ein neues Repo legbar */
export async function repoFiles(c: Collection, data: CollectionData, readImage: ReadImage): Promise<ZipEntry[]> {
  const files: ZipEntry[] = [
    { path: COLLECTION_PATH, data: collectionToYaml(c) },
    { path: 'FORMAT.md', data: formatDoc },
  ]
  for (const r of uniqueSlugs([...data.recipes].sort(byName))) {
    files.push({ path: recipePath(r.slug), data: recipeToMarkdown(r) })
    // fehlende Bilder überspringen, Nummerierung ohne Lücke
    const images = (await Promise.all(r.images.map((key) => readImage(key)))).filter((b): b is Uint8Array => !!b)
    images.forEach((bytes, i) => files.push({ path: imagePath(recipeFolder(r.slug), i + 1, imageExt(bytes)), data: bytes }))
  }
  for (const [path, text] of Object.entries(planToFiles(data.plan))) files.push({ path, data: text })
  files.push({ path: SHOPPING_PATH, data: shoppingToText(data.shopping) })
  if (data.pantry) files.push({ path: PANTRY_PATH, data: pantryToText(data.pantry) })
  return files
}

// ---------- schema.org/Recipe ----------

const SCHEMA_DIETS: Partial<Record<Diet, string>> = {
  vegan: 'https://schema.org/VeganDiet',
  vegetarian: 'https://schema.org/VegetarianDiet',
  'gluten-free': 'https://schema.org/GlutenFreeDiet',
  'lactose-free': 'https://schema.org/LowLactoseDiet',
}

/** Zahl ohne Tausenderpunkt, Dezimalpunkt – lesen andere Apps am zuverlässigsten */
const plainNumber = (n: number) => String(Math.round(n * 1000) / 1000)

/** Zutat als eine Zeile: „70 g Mandeln, blanchiert“ */
export function ingredientLine(i: Ingredient) {
  return [i.amount != null ? plainNumber(i.amount) : '', i.unit ?? '', i.name].filter(Boolean).join(' ') + (i.note ? `, ${i.note}` : '')
}

/** ISO-8601-Dauer mit Stunden und Minuten („PT1H30M“, „PT0H45M“) – so verstehen es auch strenge Leser */
const duration = (min: number) => `PT${Math.floor(min / 60)}H${min % 60}M`

/**
 * Rezept als schema.org/Recipe (JSON-LD). Schritte als einfache Texte – das lesen alle Apps;
 * Abschnittsüberschriften stehen vor dem ersten Schritt des Abschnitts. Tipps hängen an der
 * Beschreibung, weil schema.org kein eigenes Feld dafür hat.
 */
export function recipeToSchema(r: Recipe): Record<string, unknown> {
  const steps = r.steps.flatMap((s) => s.steps.map((text, i) => (i === 0 && s.title ? `${s.title}: ${text}` : text)))
  const description = [r.description, r.tips && `${t().recipe.tips}: ${r.tips}`].filter(Boolean).join('\n\n')
  const n = r.nutrition_per_serving
  const nutrition = n && {
    '@type': 'NutritionInformation',
    ...(n.kcal != null ? { calories: `${n.kcal} kcal` } : {}),
    ...(n.fat != null ? { fatContent: `${n.fat} g` } : {}),
    ...(n.carbs != null ? { carbohydrateContent: `${n.carbs} g` } : {}),
    ...(n.protein != null ? { proteinContent: `${n.protein} g` } : {}),
  }
  const diets = r.diet.map((d) => SCHEMA_DIETS[d]).filter(Boolean)
  const keywords = [...new Set([...r.tags, ...(r.category ? [r.category] : [])])]
  return dropUndefined({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    identifier: r.id,
    name: r.name,
    description: description || undefined,
    recipeCategory: r.category,
    keywords: keywords.length ? keywords.join(', ') : undefined,
    recipeYield: r.servings.unit === 'Portionen' ? r.servings.amount : `${r.servings.amount} ${r.servings.unit}`,
    totalTime: r.time_min ? duration(r.time_min) : undefined,
    recipeIngredient: allIngredients(r).map(ingredientLine),
    recipeInstructions: steps,
    nutrition,
    suitableForDiet: diets.length ? diets : undefined,
    url: r.source,
    dateCreated: r.created,
    dateModified: r.updated,
  })
}

/** ein Ordner pro Rezept: <slug>/recipe.json und <slug>/full.jpg (Hauptbild) */
export async function schemaFiles(recipes: Recipe[], readImage: ReadImage): Promise<ZipEntry[]> {
  const files: ZipEntry[] = []
  for (const r of uniqueSlugs([...recipes].sort(byName))) {
    files.push({ path: `${r.slug}/recipe.json`, data: JSON.stringify(recipeToSchema(r), null, 2) + '\n' })
    const bytes = r.images[0] ? await readImage(r.images[0]) : undefined
    if (bytes) files.push({ path: `${r.slug}/full.${imageExt(bytes)}`, data: bytes })
  }
  return files
}

// ---------- Text ----------

/** Rezept als lesbarer Text für Messenger & Co., umgerechnet auf die gewählten Portionen */
export function recipeToText(r: Recipe, servings = r.servings.amount): string {
  const m = t()
  const factor = scaleFactor(r.servings.amount, servings)
  const out: string[] = [r.name]
  if (r.description) out.push(r.description)
  const facts = [
    `${servings} ${r.servings.unit}`,
    r.time_min ? formatTime(r.time_min) : '',
    r.difficulty ? difficultyLabel(r.difficulty) : '',
  ].filter(Boolean)
  out.push('', facts.join(' · '))

  out.push('', m.recipe.ingredients.toUpperCase())
  for (const s of r.ingredients) {
    if (s.title) out.push('', `${s.title}:`)
    for (const i of s.items) {
      const a = formatAmount(i, factor)
      const amount = [a.amount, a.unit].filter(Boolean).join(' ')
      out.push(`• ${amount ? amount + ' ' : ''}${i.name}${i.note ? `, ${i.note}` : ''}`)
    }
  }

  out.push('', m.recipe.steps.toUpperCase())
  let n = 0
  for (const s of r.steps) {
    if (s.title) out.push('', `${s.title}:`)
    for (const step of s.steps) out.push(`${++n}. ${step}`)
  }

  if (r.tips) out.push('', m.recipe.tips.toUpperCase(), r.tips)
  if (r.source) out.push('', `${m.recipe.source} ${r.source}`)
  return out.join('\n') + '\n'
}
