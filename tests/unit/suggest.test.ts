import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BringLink } from '../../src/lib/bring.ts'
import { fromDraft, toDraft } from '../../src/lib/edit.ts'
import { blankRecipe } from '../../src/lib/edit.ts'
import type { Ingredient, Recipe } from '../../src/lib/model.ts'
import { candidates, knownGrams, loadFoods, nutritionPerServing } from '../../src/lib/nutrition.ts'
import { FOODS, SOURCE } from '../../src/lib/nutritionData.ts'
import {
  applySuggestions, availableKeys, detailsRequest, missingKeys, parseDetails, suggestDetails, unmatched,
} from '../../src/lib/suggest.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { detailsPrompt, handle } from '../../bring-proxy/worker.js'

const { foods } = await loadFoods()
const byName = (name: string) => foods.find((f) => f.name === name)!
const top = (name: string, n = 1) => candidates(foods, name, n).map((f) => f.name)

describe('Nährwerttabelle', () => {
  it('enthält die Grundzutaten mit Werten pro 100 g und Quellenangabe', () => {
    expect(FOODS.length).toBeGreaterThan(1000)
    expect(SOURCE).toMatch(/Schweizer Nährwertdatenbank V [\d.]+, Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV/)
    expect(byName('Zucker, weiss')).toMatchObject({ kcal: 400, fat: 0, protein: 0 })
    expect(byName('Hühnerei, ganz, roh').kcal).toBeGreaterThan(100)
    expect(byName('Vollrahm, UHT').density).toBeGreaterThan(0.9)
    // keine fertigen Gerichte
    expect(foods.some((f) => /Älplermagronen/.test(f.name))).toBe(false)
  })
})

describe('candidates', () => {
  it('findet das Lebensmittel zu üblichen Zutaten – auch im Plural und mit deutschen statt Schweizer Begriffen', () => {
    expect(top('Mehl')[0]).toMatch(/^Mehl/)
    expect(top('Weizenmehl')).toEqual(['Mehl, hell (Durchschnitt)'])
    expect(top('Eier')).toEqual(['Hühnerei, ganz, roh'])
    expect(top('Eigelb')).toEqual(['Hühnereigelb, roh (Eidotter)'])
    expect(top('Zwiebeln')).toEqual(['Zwiebel, roh'])
    expect(top('Knoblauchzehen')).toEqual(['Knoblauch, roh'])
    expect(top('Kartoffeln')).toEqual(['Kartoffel, geschält, roh'])
    expect(top('Äpfel')).toEqual(['Apfel, roh'])
    expect(top('Sahne')[0]).toMatch(/^Vollrahm/)
    expect(top('Saure Sahne')).toEqual(['Sauerrahm'])
    expect(top('Hähnchenbrust')[0]).toMatch(/^Poulet, Brust/)
    expect(top('Möhren')).toEqual(['Karotte, roh'])
    expect(top('Brokkoli')).toEqual(['Broccoli, roh'])
    expect(top('Walnüsse')).toEqual(['Baumnuss'])
    expect(top('Champignons')).toEqual(['Champignon, roh'])
    expect(top('Lachsfilet')[0]).toMatch(/^Lachs/)
    expect(top('Öl')).toEqual(['Rapsöl'])
  })

  it('Paprika: Schote oder Gewürz; Farbwörter entscheiden nicht', () => {
    expect(top('Paprika')[0]).toMatch(/^Peperoni/)
    expect(top('Paprikapulver')).toEqual(['Paprika (Gewürz)'])
    expect(top('rote Linsen')[0]).toMatch(/^Linse/)
  })

  it('bietet die passende Sorte unter den Vorschlägen an (die KI wählt)', () => {
    expect(top('Spaghetti', 8)).toContain('Teigwaren ohne Ei, trocken')
    expect(top('Zucker', 8)).toContain('Zucker, weiss')
  })

  it('genauer Treffer im Synonym schlägt Teilwörter; bei Gleichstand die Grundform', () => {
    expect(top('Weißwein')[0]).toMatch(/^Wein weiss/)
    expect(top('Joghurt')).toEqual(['Joghurt, nature'])
  })

  it('Brühe, Fond und Wasser bekommen bewusst keine Auswahl (sonst „Brühwurst“ oder „Gemüse, roh“)', () => {
    for (const n of ['Brühe', 'Gemüsebrühe', 'Hühnerbrühe', 'Bouillon', 'Kalbsfond', 'Wasser', 'Mineralwasser']) expect(candidates(foods, n)).toEqual([])
    // „Kirschwasser“ ist Schnaps – das gibt es in der Tabelle
    expect(top('Kirschwasser')).toEqual(['Kirsch'])
  })

  it('ohne verwertbare Wörter keine Vorschläge', () => {
    expect(candidates(foods, '')).toEqual([])
    expect(candidates(foods, 'etwas frisch')).toEqual([])
  })
})

describe('knownGrams', () => {
  const rahm = byName('Vollrahm, UHT')
  it('rechnet Gewichte und Volumen um, Volumen mit Dichte', () => {
    expect(knownGrams({ amount: 250, unit: 'g' })).toBe(250)
    expect(knownGrams({ amount: 1.5, unit: 'kg' })).toBe(1500)
    expect(knownGrams({ amount: 2, unit: 'dl' }, rahm)).toBeCloseTo(200 * rahm.density!)
    expect(knownGrams({ amount: 0.5, unit: 'l' }, byName('Milch (Durchschnitt)'))).toBeGreaterThan(500)
  })
  it('Volumen ohne bekannte Dichte schätzt die KI („250 ml Mehl“ wiegt nicht 250 g)', () => {
    expect(byName('Mehl (Durchschnitt)').density).toBeUndefined()
    expect(knownGrams({ amount: 250, unit: 'ml' }, byName('Mehl (Durchschnitt)'))).toBeUndefined()
    expect(knownGrams({ amount: 0.5, unit: 'l' })).toBeUndefined()
  })
  it('Stück, Löffel, Prisen und fehlende Mengen schätzt die KI', () => {
    expect(knownGrams({ amount: 2, unit: 'EL' })).toBeUndefined()
    expect(knownGrams({ amount: 1 })).toBeUndefined()
    expect(knownGrams({ unit: 'g' })).toBeUndefined()
  })
})

describe('nutritionPerServing', () => {
  it('summiert Gewicht × Wert pro 100 g und teilt durch die Portionen', () => {
    const zucker = byName('Zucker, weiss')
    const butter = byName('Butter, gesalzen')
    const n = nutritionPerServing([{ food: zucker, grams: 200 }, { food: butter, grams: 100 }], 4)!
    expect(n.kcal).toBe(Math.round((400 * 2 + butter.kcal) / 4))
    expect(n.fat).toBe(Math.round(butter.fat / 4))
    expect(n.carbs).toBe(Math.round((zucker.carbs * 2 + butter.carbs) / 4))
    expect(nutritionPerServing([], 4)).toBeUndefined()
    expect(nutritionPerServing([{ food: zucker, grams: 10 }], 0)).toBeUndefined()
  })
})

// ---------- Vorschläge ----------

const RECIPE: Recipe = {
  ...blankRecipe(),
  name: 'Apfelkuchen',
  servings: { amount: 12, unit: 'Stück' },
  ingredients: [{ title: '', items: [
    { amount: 250, unit: 'g', name: 'Mehl' },
    { amount: 3, name: 'Eier' },
    { amount: 1, unit: 'kg', name: 'Äpfel' },
    { amount: 1, unit: 'Prise', name: 'Zauberpulver' },
    { name: 'Wasser' },
  ] }],
  steps: [{ title: '', steps: ['Teig kneten.', 'Backen.'] }],
}
const fields = fromDraft(toDraft(RECIPE)).fields!

describe('detailsRequest und parseDetails', () => {
  const { items, cands, body } = detailsRequest(fields, foods, ['Kuchen', 'Hauptgerichte'])

  it('schickt pro Zutat die Zeile und eine Auswahl aus der Tabelle', () => {
    expect(body.name).toBe('Apfelkuchen')
    expect(body.servings).toBe('12 Stück')
    expect(body.ingredients[0].line).toBe('250 g Mehl')
    expect(body.ingredients[1].candidates[0]).toEqual([byName('Hühnerei, ganz, roh').id, 'Hühnerei, ganz, roh'])
    expect(body.ingredients[0].candidates.length).toBeLessThanOrEqual(8)
    expect(body.steps).toEqual(['Teig kneten.', 'Backen.'])
    expect(body.categories).toEqual(['Kuchen', 'Hauptgerichte'])
  })

  const mehl = cands[0][0]
  const ei = byName('Hühnerei, ganz, roh')
  const apfel = byName('Apfel, roh')
  const answer = {
    difficulty: 2, time_min: 74.6, category: 'kuchen', tags: ['Kuchen', ' Herbst ', 'Kuchen', 'x'.repeat(40)],
    diet: ['vegetarian', 'unbekannt'], allergens: ['gluten', 'egg', 'poison'],
    ingredients: [
      { i: 1, food: mehl.id, grams: 999 }, // g aus der Zeile zählt, nicht die Schätzung
      { i: 2, food: ei.id, grams: 165 },
      { i: 3, food: 123456789, grams: 1000 }, // erfundene ID
      { i: 4, food: 0, grams: 0.5 },
      { i: 5, food: 0, grams: 0 },
    ],
  }
  const s = parseDetails(answer, items, cands, 12, ['Kuchen', 'Hauptgerichte'], 'Quelle')

  it('prüft die Antwort: nur bekannte Werte, Kategorie aus der Liste, IDs nur aus der eigenen Auswahl', () => {
    expect(s.difficulty).toBe(2)
    expect(s.time_min).toBe(75)
    expect(s.category).toBe('Kuchen')
    expect(s.tags).toEqual(['Kuchen', 'Herbst'])
    expect(s.diet).toEqual(['vegetarian'])
    expect(s.allergens).toEqual(['gluten', 'egg'])
    expect(s.matches.map((m) => [m.food?.name, m.grams, m.exact])).toEqual([
      [mehl.name, 250, true],
      [ei.name, 165, false],
      [undefined, 1000, true],
      [undefined, 0.5, false],
      [undefined, 0, false],
    ])
    // Äpfel ohne gültige Zuordnung fehlen bei den Nährwerten – die App sagt das
    expect(unmatched(s).map((m) => m.line)).toEqual(['1 kg Äpfel'])
    expect(apfel).toBeTruthy()
  })

  it('rechnet die Nährwerte pro Stück selbst aus der Tabelle', () => {
    expect(s.nutrition).toEqual({
      kcal: Math.round((mehl.kcal * 2.5 + ei.kcal * 1.65) / 12),
      fat: Math.round((mehl.fat * 2.5 + ei.fat * 1.65) / 12),
      carbs: Math.round((mehl.carbs * 2.5 + ei.carbs * 1.65) / 12),
      protein: Math.round((mehl.protein * 2.5 + ei.protein * 1.65) / 12),
    })
  })

  it('unbrauchbare Antwort: verständlicher Fehler', () => {
    expect(() => parseDetails(null, items, cands, 12, [], '')).toThrow('keine verwertbare Antwort')
    const empty = parseDetails({ difficulty: 7, time_min: -3, category: 'Suppe', tags: 'x', diet: null }, items, cands, 12, ['Kuchen'], '')
    expect(empty).toMatchObject({ tags: [], diet: [], allergens: [] })
    expect(empty.difficulty).toBeUndefined()
    expect(empty.category).toBeUndefined()
    expect(empty.nutrition).toBeUndefined()
    // 0,3 min wird zu 0 gerundet – kein leerer Zeit-Vorschlag
    expect(parseDetails({ time_min: 0.3 }, items, cands, 12, [], '').time_min).toBeUndefined()
  })

  it('nicht mitgerechnet: ohne Lebensmittel oder ohne Gewicht – Wasser (0 g) und Kleinstmengen nicht', () => {
    const water: Ingredient[] = [
      { amount: 500, unit: 'ml', name: 'Wasser' },
      { amount: 2, unit: 'EL', name: 'Butter' },
      { amount: 1, unit: 'l', name: 'Gemüsebrühe' },
      { amount: 1, unit: 'Prise', name: 'Pfeffer' },
    ]
    const c = water.map((i) => candidates(foods, i.name, 8))
    const butter = c[1][0]
    const s = parseDetails({ ingredients: [
      { i: 1, food: 0, grams: 0 },
      { i: 2, food: butter.id, grams: 'viel' }, // Lebensmittel, aber kein brauchbares Gewicht
      { i: 3, food: 0, grams: 1000 },
      { i: 4, food: 0, grams: 0.2 },
    ] }, water, c, 4, [], '')
    expect(s.matches[0]).toMatchObject({ grams: 0, exact: false })
    expect(unmatched(s).map((m) => m.line)).toEqual(['2 EL Butter', '1 l Gemüsebrühe'])
    expect(s.nutrition).toBeUndefined()
  })
})

describe('missingKeys und applySuggestions', () => {
  const s = {
    difficulty: 2 as const, time_min: 75, category: 'Kuchen', tags: ['Kuchen', 'Herbst'], diet: ['vegetarian' as const],
    allergens: ['gluten' as const, 'egg' as const], nutrition: { kcal: 250, fat: 9, carbs: 35, protein: 5 }, matches: [], source: '',
  }

  it('übernimmt nur gewählte Vorschläge und nur in leere Felder', () => {
    const d = { ...toDraft(RECIPE), time: '40', diet: ['vegan' as const] }
    expect(missingKeys(d)).toEqual(['difficulty', 'category', 'tags', 'allergens', 'nutrition'])
    expect(availableKeys(s, missingKeys(d))).toEqual(['difficulty', 'category', 'tags', 'allergens', 'nutrition'])
    const next = applySuggestions(d, s, ['difficulty', 'time', 'diet', 'tags', 'nutrition'])
    expect(next.difficulty).toBe(2)
    expect(next.time).toBe('40')
    expect(next.diet).toEqual(['vegan'])
    expect(next.tags).toBe('Kuchen, Herbst')
    expect(next.category).toBe('')
    expect(next.allergens).toEqual([])
    expect([next.kcal, next.fat, next.carbs, next.protein]).toEqual(['250', '9', '35', '5'])
  })

  it('ein einziger eingetragener Nährwert zählt als ausgefüllt', () => {
    expect(missingKeys({ ...toDraft(RECIPE), kcal: '300' })).not.toContain('nutrition')
  })
})

describe('suggestDetails', () => {
  const LINK: BringLink = { url: 'https://w.example', token: 'geheim', list: 'l', listName: 'L' }
  afterEach(() => vi.unstubAllGlobals())

  it('fragt /ai/details und wertet die Antwort aus', async () => {
    const calls: { url: string; body: { ingredients: { line: string }[] } }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ details: { difficulty: 1, time_min: 30, category: '', tags: [], diet: [], allergens: ['gluten'], ingredients: [] } }))
    })
    const s = await suggestDetails(LINK, fields, [])
    expect(calls[0].url).toBe('https://w.example/ai/details')
    expect(calls[0].body.ingredients.map((x) => x.line)).toEqual(['250 g Mehl', '3 Eier', '1 kg Äpfel', '1 Prise Zauberpulver', 'Wasser'])
    expect(s.allergens).toEqual(['gluten'])
    expect(s.source).toMatch(/Schweizer Nährwertdatenbank/)
  })
})

// ---------- Worker ----------

const ORIGIN = 'https://peterneher.github.io'
const ENV = { APP_TOKEN: 'app-geheim', ALLOWED_ORIGINS: ORIGIN }
const post = (body: unknown) => new Request('https://w.example/ai/details', {
  method: 'POST', headers: { Origin: ORIGIN, Authorization: `Bearer ${ENV.APP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('Worker /ai/details', () => {
  const body = {
    name: 'Apfelkuchen', servings: '12 Stück', categories: ['Kuchen'],
    ingredients: [{ line: '250 g Mehl', candidates: [[1135, 'Mehl (Durchschnitt)'], [1136, 'Mehl, hell (Durchschnitt)'], ['x', 'kaputt']] }],
    steps: ['Teig kneten.'],
  }

  it('baut den Text fürs Modell mit nummerierten Zutaten und ihrer Auswahl', () => {
    const p: string = detailsPrompt(body)
    expect(p).toContain('Rezept: Apfelkuchen')
    expect(p).toContain('Vorhandene Kategorien: Kuchen')
    expect(p).toContain('1. 250 g Mehl\n   1135: Mehl (Durchschnitt); 1136: Mehl, hell (Durchschnitt)')
    expect(p).not.toContain('kaputt')
    expect(p).toContain('Zubereitung:\n1. Teig kneten.')
    expect(detailsPrompt({})).toBeNull()
    expect(detailsPrompt(null)).toBeNull()
    // leere Zeilen behalten ihre Nummer – die App ordnet die Antwort über die Nummer zu
    const gap: string = detailsPrompt({ name: 'X', ingredients: [{ line: '' }, { line: '1 Ei', candidates: [] }] })
    expect(gap).toContain('1. (leer)')
    expect(gap).toContain('2. 1 Ei')
  })

  it('fragt das Modell mit JSON-Vorgabe und gibt die Angaben zurück', async () => {
    const details = { difficulty: 2, time_min: 60, category: 'Kuchen', tags: [], diet: [], allergens: ['gluten'], ingredients: [{ i: 1, food: 1136, grams: 250 }] }
    const calls: Record<string, unknown>[] = []
    const AI = { run: async (_m: string, input: Record<string, unknown>) => { calls.push(input); return { response: JSON.stringify(details) } } }
    const res = await handle(post(body), { ...ENV, AI })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ details })
    expect(calls[0].guided_json).toBeTruthy()
    expect((calls[0].messages as { content: string }[])[0].content).toMatch(/Hauptallergene/)
  })

  it('leere Anfrage, fehlende Bindung, unlesbare Antwort', async () => {
    expect((await handle(post({}), { ...ENV, AI: { run: async () => ({}) } })).status).toBe(400)
    expect((await (await handle(post(body), ENV)).json()).code).toBe('ai_missing')
    const bad = await handle(post(body), { ...ENV, AI: { run: async () => ({ response: 'weiß nicht' }) } })
    expect(bad.status).toBe(502)
    expect((await bad.json()).code).toBe('ai_bad_output')
  })
})

