import { afterEach, describe, expect, it, vi } from 'vitest'
import { adaptDraft, adaptRecipe, addIdea, createRecipe, recipeText } from '../../src/lib/aiCreate.ts'
import type { BringLink } from '../../src/lib/bring.ts'
import { fromAiRecipe } from '../../src/lib/aiImport.ts'
import { blankRecipe, fromDraft, toDraft } from '../../src/lib/edit.ts'
import type { Recipe } from '../../src/lib/model.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { createInput, handle } from '../../bring-proxy/worker.js'

const bolognese = (): Recipe => ({
  ...blankRecipe(),
  name: 'Spaghetti Bolognese',
  description: 'Der Klassiker.',
  category: 'Hauptgericht',
  servings: { amount: 4, unit: 'Portionen' },
  time_min: 60,
  tags: ['Italienisch'],
  diet: [],
  allergens: ['gluten', 'celery'],
  nutrition_per_serving: { kcal: 650, protein: 30, carbs: 70, fat: 25 },
  tips: 'Schmeckt am nächsten Tag noch besser.',
  ingredients: [
    { title: 'Soße', items: [{ amount: 500, unit: 'g', name: 'Hackfleisch', note: 'gemischt' }, { amount: 1, name: 'Zwiebel' }, { unit: 'n.B.', name: 'Salz' }] },
    { title: '', items: [{ amount: 400, unit: 'g', name: 'Spaghetti' }] },
  ],
  steps: [{ title: '', steps: ['Zwiebel würfeln.', 'Hackfleisch anbraten.'] }],
  images: ['bild-1'],
})

const fieldsOf = (r: Recipe) => {
  const res = fromDraft(toDraft(r))
  if (!res.fields) throw new Error('ungültig')
  return res.fields
}

describe('recipeText', () => {
  it('schreibt Titel, Menge, Zeit, Abschnitte, Zutaten und nummerierte Schritte', () => {
    const text = recipeText(fieldsOf(bolognese()))
    expect(text).toBe([
      'Titel: Spaghetti Bolognese',
      'Menge: 4 Portionen',
      'Zeit: 60 Minuten',
      'Beschreibung: Der Klassiker.',
      '',
      'Zutaten:',
      '[Soße]',
      '- 500 g Hackfleisch, gemischt',
      '- 1 Zwiebel',
      '- n.B. Salz',
      '- 400 g Spaghetti',
      '',
      'Zubereitung:',
      '1. Zwiebel würfeln.',
      '2. Hackfleisch anbraten.',
    ].join('\n'))
  })
})

describe('adaptDraft', () => {
  const veggie = {
    name: 'Vegetarische Bolognese',
    servings: 2,
    servingsUnit: 'Portionen',
    ingredients: [
      { title: 'Soße', items: ['200 g rote Linsen', '1 Zwiebel', 'Salz n. B.'] },
      { title: '', items: ['200 g Spaghetti'] },
    ],
    steps: [{ title: '', steps: ['Zwiebel würfeln.', 'Linsen garen.'] }],
    changes: 'Hackfleisch durch Linsen ersetzt, auf 2 Portionen umgerechnet.',
  }
  const result = (raw: Record<string, unknown>) => ({ ...fromAiRecipe(raw), changes: String(raw.changes ?? '') })

  it('übernimmt Titel, Menge, Zutaten und Schritte; Bilder, Kategorie, Tags und Tipps bleiben', () => {
    const r = bolognese()
    const draft = toDraft(r)
    const { draft: next, cleared } = adaptDraft(draft, fieldsOf(r), result(veggie))
    expect(next.name).toBe('Vegetarische Bolognese')
    expect(next.servingsAmount).toBe('2')
    expect(next.description).toBe('Der Klassiker.') // nicht geliefert: bleibt
    expect(next.time).toBe('60') // nicht geliefert: bleibt
    expect(next.ingredients[0].items.map((i) => i.text)).toEqual(['rote Linsen', 'Zwiebel', 'Salz'])
    expect(next.steps[0].steps.map((s) => s.text)).toEqual(['Zwiebel würfeln.', 'Linsen garen.'])
    expect(next.images).toEqual(['bild-1'])
    expect(next.category).toBe('Hauptgericht')
    expect(next.tags).toBe('Italienisch')
    expect(next.tips).toBe('Schmeckt am nächsten Tag noch besser.')
    // Zutaten anders: Nährwerte, Allergene und Ernährung stimmen nicht mehr
    expect(cleared).toEqual({ nutrition: true, labels: true })
    expect([next.kcal, next.protein, next.carbs, next.fat]).toEqual(['', '', '', ''])
    expect(next.allergens).toEqual([])
    expect(fromDraft(next).errors).toBeUndefined()
  })

  it('gleiche Zutaten: Nährwerte bleiben; ohne Titel bleibt der alte', () => {
    const r = bolognese()
    const same = {
      name: '',
      ingredients: [
        { title: 'Soße', items: ['500 g Hackfleisch, gemischt', '1 Zwiebel', 'Salz n. B.'] },
        { title: '', items: ['400 g Spaghetti'] },
      ],
      steps: [{ title: '', steps: ['Zwiebel fein würfeln.', 'Hackfleisch scharf anbraten.'] }],
    }
    const { draft: next, cleared } = adaptDraft(toDraft(r), fieldsOf(r), result(same))
    expect(cleared).toEqual({ nutrition: false, labels: false })
    expect(next.name).toBe('Spaghetti Bolognese')
    expect(next.kcal).toBe('650')
    expect(next.allergens).toEqual(['gluten', 'celery'])
    expect(next.servingsAmount).toBe('4')
    expect(next.steps[0].steps[0].text).toBe('Zwiebel fein würfeln.')
  })

  it('nur umgerechnet („für 2 Personen“): Nährwerte pro Portion, Allergene und Ernährung bleiben', () => {
    const r = bolognese()
    const half = {
      name: 'Spaghetti Bolognese',
      servings: 2,
      servingsUnit: 'Portionen',
      ingredients: [
        { title: 'Soße', items: ['250 g Hackfleisch, gemischt', '½ Zwiebel', 'Salz n. B.'] },
        { title: '', items: ['200 g Spaghetti'] },
      ],
      steps: [{ title: '', steps: ['Zwiebel würfeln.', 'Hackfleisch anbraten.'] }],
    }
    const { draft: next, cleared } = adaptDraft(toDraft(r), fieldsOf(r), result(half))
    expect(cleared).toEqual({ nutrition: false, labels: false })
    expect(next.servingsAmount).toBe('2')
    expect(next.kcal).toBe('650')
    expect(next.allergens).toEqual(['gluten', 'celery'])

    // andere Mengen pro Portion: nur die Nährwerte stimmen nicht mehr
    const more = { ...half, ingredients: [{ title: 'Soße', items: ['500 g Hackfleisch, gemischt', '½ Zwiebel', 'Salz n. B.'] }, { title: '', items: ['200 g Spaghetti'] }] }
    const other = adaptDraft(toDraft(r), fieldsOf(r), result(more))
    expect(other.cleared).toEqual({ nutrition: true, labels: false })
    expect(other.draft.kcal).toBe('')
    expect(other.draft.allergens).toEqual(['gluten', 'celery'])
  })

  it('fehlende Zutaten oder Schritte und Portionen ohne Einheit: das Formular behält seine', () => {
    const r = { ...bolognese(), servings: { amount: 12, unit: 'Stück' } }
    const onlySteps = { name: 'Bolognese', servings: 6, ingredients: [], steps: [{ title: '', steps: ['Schneller anbraten.'] }] }
    const a = adaptDraft(toDraft(r), fieldsOf(r), result(onlySteps))
    expect(a.draft.ingredients[0].items.map((i) => i.text)).toEqual(['Hackfleisch, gemischt', 'Zwiebel', 'Salz'])
    expect(a.draft.steps[0].steps.map((x) => x.text)).toEqual(['Schneller anbraten.'])
    expect(a.draft.servingsAmount).toBe('6')
    expect(a.draft.servingsUnit).toBe('Stück')
    // gleiche Zutaten, Mengen pro Stück aber verdoppelt (6 statt 12 Stück) -> Nährwerte geleert
    expect(a.cleared).toEqual({ nutrition: true, labels: false })

    const onlyIngredients = { name: 'Bolognese', ingredients: [{ title: '', items: ['500 g Hackfleisch'] }], steps: [] }
    const b = adaptDraft(toDraft(r), fieldsOf(r), result(onlyIngredients))
    expect(b.draft.steps[0].steps.map((x) => x.text)).toEqual(['Zwiebel würfeln.', 'Hackfleisch anbraten.'])
    expect(b.draft.ingredients.flatMap((x) => x.items).map((i) => i.text)).toEqual(['Hackfleisch'])
  })
})

describe('addIdea', () => {
  it('hängt Vorschläge mit Komma an', () => {
    expect(addIdea('', 'vegetarisch')).toBe('vegetarisch')
    expect(addIdea('vegetarisch', 'für 2 Personen')).toBe('vegetarisch, für 2 Personen')
    expect(addIdea('vegetarisch, ', 'vegan')).toBe('vegetarisch, vegan')
  })
})

describe('Anfragen an den Worker', () => {
  const LINK: BringLink = { url: 'https://w.example', token: 'geheim', list: 'l', listName: 'L' }
  afterEach(() => vi.unstubAllGlobals())
  const answer = { name: 'Linsencurry', servings: 4, ingredients: [{ title: '', items: ['200 g rote Linsen'] }], steps: [{ title: '', steps: ['Kochen.'] }], changes: 'Neu geschrieben.' }

  it('Erstellen schickt nur den Wunsch und setzt das Stichwort KI-Vorschlag', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ recipe: answer }), { headers: { 'Content-Type': 'application/json' } })
    })
    const res = await createRecipe(LINK, '  Linsencurry für 4 ')
    expect(calls[0].url).toBe('https://w.example/ai/create')
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ wish: 'Linsencurry für 4' })
    expect(res.recipe.name).toBe('Linsencurry')
    expect(res.recipe.tags).toEqual(['KI-Vorschlag'])
    expect(res.changes).toBe('Neu geschrieben.')
  })

  it('Anpassen schickt Wunsch und Rezepttext', async () => {
    const calls: RequestInit[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      calls.push(init)
      return new Response(JSON.stringify({ recipe: answer }), { headers: { 'Content-Type': 'application/json' } })
    })
    await adaptRecipe(LINK, fieldsOf(bolognese()), 'vegetarisch')
    const body = JSON.parse(String(calls[0].body))
    expect(body.wish).toBe('vegetarisch')
    expect(body.recipe).toContain('- 500 g Hackfleisch, gemischt')
  })

  it('leerer oder zu langer Wunsch geht gar nicht erst raus; Fehler des Workers kommen als Meldung', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(createRecipe(LINK, '  ')).rejects.toThrow('Bitte zuerst beschreiben')
    await expect(createRecipe(LINK, 'x'.repeat(1001))).rejects.toThrow('Der Wunsch ist zu lang')
    expect(fetch).not.toHaveBeenCalled()
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'x', code: 'ai_quota' }), { status: 429 }))
    await expect(createRecipe(LINK, 'Curry')).rejects.toThrow('Gratis-Kontingent der KI ist aufgebraucht')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ recipe: { name: 'Leer', ingredients: [], steps: [] } })))
    await expect(createRecipe(LINK, 'Curry')).rejects.toThrow('kein Rezept')
  })
})

const ORIGIN = 'https://peterneher.github.io'
const ENV = { APP_TOKEN: 'app-geheim', ALLOWED_ORIGINS: ORIGIN }
const post = (body: unknown) => new Request('https://w.example/ai/create', {
  method: 'POST', headers: { Origin: ORIGIN, Authorization: `Bearer ${ENV.APP_TOKEN}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

describe('Worker /ai/create', () => {
  it('Erstellen und Anpassen bekommen je eigene Anweisungen; Anpassen bleibt näher am Original', () => {
    const create = createInput({ wish: 'Curry' })
    expect(create.messages[0].content).toMatch(/schreibst Rezepte/)
    expect(create.messages[1].content).toBe('Wunsch: Curry')
    const adapt = createInput({ wish: 'vegan', recipe: 'Titel: X' })
    expect(adapt.messages[0].content).toMatch(/passt ein bestehendes Rezept an/)
    expect(adapt.messages[1].content).toBe('Rezept:\nTitel: X\n\nWunsch: vegan')
    expect(adapt.temperature).toBeLessThan(create.temperature)
    expect(createInput({ wish: ' ' })).toBeNull()
    expect(createInput(null)).toBeNull()
  })

  it('liefert das Rezept der KI, mit JSON-Vorgabe', async () => {
    const calls: Record<string, unknown>[] = []
    const recipe = { name: 'Curry', ingredients: [], steps: [], changes: 'x' }
    const AI = { run: async (_m: string, input: Record<string, unknown>) => { calls.push(input); return { response: JSON.stringify(recipe) } } }
    const res = await handle(post({ wish: 'Curry' }), { ...ENV, AI })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ recipe })
    expect((calls[0].guided_json as { properties: Record<string, unknown> }).properties.changes).toBeTruthy()
  })

  it('leerer oder zu langer Wunsch, fehlende Bindung, unlesbare Antwort', async () => {
    const AI = { run: async () => ({}) }
    expect((await handle(post({}), { ...ENV, AI })).status).toBe(400)
    expect((await handle(post({ wish: 'x'.repeat(1001) }), { ...ENV, AI })).status).toBe(413)
    expect((await handle(post({ wish: 'a', recipe: 'x'.repeat(20_001) }), { ...ENV, AI })).status).toBe(413)
    expect((await (await handle(post({ wish: 'Curry' }), ENV)).json()).code).toBe('ai_missing')
    const bad = await handle(post({ wish: 'Curry' }), { ...ENV, AI: { run: async () => ({ response: 'weiß nicht' }) } })
    expect(bad.status).toBe(502)
    expect((await bad.json()).code).toBe('ai_bad_output')
  })
})
