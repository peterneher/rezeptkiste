import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { exportName, imageExt, ingredientLine, recipeToSchema, recipeToText, repoFiles, schemaFiles } from '../../src/lib/export.ts'
import { markdownToRecipe, yamlToCollection } from '../../src/lib/format.ts'
import { parsePantry, parsePlanFile, parseShopping } from '../../src/lib/sync/files.ts'
import { fromSchemaRecipe } from '../../src/lib/recipeImport.ts'
import type { Collection, Recipe } from '../../src/lib/model.ts'
import type { CollectionData } from '../../src/lib/sync/engine.ts'
import { today } from '../../src/lib/model.ts'

const recipes = fixture.recipes.map(convertLegacy)

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])
const images: Record<string, Uint8Array> = { a: JPEG, b: PNG }
const readImage = async (key: string) => images[key]

const pesto: Recipe = {
  id: 'r-pesto123',
  slug: 'mandel-pesto',
  name: 'Mandel-Pesto',
  description: 'Fruchtiges Pesto.',
  category: 'Saucen & Dips',
  servings: { amount: 4, unit: 'Portionen' },
  time_min: 75,
  difficulty: 2,
  tags: ['Sauce', 'Italienisch'],
  diet: ['vegan', 'gluten-free', 'low-carb'],
  allergens: ['nuts'],
  nutrition_per_serving: { kcal: 209, fat: 18, carbs: 4, protein: 6 },
  source: 'https://www.example.de/pesto',
  created: '2026-11-01',
  updated: '2026-11-28',
  ingredients: [
    { title: '', items: [{ amount: 200, unit: 'g', name: 'Tomaten' }, { amount: 70, unit: 'g', name: 'Mandeln', note: 'blanchiert' }, { unit: 'n.B.', name: 'Salz' }] },
    { title: 'Zum Servieren', items: [{ amount: 0.5, name: 'Zitrone' }] },
  ],
  steps: [
    { title: '', steps: ['Mandeln rösten.', 'Alles pürieren.'] },
    { title: 'Servieren', steps: ['Mit Zitrone abschmecken.'] },
  ],
  tips: 'Hält eine Woche.',
  images: ['a', 'missing', 'b'],
}

const collection: Collection = { id: 'familie', name: 'Familie Müller', icon: '🏠', categories: ['Saucen & Dips'] }
const data: CollectionData = {
  recipes: [pesto, ...recipes],
  plan: { '2026-11-23': [{ id: 'p-aaaaaaaa', meal: 'Abendessen', recipe: pesto.id, servings: 4 }] },
  shopping: [{ id: 's-aaaaaaaa', name: 'Mandeln', amount: 70, unit: 'g', done: false, recipes: [pesto.id] }],
  pantry: ['Salz', 'Wasser'],
}

const text = (d: Uint8Array | string) => (typeof d === 'string' ? d : new TextDecoder().decode(d))

describe('imageExt', () => {
  it('erkennt JPEG, PNG und WebP', () => {
    expect(imageExt(JPEG)).toBe('jpg')
    expect(imageExt(PNG)).toBe('png')
    expect(imageExt(WEBP)).toBe('webp')
    expect(imageExt(new Uint8Array([1, 2, 3]))).toBe('jpg')
  })
})

describe('exportName', () => {
  it('macht aus dem Namen einen sicheren Dateinamen', () => {
    expect(exportName('Familie Müller', 'zip')).toBe('familie-mueller.zip')
    expect(exportName('Familie Müller', 'zip', true)).toBe(`familie-mueller-${today()}.zip`)
  })
})

describe('repoFiles (Rezeptkiste-Format)', () => {
  it('legt die Dateien wie im Sammlungs-Repo an', async () => {
    const files = await repoFiles(collection, data, readImage)
    const paths = files.map((f) => f.path)
    expect(paths.slice(0, 2)).toEqual(['collection.yaml', 'FORMAT.md'])
    expect(paths).toContain('recipes/mandel-pesto/recipe.md')
    // fehlendes Bild übersprungen, Nummerierung ohne Lücke, Endung nach Inhalt
    expect(paths).toContain('recipes/mandel-pesto/image.jpg')
    expect(paths).toContain('recipes/mandel-pesto/image-2.png')
    expect(paths.filter((p) => p.startsWith('recipes/mandel-pesto/'))).toHaveLength(3)
    expect(paths).toContain('plans/2026-W48.yaml')
    expect(paths).toContain('shopping-list.yaml')
    expect(paths).toContain('pantry.yaml')
    expect(paths.filter((p) => p.endsWith('/recipe.md'))).toHaveLength(data.recipes.length)
    expect(text(files[1].data)).toContain('# Rezeptkiste – Datenformat')
  })

  it('lässt sich mit den Lesern der App verlustfrei zurücklesen', async () => {
    const files = Object.fromEntries((await repoFiles(collection, data, readImage)).map((f) => [f.path, f.data]))
    expect(yamlToCollection(text(files['collection.yaml']), 'familie')).toEqual(collection)
    expect(markdownToRecipe(text(files['recipes/mandel-pesto/recipe.md']), 'mandel-pesto')).toEqual({ ...pesto, images: [] })
    expect(parsePlanFile(text(files['plans/2026-W48.yaml']))).toEqual(data.plan)
    expect(parseShopping(text(files['shopping-list.yaml']))).toEqual(data.shopping)
    expect(parsePantry(text(files['pantry.yaml']))).toEqual(data.pantry)
  })

  it('ohne bearbeitete Vorratsliste keine pantry.yaml (dann gilt die Standardliste)', async () => {
    const files = await repoFiles(collection, { ...data, pantry: undefined }, readImage)
    expect(files.map((f) => f.path)).not.toContain('pantry.yaml')
  })

  it('doppelte Ordnernamen werden eindeutig', async () => {
    const twin = { ...pesto, id: 'r-twin1234', images: [] }
    const files = await repoFiles(collection, { ...data, recipes: [pesto, twin] }, readImage)
    const recipesMd = files.map((f) => f.path).filter((p) => p.endsWith('recipe.md'))
    expect(recipesMd).toEqual(['recipes/mandel-pesto/recipe.md', 'recipes/mandel-pesto-2/recipe.md'])
  })
})

describe('recipeToSchema (schema.org)', () => {
  const s = recipeToSchema(pesto)

  it('schreibt die üblichen schema.org-Felder', () => {
    expect(s).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Mandel-Pesto',
      recipeCategory: 'Saucen & Dips',
      keywords: 'Sauce, Italienisch, Saucen & Dips',
      recipeYield: 4,
      totalTime: 'PT1H15M',
      recipeIngredient: ['200 g Tomaten', '70 g Mandeln, blanchiert', 'n.B. Salz', '0.5 Zitrone'],
      recipeInstructions: ['Mandeln rösten.', 'Alles pürieren.', 'Servieren: Mit Zitrone abschmecken.'],
      nutrition: { '@type': 'NutritionInformation', calories: '209 kcal', fatContent: '18 g', carbohydrateContent: '4 g', proteinContent: '6 g' },
      suitableForDiet: ['https://schema.org/VeganDiet', 'https://schema.org/GlutenFreeDiet'],
      url: 'https://www.example.de/pesto',
      dateCreated: '2026-11-01',
      dateModified: '2026-11-28',
    })
    expect(s.description).toBe('Fruchtiges Pesto.\n\nTipps: Hält eine Woche.')
  })

  it('andere Portionseinheiten bleiben als Text erhalten', () => {
    expect(recipeToSchema({ ...pesto, servings: { amount: 1, unit: 'Kuchen' } }).recipeYield).toBe('1 Kuchen')
  })

  it('lässt leere Felder weg', () => {
    const bare: Recipe = { ...pesto, description: undefined, tips: undefined, category: undefined, tags: [], diet: [], time_min: undefined, nutrition_per_serving: undefined, source: undefined }
    const o = recipeToSchema(bare)
    for (const k of ['description', 'recipeCategory', 'keywords', 'totalTime', 'nutrition', 'suitableForDiet', 'url']) expect(o).not.toHaveProperty(k)
  })

  it('wird vom eigenen schema.org-Import wieder verstanden', () => {
    const back = fromSchemaRecipe(s, 'https://www.example.de/pesto').recipe
    expect(back.name).toBe(pesto.name)
    expect(back.servings).toEqual(pesto.servings)
    expect(back.time_min).toBe(75)
    expect(back.diet).toEqual(['vegan', 'gluten-free'])
    expect(back.nutrition_per_serving).toEqual(pesto.nutrition_per_serving)
    expect(back.ingredients[0].items.map((i) => [i.amount, i.unit, i.name])).toContainEqual([70, 'g', 'Mandeln'])
    expect(back.steps.flatMap((x) => x.steps)).toHaveLength(3)
  })
})

describe('schemaFiles', () => {
  it('ein Ordner pro Rezept mit recipe.json und Hauptbild full.jpg', async () => {
    const files = await schemaFiles([pesto, { ...pesto, id: 'r-ohnebild', slug: 'ohne-bild', name: 'Ohne Bild', images: [] }], readImage)
    expect(files.map((f) => f.path)).toEqual(['mandel-pesto/recipe.json', 'mandel-pesto/full.jpg', 'ohne-bild/recipe.json'])
    expect(JSON.parse(text(files[0].data)).name).toBe('Mandel-Pesto')
  })
})

describe('ingredientLine', () => {
  it('Menge mit Dezimalpunkt, ohne Menge nur Name', () => {
    expect(ingredientLine({ amount: 1.5, unit: 'kg', name: 'Mehl' })).toBe('1.5 kg Mehl')
    expect(ingredientLine({ amount: 1 / 3, unit: 'TL', name: 'Zimt' })).toBe('0.333 TL Zimt')
    expect(ingredientLine({ name: 'Pfeffer', note: 'frisch gemahlen' })).toBe('Pfeffer, frisch gemahlen')
  })
})

describe('recipeToText', () => {
  it('lesbarer Text mit Abschnitten, umgerechnet auf die Portionen', () => {
    const txt = recipeToText(pesto, 8)
    expect(txt).toBe([
      'Mandel-Pesto',
      'Fruchtiges Pesto.',
      '',
      '8 Portionen · 1 h 15 min · leicht',
      '',
      'ZUTATEN',
      '• 400 g Tomaten',
      '• 140 g Mandeln, blanchiert',
      '• n.B. Salz',
      '',
      'Zum Servieren:',
      '• 1 Zitrone',
      '',
      'ZUBEREITUNG',
      '1. Mandeln rösten.',
      '2. Alles pürieren.',
      '',
      'Servieren:',
      '3. Mit Zitrone abschmecken.',
      '',
      'TIPPS',
      'Hält eine Woche.',
      '',
      'Quelle: https://www.example.de/pesto',
      '',
    ].join('\n'))
  })

  it('ohne Portionsangabe: Originalmengen', () => {
    expect(recipeToText(pesto)).toContain('• 200 g Tomaten')
  })
})
