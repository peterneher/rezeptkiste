import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendText, fromAiRecipe, readPhoto, recognizeRecipe } from '../../src/lib/aiImport.ts'
import type { BringLink } from '../../src/lib/bring.ts'
import { ImportError, workerErrorMessage } from '../../src/lib/worker.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { handle, parseModelJson } from '../../bring-proxy/worker.js'

describe('fromAiRecipe', () => {
  it('zerlegt Zutatenzeilen wie der Webseiten-Import und übernimmt Abschnitte', () => {
    const { recipe: r, given } = fromAiRecipe({
      name: 'Omas Apfelkuchen',
      description: 'Der beste.',
      servings: 12,
      servingsUnit: 'Stück',
      time_min: 75,
      ingredients: [
        { title: 'Teig', items: ['250 g Mehl', '125 g Butter, weich', '1 Prise Salz'] },
        { title: 'Belag', items: ['1 kg Äpfel (säuerlich)', 'Zimt n. B.'] },
      ],
      steps: [{ title: '', steps: ['1. Teig kneten.', '2) Äpfel schälen.', 'Backen.'] }],
    })
    expect(r.name).toBe('Omas Apfelkuchen')
    expect(r.slug).toBe('omas-apfelkuchen')
    expect(r.description).toBe('Der beste.')
    expect(r.servings).toEqual({ amount: 12, unit: 'Stück' })
    expect(r.time_min).toBe(75)
    expect(r.ingredients).toEqual([
      { title: 'Teig', items: [
        { amount: 250, unit: 'g', name: 'Mehl' },
        { amount: 125, unit: 'g', name: 'Butter', note: 'weich' },
        { amount: 1, unit: 'Prise', name: 'Salz' },
      ] },
      { title: 'Belag', items: [
        { amount: 1, unit: 'kg', name: 'Äpfel', note: 'säuerlich' },
        { unit: 'n.B.', name: 'Zimt' },
      ] },
    ])
    // Nummerierung, die das Modell trotz Anweisung mitliefert, fällt weg
    expect(r.steps).toEqual([{ title: '', steps: ['Teig kneten.', 'Äpfel schälen.', 'Backen.'] }])
    expect(r.images).toEqual([])
    expect(r.source).toBeUndefined()
    expect(given).toEqual({ name: true, servings: true, servingsUnit: true, time: true })
  })

  it('ohne Angaben: Standard-Portionen, Name als Platzhalter', () => {
    const { recipe: r, given } = fromAiRecipe({ ingredients: [{ title: '', items: ['2 Eier'] }], steps: [], servingsUnit: 'Stück' })
    expect(r.name).toBe('Importiertes Rezept')
    expect(r.servings).toEqual({ amount: 4, unit: 'Portionen' })
    expect(r.time_min).toBeUndefined()
    expect(r.steps).toEqual([])
    // Platzhalter und Standardwerte zählen nicht als geliefert; die Einheit allein schon
    expect(given).toEqual({ name: false, servings: false, servingsUnit: true, time: false })
  })

  it('nimmt auch flache Zeilen hin, verwirft Leeres und Unsinn', () => {
    const { recipe: r, given } = fromAiRecipe({
      name: 'Suppe',
      servings: -3,
      time_min: 'lang',
      ingredients: ['1 l Brühe', { title: '', items: ['', 42, '1 Zwiebel'] }, { title: 'Leer', items: [] }],
      steps: ['Kochen.'],
    })
    expect(r.servings.amount).toBe(4)
    expect(r.time_min).toBeUndefined()
    expect(r.ingredients).toEqual([{ title: '', items: [{ amount: 1, unit: 'l', name: 'Brühe' }, { amount: 1, name: 'Zwiebel' }] }])
    expect(r.steps).toEqual([{ title: '', steps: ['Kochen.'] }])
    expect(given).toMatchObject({ servings: false, time: false })
  })

  it('kürzt lange Schritte nicht und leert eine einzige Überschrift „Zutaten“/„Zubereitung“', () => {
    const long = `Den Teig ${'gründlich und lange '.repeat(60)}kneten.`
    const { recipe: r } = fromAiRecipe({
      name: 'Brot',
      ingredients: [{ title: 'Zutaten', items: ['500 g Mehl'] }],
      steps: [{ title: 'Zubereitung', steps: [long] }],
    })
    expect(long.length).toBeGreaterThan(1000)
    expect(r.steps).toEqual([{ title: '', steps: [long] }])
    expect(r.ingredients[0].title).toBe('')
    // mehrere Abschnitte behalten ihre Überschriften
    const { recipe: two } = fromAiRecipe({ ingredients: [{ title: 'Zutaten', items: ['1 Ei'] }, { title: 'Guss', items: ['50 g Zucker'] }], steps: [] })
    expect(two.ingredients.map((s) => s.title)).toEqual(['Zutaten', 'Guss'])
  })

  it('ohne Zutaten und Schritte: kein Rezept erkannt', () => {
    expect(() => fromAiRecipe({ name: 'Einkaufszettel', ingredients: [], steps: [] })).toThrow('Im Text wurde kein Rezept erkannt')
    expect(() => fromAiRecipe(null)).toThrow(ImportError)
  })
})

describe('appendText', () => {
  it('hängt Text weiterer Fotos mit Leerzeile an', () => {
    expect(appendText('', ' Teig \n')).toBe('Teig')
    expect(appendText('Teig', 'Belag')).toBe('Teig\n\nBelag')
    expect(appendText('Teig', '')).toBe('Teig')
  })
})

describe('Anfragen an den Worker', () => {
  const LINK: BringLink = { url: 'https://w.example', token: 'geheim', list: 'l', listName: 'L' }
  afterEach(() => vi.unstubAllGlobals())

  it('schickt Foto und Text als JSON mit App-Schlüssel', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      const body = url.endsWith('/ai/ocr') ? { text: ' 250 g Mehl \n' } : { recipe: { name: 'Brot', ingredients: [{ title: '', items: ['250 g Mehl'] }], steps: [] } }
      return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } })
    })
    expect(await readPhoto(LINK, 'data:image/jpeg;base64,AAAA')).toBe('250 g Mehl')
    const r = await recognizeRecipe(LINK, ' 250 g Mehl ')
    expect(r.name).toBe('Brot')
    expect(calls.map((c) => c.url)).toEqual(['https://w.example/ai/ocr', 'https://w.example/ai/recipe'])
    expect(calls[0].init.method).toBe('POST')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer geheim')
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ text: '250 g Mehl' })
  })

  it('leerer oder zu langer Text geht gar nicht erst raus', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(recognizeRecipe(LINK, '  ')).rejects.toThrow('Bitte zuerst Text eingeben')
    await expect(recognizeRecipe(LINK, 'x'.repeat(20_001))).rejects.toThrow('Der Text ist zu lang')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('übersetzt KI-Fehler des Workers', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'x', code: 'ai_quota' }), { status: 429 }))
    await expect(recognizeRecipe(LINK, 'Text')).rejects.toThrow('Gratis-Kontingent der KI ist aufgebraucht')
    expect(workerErrorMessage(501, { code: 'ai_missing' })).toMatch(/Workers-AI-Bindung „AI“/)
    expect(workerErrorMessage(502, { code: 'ai_bad_output' })).toMatch(/keine verwertbare Antwort/)
    expect(workerErrorMessage(502, { code: 'ai_error' })).toMatch(/nicht erreichbar/)
    // alter Worker ohne /ai/*
    expect(workerErrorMessage(404, { error: 'Unbekannter Pfad' })).toMatch(/Code aktualisieren/)
  })
})

// ---------- Worker ----------

const ORIGIN = 'https://peterneher.github.io'
const BASE_ENV = { APP_TOKEN: 'app-geheim', ALLOWED_ORIGINS: ORIGIN }
const post = (path: string, body: unknown, auth = `Bearer ${BASE_ENV.APP_TOKEN}`) =>
  new Request(`https://w.example${path}`, {
    method: 'POST',
    headers: { Origin: ORIGIN, Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
const IMAGE = 'data:image/jpeg;base64,/9j/AAAA'

/** Workers-AI-Bindung zum Mitschreiben; answer liefert die Antwort des Modells */
function fakeAi(answer: (input: { messages: { role: string; content: unknown }[] }) => unknown) {
  const calls: { model: string; input: Record<string, unknown> }[] = []
  return {
    calls,
    AI: {
      run: async (model: string, input: Record<string, unknown>) => {
        calls.push({ model, input })
        return answer(input as never)
      },
    },
  }
}

describe('Worker /ai/*', () => {
  it('/ai/ocr schickt das Bild ans Modell und gibt den Text zurück', async () => {
    const ai = fakeAi(() => ({ response: '```\nApfelkuchen\n250 g Mehl\n```' }))
    const res = await handle(post('/ai/ocr', { image: IMAGE }), { ...BASE_ENV, AI: ai.AI })
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN)
    expect(await res.json()).toEqual({ text: 'Apfelkuchen\n250 g Mehl' })
    expect(ai.calls[0].model).toBe('@cf/mistralai/mistral-small-3.1-24b-instruct')
    const user = (ai.calls[0].input.messages as { role: string; content: { type: string; image_url?: { url: string } }[] }[])[1]
    expect(user.content.find((c) => c.type === 'image_url')?.image_url?.url).toBe(IMAGE)
  })

  it('/ai/ocr lehnt Nicht-Bilder und zu große Bilder ab', async () => {
    const ai = fakeAi(() => ({ response: '' }))
    const env = { ...BASE_ENV, AI: ai.AI }
    expect((await handle(post('/ai/ocr', { image: 'https://evil.example/x.jpg' }), env)).status).toBe(400)
    expect((await handle(post('/ai/ocr', { image: 'data:text/html;base64,AAAA' }), env)).status).toBe(400)
    expect((await handle(post('/ai/ocr', { image: `data:image/jpeg;base64,${'A'.repeat(6_000_001)}` }), env)).status).toBe(413)
    expect(ai.calls).toHaveLength(0)
  })

  it('/ai/recipe gibt das JSON des Modells zurück – als Text, mit Zaun oder schon als Objekt', async () => {
    const recipe = { name: 'Suppe', ingredients: [{ title: '', items: ['1 l Brühe'] }], steps: [{ title: '', steps: ['Kochen.'] }] }
    for (const response of [JSON.stringify(recipe), `Hier ist das Rezept:\n\`\`\`json\n${JSON.stringify(recipe)}\n\`\`\``, recipe]) {
      const ai = fakeAi(() => ({ response }))
      const res = await handle(post('/ai/recipe', { text: 'Suppe: 1 l Brühe. Kochen.' }), { ...BASE_ENV, AI: ai.AI })
      expect(res.status).toBe(200)
      expect(await res.json()).toEqual({ recipe })
      expect(ai.calls[0].input.guided_json).toBeTruthy()
      expect((ai.calls[0].input.messages as { content: string }[])[1].content).toBe('Suppe: 1 l Brühe. Kochen.')
    }
  })

  it('/ai/recipe: unlesbare Antwort, leerer oder zu langer Text', async () => {
    const ai = fakeAi(() => ({ response: 'Tut mir leid, das ist kein Rezept.' }))
    const env = { ...BASE_ENV, AI: ai.AI }
    const bad = await handle(post('/ai/recipe', { text: 'Hallo' }), env)
    expect(bad.status).toBe(502)
    expect((await bad.json()).code).toBe('ai_bad_output')
    expect((await handle(post('/ai/recipe', { text: '  ' }), env)).status).toBe(400)
    expect((await handle(post('/ai/recipe', { text: 'x'.repeat(20_001) }), env)).status).toBe(413)
  })

  it('ohne Bindung, bei aufgebrauchtem Kontingent und anderen Fehlern: eigene Codes', async () => {
    const missing = await handle(post('/ai/recipe', { text: 'Suppe' }), BASE_ENV)
    expect(missing.status).toBe(501)
    expect((await missing.json()).code).toBe('ai_missing')

    const quota = fakeAi(() => { throw new Error('AiError: 4006: you have used up your daily free allocation of 10,000 neurons') })
    const q = await handle(post('/ai/ocr', { image: IMAGE }), { ...BASE_ENV, AI: quota.AI })
    expect(q.status).toBe(429)
    expect((await q.json()).code).toBe('ai_quota')

    const broken = fakeAi(() => { throw new Error('Server kaputt') })
    const b = await handle(post('/ai/recipe', { text: 'Suppe' }), { ...BASE_ENV, AI: broken.AI })
    expect(b.status).toBe(502)
    expect((await b.json()).code).toBe('ai_error')
  })

  it('braucht den App-Schlüssel und lässt AI_MODEL das Modell wählen', async () => {
    const ai = fakeAi(() => ({ response: 'Text' }))
    expect((await handle(post('/ai/ocr', { image: IMAGE }, 'Bearer falsch'), { ...BASE_ENV, AI: ai.AI })).status).toBe(401)
    await handle(post('/ai/ocr', { image: IMAGE }), { ...BASE_ENV, AI: ai.AI, AI_MODEL: '@cf/google/gemma-3-12b-it' })
    expect(ai.calls.map((c) => c.model)).toEqual(['@cf/google/gemma-3-12b-it'])
  })
})

describe('parseModelJson', () => {
  it('holt das JSON-Objekt aus der Antwort', () => {
    expect(parseModelJson('{"a":1}')).toEqual({ a: 1 })
    expect(parseModelJson('```json\n{"a":{"b":2}}\n```')).toEqual({ a: { b: 2 } })
    expect(parseModelJson({ a: 1 })).toEqual({ a: 1 })
    expect(parseModelJson('kein JSON')).toBeNull()
    expect(parseModelJson('[1,2]')).toBeNull()
    expect(parseModelJson('{kaputt')).toBeNull()
  })
})
