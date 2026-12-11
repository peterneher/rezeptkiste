import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { collectionToYaml, dropUndefined, FormatError, markdownToRecipe, recipeToMarkdown, uniqueName, uniqueSlugs, yamlToCollection } from '../../src/lib/format.ts'
import type { Recipe } from '../../src/lib/model.ts'

const recipes = fixture.recipes.map(convertLegacy)
const byName = (n: string) => recipes.find((r) => r.name === n)!
/** Felder, die nur lokal auf dem Gerät existieren */
const persisted = (r: Recipe) => ({ ...r, images: [], lastCooked: undefined })

describe('recipeToMarkdown / markdownToRecipe', () => {
  it.each(recipes.map((r) => [r.name, r]))('Roundtrip ohne Verlust: %s', (_, r) => {
    const md = recipeToMarkdown(r)
    expect(markdownToRecipe(md, r.slug)).toEqual(persisted(r))
  })

  it('schreibt das dokumentierte Format', () => {
    const md = recipeToMarkdown(byName('Schnelles Pesto'))
    expect(md).toMatch(/^---\nid: r-[a-z0-9]{8}\nname: Schnelles Pesto\n/)
    expect(md).toContain('servings: { amount: 4, unit: Portionen }')
    expect(md).toContain('tags: [ Sauce, Schnell ]')
    expect(md).toContain('- { amount: 70, unit: g, name: Mandeln, note: blanchierte }')
    expect(md).toContain('- { unit: n.B., name: Salz }')
    expect(md).toContain('\n---\n\n1. Mandeln rösten.\n2. Alles fein pürieren.\n')
  })

  it('schreibt und liest den Bildnachweis', () => {
    const r: Recipe = { ...byName('Schnelles Pesto'), image_credit: { author: 'Anna: Köchin', license: 'CC BY-SA 4.0', url: 'https://commons.wikimedia.org/wiki/File:Pesto.jpg' } }
    const md = recipeToMarkdown(r)
    expect(md).toMatch(/\nimage_credit: \{ author: "Anna: Köchin", license: CC BY-SA 4\.0, url: .*File:Pesto\.jpg \}\n/)
    expect(markdownToRecipe(md, r.slug)).toEqual(persisted(r))
    // leerer Nachweis fällt weg
    const empty = markdownToRecipe(md.replace(/image_credit: .*\n/, 'image_credit: { author: "" }\n'), r.slug)
    expect(empty.image_credit).toBeUndefined()
  })

  it('schreibt Abschnitte für Zutaten und Schritte', () => {
    const md = recipeToMarkdown(byName('Testbrötchen'))
    expect(md).toContain('  - section: Vorteig\n    items:\n      - { amount: 100, unit: g, name: Mehl }')
    expect(md).toContain('## Hauptteig\n\n1. Alle Zutaten zu einem glatten Teig kneten.\n2. Teig 2 Stunden gehen lassen.')
  })

  it('liest von Hand geschriebene Dateien', () => {
    const md = `---
id: r-handmade
name: Pfannkuchen
servings: { amount: 2, unit: Portionen }
difficulty: 1
diet: [vegetarian, unbekannt]
created: 2026-11-28
ingredients:
  - { amount: 250, unit: g, name: Mehl }
  - { amount: "0,5", unit: l, name: Milch }
  - name: Eier
    amount: 3
---

## Teig

1. Alles verrühren
   und 10 Minuten quellen lassen.
2) Ausbacken.

## Tipps

Mit Apfelmus servieren.
`
    const r = markdownToRecipe(md, 'pfannkuchen')
    expect(r.name).toBe('Pfannkuchen')
    expect(r.diet).toEqual(['vegetarian'])
    expect(r.updated).toBe('2026-11-28')
    expect(r.ingredients).toEqual([{ title: '', items: [
      { amount: 250, unit: 'g', name: 'Mehl' },
      { amount: 0.5, unit: 'l', name: 'Milch' },
      { amount: 3, name: 'Eier' },
    ] }])
    expect(r.steps).toEqual([{ title: 'Teig', steps: ['Alles verrühren\nund 10 Minuten quellen lassen.', 'Ausbacken.'] }])
    expect(r.tips).toBe('Mit Apfelmus servieren.')
  })

  it('verträgt Windows-Zeilenenden und BOM', () => {
    const md = recipeToMarkdown(byName('Linsencurry')).replace(/\n/g, '\r\n')
    expect(markdownToRecipe(String.fromCharCode(0xfeff) + md, 'x').steps[0].steps).toHaveLength(2)
  })

  it('meldet fehlerhafte Dateien verständlich', () => {
    expect(() => markdownToRecipe('nur Text', 'kaputt')).toThrow(FormatError)
    expect(() => markdownToRecipe('---\nname: X\n---\n', 'ohne-id')).toThrow(/ohne-id: Feld "id" fehlt/)
    expect(() => markdownToRecipe('---\nid: [unclosed\n---\n', 'yaml')).toThrow(/YAML-Fehler/)
  })

  it('Portionen als bloße Zahl, unsinnige Werte fallen auf 4 zurück', () => {
    const fm = (servings: string) => markdownToRecipe(`---\nid: r-1\nname: X\nservings: ${servings}\n---\n`, 'x').servings
    expect(fm('6')).toEqual({ amount: 6, unit: 'Portionen' })
    expect(fm('{ amount: 0, unit: Stück }')).toEqual({ amount: 4, unit: 'Stück' })
    expect(fm('{ amount: -2 }').amount).toBe(4)
    expect(fm('{ amount: Infinity }').amount).toBe(4)
    expect(fm('viele').amount).toBe(4)
  })

  it('kurze Strukturen einzeilig, Abschnitte und leere Listen wie gehabt', () => {
    const r: Recipe = {
      ...byName('Testbrötchen'), tags: [], diet: ['vegan'], allergens: [],
      nutrition_per_serving: { kcal: 200 }, image_credit: { author: 'Anna' },
    }
    const md = recipeToMarkdown(r)
    expect(md).toContain('\ndiet: [ vegan ]\n')
    expect(md).toContain('\nnutrition_per_serving: { kcal: 200 }\n')
    expect(md).toContain('\nimage_credit: { author: Anna }\n')
    expect(md).toContain('\ningredients:\n  - section: Vorteig\n    items:\n      - {')
    expect(md).not.toContain('tags:')
    expect(recipeToMarkdown({ ...r, ingredients: [] })).toContain('\ningredients: []\n')
  })

  it('Nährwerte und Bildnachweis: Unlesbares fällt weg', () => {
    const read = (fm: string) => markdownToRecipe(`---\nid: r-1\nname: X\n${fm}\n---\n`, 'x')
    expect(read('nutrition_per_serving: { kcal: "1,5", fat: abc, protein: 3 }').nutrition_per_serving).toEqual({ kcal: 1.5, protein: 3 })
    expect(read('nutrition_per_serving: [1, 2]').nutrition_per_serving).toBeUndefined()
    expect(read('image_credit: { author: 5, url: "  " }').image_credit).toEqual({ author: '5' })
    expect(read('image_credit: Anna').image_credit).toBeUndefined()
  })

  it('Zahlen: "Infinity" gilt nicht als Zahl', () => {
    const r = markdownToRecipe('---\nid: r-1\nname: X\ntime_min: "Infinity"\nnutrition_per_serving: { kcal: "1e999" }\n---\n', 'x')
    expect(r.time_min).toBeUndefined()
    expect(r.nutrition_per_serving).toBeUndefined()
  })
})

describe('Sammlung', () => {
  it('collection.yaml Roundtrip', () => {
    const c = { id: 'familie', name: 'Familie', icon: '🏠', categories: ['Kochen & Braten', 'Snacks'] }
    const y = collectionToYaml(c)
    expect(y).toContain('format: 1')
    expect(yamlToCollection(y, 'familie')).toEqual(c)
  })

  it('vergibt eindeutige Ordnernamen', () => {
    const r = recipes[0]
    const out = uniqueSlugs([r, { ...r, id: 'r-2' }, { ...r, id: 'r-3' }])
    expect(out.map((x) => x.slug)).toEqual([r.slug, `${r.slug}-2`, `${r.slug}-3`])
  })

  it('uniqueName: erster freier Name', () => {
    const taken = new Set(['suppe', 'suppe-2', 'a/image.jpg', 'a/image-4.jpg'])
    const isTaken = (n: string) => taken.has(n)
    expect(uniqueName('kuchen', isTaken)).toBe('kuchen')
    expect(uniqueName('suppe', isTaken)).toBe('suppe-3')
    // eigenes Schema (image.jpg, image-2.jpg …) und eigener Start (nach image-4.jpg weiter mit 5)
    expect(uniqueName('a/image.jpg', isTaken, (n) => `a/image-${n}.jpg`)).toBe('a/image-2.jpg')
    expect(uniqueName('a/image-4.jpg', isTaken, (n) => `a/image-${n}.jpg`, 5)).toBe('a/image-5.jpg')
  })

  it('dropUndefined lässt nur undefined weg', () => {
    expect(dropUndefined({ a: 1, b: undefined, c: '', d: null, e: 0 })).toStrictEqual({ a: 1, c: '', d: null, e: 0 })
  })

  it('eindeutige Ordnernamen auch ohne gesetzten slug', () => {
    const r = { ...recipes[0], slug: '', name: 'Suppe' }
    expect(uniqueSlugs([r, { ...r, id: 'r-2' }]).map((x) => x.slug)).toEqual(['suppe', 'suppe-2'])
  })
})
