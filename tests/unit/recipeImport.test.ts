import { describe, expect, it } from 'vitest'
import {
  dropGenericTitle, findUrl, fromSchemaRecipe, parseCalories, parseDuration, parseIngredient, parseInstructions, parseYield,
  shareTargetRoute, shareUrlFromRoute,
} from '../../src/lib/recipeImport.ts'
import { cleanText } from '../../src/lib/text.ts'
import { workerErrorMessage } from '../../src/lib/worker.ts'
// @ts-expect-error – reines JavaScript ohne Typen
import { extractRecipes, handle, publicUrl } from '../../bring-proxy/worker.js'

// Aufbau wie bei Chefkoch (gekürzt, Texte ausgedacht): @graph mit Verweisen auf Bild und Autor
const PAGE_URL = 'https://www.chefkoch.de/rezepte/123/Spaghetti-Carbonara.html'
const LD = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Recipe',
      '@id': `${PAGE_URL}#recipe`,
      name: 'Spaghetti Carbonara &amp; mehr',
      description: 'Ohne Sahne. <b>Schnell</b> gemacht.',
      author: { '@id': 'https://www.chefkoch.de/user/42#author' },
      image: { '@id': `${PAGE_URL}#primaryimage` },
      prepTime: 'PT5M',
      cookTime: 'PT15M',
      totalTime: 'PT20M',
      recipeYield: ['4', '4 Portionen'],
      recipeCuisine: 'Italien',
      keywords: 'Nudeln, Hauptspeise, Schnell',
      recipeIngredient: ['400 g Spaghetti (oder Tortellini)', '200 g Schinken (roher)', '4 Eigelb', 'Salz und Pfeffer', '1 Prise(n) Muskat', 'n. B. Parmesan, frisch geriebener'],
      recipeInstructions: [{
        '@type': 'HowToSection',
        name: 'Zubereitung',
        itemListElement: [
          { '@type': 'HowToStep', position: 1, text: 'Pasta kochen.' },
          { '@type': 'HowToStep', position: 2, text: 'Eigelb verquirlen.' },
        ],
      }],
      nutrition: { '@type': 'NutritionInformation', calories: '564 kcal', proteinContent: '26.6 g', fatContent: '18,9 g', carbohydrateContent: '71.1 g' },
      comment: [{ text: 'Sehr lecker!' }],
      aggregateRating: { ratingValue: 4.5 },
    },
    { '@type': 'ImageObject', '@id': `${PAGE_URL}#primaryimage`, url: 'https://img.chefkoch-cdn.de/123/carbonara.jpg' },
    { '@type': 'Person', '@id': 'https://www.chefkoch.de/user/42#author', name: 'Kochfan' },
    { '@type': 'WebSite', '@id': 'https://www.chefkoch.de/#website', name: 'Chefkoch' },
  ],
}
const HTML = `<!doctype html><html><head><title>Carbonara | Chefkoch</title>
<meta property="og:site_name" content="Chefkoch"><meta property="og:image" content="https://img.chefkoch-cdn.de/og.jpg">
<script type="application/ld+json">${JSON.stringify({ '@type': 'Organization', name: 'Chefkoch' })}</script>
<script type="application/ld+json">${JSON.stringify(LD)}</script>
<script type="application/ld+json">{ kaputt </script></head><body></body></html>`

describe('Zutaten-Zeilen', () => {
  it.each([
    ['400 g Spaghetti (oder Tortellini)', { amount: 400, unit: 'g', name: 'Spaghetti', note: 'oder Tortellini' }],
    ['4 Eigelb', { amount: 4, name: 'Eigelb' }],
    ['Salz und Pfeffer', { name: 'Salz und Pfeffer' }],
    ['1 Prise(n) Muskat', { amount: 1, unit: 'Prise', name: 'Muskat' }],
    // Pluralmarker wie bei Chefkoch: Einzahl bei 1, sonst Mehrzahl
    ['2 Zwiebel(n)', { amount: 2, name: 'Zwiebeln' }],
    ['1 Zwiebel(n), rot', { amount: 1, name: 'Zwiebel', note: 'rot' }],
    ['4 Ei(er)', { amount: 4, name: 'Eier' }],
    ['3 Tomate(n), gewürfelt', { amount: 3, name: 'Tomaten', note: 'gewürfelt' }],
    ['1 Zehe/n Knoblauch', { amount: 1, unit: 'Zehe', name: 'Knoblauch' }],
    ['2 Dose/n Tomaten (à 400 g)', { amount: 2, unit: 'Dosen', name: 'Tomaten', note: 'à 400 g' }],
    ['3 Scheibe/n Toast', { amount: 3, unit: 'Scheiben', name: 'Toast' }],
    ['n. B. Paprikaschote(n)', { unit: 'n.B.', name: 'Paprikaschoten' }],
    // Einheit mit überzähligem Punkt, Bruchstrich, verschachtelte Klammern, Aufzählung
    ['200 g. Mehl', { amount: 200, unit: 'g', name: 'Mehl' }],
    ['2 EL. Zucker', { amount: 2, unit: 'EL', name: 'Zucker' }],
    ['1⁄2 cup milk', { amount: 0.5, unit: 'cup', name: 'milk' }],
    ['200 g Mehl (Type 405 (Weizen))', { amount: 200, unit: 'g', name: 'Mehl', note: 'Type 405 (Weizen)' }],
    ['Salz, Pfeffer', { name: 'Salz, Pfeffer' }],
    ['Kartoffeln, festkochend', { name: 'Kartoffeln', note: 'festkochend' }],
    ['n. B. Parmesan, frisch geriebener', { unit: 'n.B.', name: 'Parmesan', note: 'frisch geriebener' }],
    // "n. B." hinter dem Namen ist ebenfalls eine Mengenangabe
    ['Salz n. B.', { unit: 'n.B.', name: 'Salz' }],
    ['Salz und Pfeffer, n.B.', { unit: 'n.B.', name: 'Salz und Pfeffer' }],
    ['Basilikum (nach Belieben)', { unit: 'n.B.', name: 'Basilikum' }],
    ['Paprikaschote(n) n. B.', { unit: 'n.B.', name: 'Paprikaschoten' }],
    ['Parmesan, frisch gerieben, n. B.', { unit: 'n.B.', name: 'Parmesan', note: 'frisch gerieben' }],
    ['1 Prise Zucker n. B.', { amount: 1, unit: 'Prise', name: 'Zucker', note: 'n.B.' }],
    ['etwas Öl', { unit: 'etwas', name: 'Öl' }],
    ['1,5 kg Kartoffeln, mehligkochend', { amount: 1.5, unit: 'kg', name: 'Kartoffeln', note: 'mehligkochend' }],
    ['½ TL Salz', { amount: 0.5, unit: 'TL', name: 'Salz' }],
    ['1 ½ el Zucker', { amount: 1.5, unit: 'EL', name: 'Zucker' }],
    ['1,5 ½ EL Zucker', { amount: 2, unit: 'EL', name: 'Zucker' }],
    ['2 1/2 cups flour', { amount: 2.5, unit: 'cups', name: 'flour' }],
    ['3/4 l Milch', { amount: 0.75, unit: 'l', name: 'Milch' }],
    ['250g Butter', { amount: 250, unit: 'g', name: 'Butter' }],
    ['2-3 Zehe(n) Knoblauch', { amount: 2, unit: 'Zehen', name: 'Knoblauch', note: '2–3' }],
    ['1 Dose &amp; Tomaten', { amount: 1, unit: 'Dose', name: '& Tomaten' }],
    ['- 2 Stk. Zwiebeln', { amount: 2, unit: 'Stück', name: 'Zwiebeln' }],
  ])('%s', (line, expected) => {
    expect(parseIngredient(line)).toEqual(expected)
  })

  it('leere Zeilen fallen weg', () => {
    expect(parseIngredient('  ')).toBeNull()
    expect(parseIngredient('200 g')).toBeNull()
  })
})

describe('Zeiten und Portionen', () => {
  it.each([
    ['PT20M', 20], ['PT1H30M', 90], ['P0DT0H45M', 45], ['PT2H', 120], ['PT90M', 90], ['45', 45], ['45 Min.', 45],
    ['', undefined], ['PT', undefined], ['PT0M', undefined], ['PT20S', undefined], ['bald', undefined],
  ])('%s -> %s', (iso, min) => {
    expect(parseDuration(iso)).toBe(min)
  })

  it.each([
    [4, { amount: 4, unit: 'Portionen' }],
    ['4', { amount: 4, unit: 'Portionen' }],
    [['4', '4 Portionen'], { amount: 4, unit: 'Portionen' }],
    ['Für 12 Stück', { amount: 12, unit: 'Stück' }],
    ['1 Kuchen (26 cm)', { amount: 1, unit: 'Kuchen' }],
    ['6 servings', { amount: 6, unit: 'servings' }],
    ['2 bis 3 Personen', { amount: 2, unit: 'Personen' }],
    ['4 servings, 2 cups each', { amount: 4, unit: 'servings' }],
    // Portionen sind ganze Zahlen ab 1
    ['2,5 Liter', { amount: 3, unit: 'Liter' }],
    ['0.5', { amount: 1, unit: 'Portionen' }],
  ])('%j', (v, expected) => {
    expect(parseYield(v, 'Portionen')).toEqual(expected)
  })

  it('ohne Zahl keine Portionen', () => {
    expect(parseYield('viele', 'Portionen')).toBeUndefined()
    expect(parseYield(undefined, 'Portionen')).toBeUndefined()
  })
})

describe('Arbeitsschritte', () => {
  it('ein Textblock wird an Absätzen getrennt', () => {
    expect(parseInstructions('Erst schneiden.<br>Dann braten.\n\nServieren.')).toEqual([{ title: '', steps: ['Erst schneiden.', 'Dann braten.', 'Servieren.'] }])
  })

  it('nummerierter Fließtext', () => {
    expect(parseInstructions('1. Schneiden. 2. Braten. 3. Essen.')).toEqual([{ title: '', steps: ['Schneiden.', 'Braten.', 'Essen.'] }])
  })

  it('Ordnungszahlen mitten im Satz trennen nicht', () => {
    const text = 'Den Ofen vorheizen. Die Form mit 2. Lage Butter fetten und auf Stufe 3. backen.'
    expect(parseInstructions(text)).toEqual([{ title: '', steps: [text] }])
    // nummeriert, aber mit Ordnungszahl im Schritt: nur fortlaufende Nummern trennen
    expect(parseInstructions('1. Teig kneten. 2. Zum 2. Mal ruhen lassen. 3. Backen.'))
      .toEqual([{ title: '', steps: ['Teig kneten.', 'Zum 2. Mal ruhen lassen.', 'Backen.'] }])
  })

  it('ItemList mit ListItem.item', () => {
    expect(parseInstructions({
      '@type': 'ItemList',
      itemListElement: [{ '@type': 'ListItem', item: { '@type': 'HowToStep', text: 'Eins.' } }, { '@type': 'ListItem', item: 'Zwei.' }],
    })).toEqual([{ title: '', steps: ['Eins.', 'Zwei.'] }])
  })

  it('Liste von Texten und HowToSteps', () => {
    expect(parseInstructions(['A', { '@type': 'HowToStep', text: 'B' }, { '@type': 'HowToStep', name: 'C' }])).toEqual([{ title: '', steps: ['A', 'B', 'C'] }])
  })

  it('mehrere Abschnitte behalten ihre Überschriften', () => {
    expect(parseInstructions([
      { '@type': 'HowToSection', name: 'Teig', itemListElement: [{ '@type': 'HowToStep', text: 'Kneten.' }] },
      { '@type': 'HowToSection', name: 'Füllung', itemListElement: [{ '@type': 'HowToStep', text: 'Rühren.' }] },
    ])).toEqual([{ title: 'Teig', steps: ['Kneten.'] }, { title: 'Füllung', steps: ['Rühren.'] }])
  })

  it('einzelne Überschrift „Zubereitung“ entfällt', () => {
    expect(parseInstructions([{ '@type': 'HowToSection', name: 'Zubereitung', itemListElement: [{ text: 'X' }] }])).toEqual([{ title: '', steps: ['X'] }])
    // „Zutaten“ als Überschrift der Schritte bleibt (nur bei der KI zählt sie als allgemein)
    expect(parseInstructions([{ '@type': 'HowToSection', name: 'Zutaten', itemListElement: [{ text: 'X' }] }])).toEqual([{ title: 'Zutaten', steps: ['X'] }])
  })

  it('dropGenericTitle: nur eine einzige, allgemeine Überschrift', () => {
    const one = (title: string, withIngredients?: boolean) => {
      const secs = [{ title }]
      dropGenericTitle(secs, withIngredients)
      return secs[0].title
    }
    expect(one('Zubereitung')).toBe('')
    expect(one('DIRECTIONS')).toBe('')
    expect(one('Teig')).toBe('Teig')
    expect(one('Zutaten')).toBe('Zutaten')
    expect(one('Zutaten', true)).toBe('')
    expect(one('Ingredients', true)).toBe('')
    expect(one('Method', true)).toBe('')
    const two = [{ title: 'Zubereitung' }, { title: 'Guss' }]
    dropGenericTitle(two, true)
    expect(two.map((s) => s.title)).toEqual(['Zubereitung', 'Guss'])
  })
})

describe('Worker: Rezeptdaten aus HTML', () => {
  it('findet das Rezept im @graph und löst Verweise auf', () => {
    const { recipes, meta } = extractRecipes(HTML)
    expect(recipes).toHaveLength(1)
    expect(recipes[0].image).toMatchObject({ url: 'https://img.chefkoch-cdn.de/123/carbonara.jpg' })
    expect(recipes[0].author).toMatchObject({ name: 'Kochfan' })
    // Kommentare und Bewertungen werden nicht mitgeschickt
    expect(recipes[0].comment).toBeUndefined()
    expect(recipes[0].aggregateRating).toBeUndefined()
    expect(meta).toEqual({ title: 'Carbonara | Chefkoch', image: 'https://img.chefkoch-cdn.de/og.jpg', siteName: 'Chefkoch' })
  })

  it('@type als Liste, Rezept direkt als Array', () => {
    const html = `<script type="application/ld+json">[{"@type":["Recipe","NewsArticle"],"name":"Suppe"}]</script>`
    expect(extractRecipes(html).recipes.map((r: { name: string }) => r.name)).toEqual(['Suppe'])
  })

  it('ohne Rezeptdaten: leer', () => {
    expect(extractRecipes('<html><title>Nix</title></html>').recipes).toEqual([])
  })

  it('verschachtelte Rezepte: WebPage.mainEntity, ItemList > ListItem.item', () => {
    const a = `<script type="application/ld+json">{"@type":"WebPage","mainEntity":{"@type":"Recipe","name":"A"}}</script>`
    const b = `<script type="application/ld+json">{"@type":"ItemList","itemListElement":[{"@type":"ListItem","item":{"@type":"Recipe","name":"B"}}]}</script>`
    expect(extractRecipes(a + b).recipes.map((r: { name: string }) => r.name)).toEqual(['A', 'B'])
  })

  it('rohe Zeilenumbrüche in JSON-Texten (WordPress)', () => {
    const html = `<script type="application/ld+json">{"@type":"Recipe","name":"Zeile\neins\tzwei"}</script>`
    expect(extractRecipes(html).recipes[0].name).toBe('Zeile eins zwei')
  })

  it('präparierte Seiten bleiben schnell (Skripte ohne Ende, viele Verweise)', () => {
    const start = Date.now()
    extractRecipes('<script type="application/ld+json">{'.repeat(40_000))
    const refs = Array.from({ length: 300 }, (_, i) => ({ '@id': `#n${i}`, a: Array.from({ length: 300 }, (_, k) => ({ '@id': `#n${k}` })) }))
    const html = `<script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'Recipe', x: refs.map((r) => ({ '@id': r['@id'] })) }, ...refs] })}</script>`
    expect(extractRecipes(html).recipes).toHaveLength(1)
    expect(Date.now() - start).toBeLessThan(2000)
  })

  it('Verweise im Kreis brechen ab', () => {
    const html = `<script type="application/ld+json">{"@graph":[{"@type":"Recipe","@id":"#r","name":"X","isPartOf":{"@id":"#p"}},{"@id":"#p","hasPart":{"@id":"#r"}}]}</script>`
    expect(extractRecipes(html).recipes[0]).toEqual({ '@type': 'Recipe', '@id': '#r', name: 'X', isPartOf: { '@id': '#p', hasPart: {} } })
  })
})

describe('Rezept aus schema.org-Daten', () => {
  const node = extractRecipes(HTML).recipes[0]
  const { recipe, imageUrl } = fromSchemaRecipe(node, PAGE_URL, { siteName: 'Chefkoch' })

  it('übernimmt Name, Beschreibung, Zeit, Portionen, Quelle', () => {
    expect(recipe).toMatchObject({
      name: 'Spaghetti Carbonara & mehr',
      slug: 'spaghetti-carbonara-mehr',
      description: 'Ohne Sahne. Schnell gemacht.',
      time_min: 20,
      servings: { amount: 4, unit: 'Portionen' },
      source: PAGE_URL,
      tags: ['Italien', 'Nudeln', 'Hauptspeise', 'Schnell'],
      nutrition_per_serving: { kcal: 564, protein: 26.6, fat: 18.9, carbs: 71.1 },
      images: [],
    })
    expect(recipe.id).toMatch(/^r-/)
  })

  it('Zutaten und Schritte', () => {
    expect(recipe.ingredients).toHaveLength(1)
    expect(recipe.ingredients[0].items).toHaveLength(6)
    expect(recipe.steps).toEqual([{ title: '', steps: ['Pasta kochen.', 'Eigelb verquirlen.'] }])
  })

  it('Bild und Nachweis', () => {
    expect(imageUrl).toBe('https://img.chefkoch-cdn.de/123/carbonara.jpg')
    expect(recipe.image_credit).toEqual({ author: 'Kochfan / Chefkoch', url: PAGE_URL })
  })

  it('Zeit aus Vorbereitung + Kochen, Kilojoule, Ernährungsform, Bild aus og:image', () => {
    const { recipe: r, imageUrl: img } = fromSchemaRecipe({
      name: 'Salat', prepTime: 'PT10M', cookTime: 'PT5M', nutrition: { calories: '1000 kJ' },
      suitableForDiet: 'https://schema.org/VeganDiet', recipeIngredient: ['1 Gurke'],
    }, 'https://www.example.org/salat', { image: 'https://www.example.org/og.jpg' })
    expect(r.time_min).toBe(15)
    expect(r.nutrition_per_serving).toEqual({ kcal: 239 })
    expect(r.diet).toEqual(['vegan'])
    expect(r.servings).toEqual({ amount: 4, unit: 'Portionen' })
    expect(img).toBe('https://www.example.org/og.jpg')
    expect(r.image_credit).toEqual({ author: 'example.org', url: 'https://www.example.org/salat' })
  })

  it('ohne Namen: Seitentitel', () => {
    expect(fromSchemaRecipe({}, 'https://x.example/a', { title: 'Omas Kuchen' }).recipe.name).toBe('Omas Kuchen')
  })
})

describe('Hilfen', () => {
  it('cleanText entfernt HTML und Entities', () => {
    expect(cleanText('Pfanne &amp; Topf<br/>&#8211; heiß&nbsp;machen')).toBe('Pfanne & Topf\n– heiß machen')
    expect(cleanText('Bei 180 &deg;C &ndash; K&auml;se &frac12; Stunde&hellip;')).toBe('Bei 180 °C – Käse ½ Stunde…')
    // doppelt kodiertes HTML
    expect(cleanText('&lt;b&gt;fett&lt;/b&gt;')).toBe('fett')
    // spitze Klammern im Text bleiben
    expect(cleanText('unter < 5 °C lagern, > 100 g')).toBe('unter < 5 °C lagern, > 100 g')
    expect(cleanText(undefined)).toBe('')
  })

  it('Kalorien', () => {
    expect(parseCalories('564 kcal')).toBe(564)
    expect(parseCalories('1500 kJ / 358 kcal')).toBe(358)
    expect(parseCalories('1000 kJ')).toBe(239)
    expect(parseCalories('1,234 calories')).toBe(1234)
    expect(parseCalories('350')).toBe(350)
    expect(parseCalories(undefined)).toBeUndefined()
  })

  it('relative Bildadressen werden aufgelöst', () => {
    const page = 'https://blog.example/rezepte/suppe/'
    expect(fromSchemaRecipe({ name: 'A', image: '/wp-content/a.jpg' }, page).imageUrl).toBe('https://blog.example/wp-content/a.jpg')
    expect(fromSchemaRecipe({ name: 'B', image: '//cdn.example/b.jpg' }, page).imageUrl).toBe('https://cdn.example/b.jpg')
    expect(fromSchemaRecipe({ name: 'C' }, page, { image: 'c.jpg' }).imageUrl).toBe('https://blog.example/rezepte/suppe/c.jpg')
    expect(fromSchemaRecipe({ name: 'D', image: 'javascript:alert(1)' }, page).imageUrl).toBeUndefined()
  })

  it('findUrl im geteilten Text', () => {
    expect(findUrl('Schau mal: https://www.chefkoch.de/rezepte/1/x.html.')).toBe('https://www.chefkoch.de/rezepte/1/x.html')
    expect(findUrl('(siehe https://de.wikipedia.org/wiki/Kuchen_(Gebäck))')).toBe('https://de.wikipedia.org/wiki/Kuchen_(Gebäck)')
    expect(findUrl('(https://a.example/x)')).toBe('https://a.example/x')
    expect(findUrl('kein Link')).toBeUndefined()
    expect(findUrl('javascript:alert(1)')).toBeUndefined()
  })

  it('Fehler des Workers werden übersetzt', () => {
    expect(workerErrorMessage(502, { error: 'Seite antwortet mit Fehler 403', code: 'site_status', status: 403 }))
      .toBe('Die Rezeptseite antwortet mit Fehler 403. Manche Seiten sperren Abrufe über den Worker.')
    expect(workerErrorMessage(422, { code: 'no_recipe' })).toBe('Auf dieser Seite wurden keine Rezeptdaten gefunden')
    expect(workerErrorMessage(401, {})).toBe('App-Schlüssel falsch')
    // alter Worker ohne Import: 404 ohne Code
    expect(workerErrorMessage(404, { error: 'Unbekannter Pfad' })).toMatch(/kennt den Import noch nicht/)
    expect(workerErrorMessage(500, {})).toBe('Bring-Vermittler: Fehler 500')
  })

  it('Teilen: Parameter -> Route und zurück', () => {
    const route = shareTargetRoute('?share_title=Carbonara&share_text=Lecker%21%20https%3A%2F%2Fwww.chefkoch.de%2Frezepte%2F1%2Fx.html')
    expect(route).toBe('/neu/import/https%3A%2F%2Fwww.chefkoch.de%2Frezepte%2F1%2Fx.html')
    expect(shareUrlFromRoute(route!.split('/')[3])).toBe('https://www.chefkoch.de/rezepte/1/x.html')
    expect(shareTargetRoute('?share_url=https%3A%2F%2Fa.example%2Fr')).toBe('/neu/import/https%3A%2F%2Fa.example%2Fr')
    // geteilt, aber ohne Link: einfach neues Rezept
    expect(shareTargetRoute('?share_text=Hallo')).toBe('/neu')
    expect(shareTargetRoute('')).toBeUndefined()
    expect(shareTargetRoute('?foo=1')).toBeUndefined()
    expect(shareUrlFromRoute('%E0%A4%A')).toBeUndefined()
  })
})

// ---------- Worker-Endpunkte ----------

const ENV = { APP_TOKEN: 'app-geheim', ALLOWED_ORIGINS: 'https://peterneher.github.io' }
const get = (path: string, auth = `Bearer ${ENV.APP_TOKEN}`) =>
  new Request(`https://w.example${path}`, { headers: { Origin: 'https://peterneher.github.io', Authorization: auth } })

function fakeWeb(pages: Record<string, () => Response>) {
  const calls: string[] = []
  const fetchImpl = async (url: string) => {
    calls.push(url)
    return pages[url]?.() ?? new Response('nicht da', { status: 404 })
  }
  return { calls, fetchImpl }
}

describe('Worker: /recipe und /image', () => {
  it('liefert Rezeptdaten ohne Bring-Zugangsdaten', async () => {
    const web = fakeWeb({ [PAGE_URL]: () => new Response(HTML, { headers: { 'Content-Type': 'text/html' } }) })
    const res = await handle(get(`/recipe?url=${encodeURIComponent(PAGE_URL)}`), ENV, web.fetchImpl)
    expect(res.status).toBe(200)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://peterneher.github.io')
    const data = await res.json()
    expect(data.url).toBe(PAGE_URL)
    expect(data.recipes[0].name).toBe('Spaghetti Carbonara &amp; mehr')
  })

  it('folgt Weiterleitungen und prüft deren Ziel', async () => {
    const web = fakeWeb({
      'https://kurz.example/r': () => new Response(null, { status: 301, headers: { Location: PAGE_URL } }),
      [PAGE_URL]: () => new Response(HTML),
      'https://boese.example/r': () => new Response(null, { status: 302, headers: { Location: 'http://192.168.0.1/admin' } }),
    })
    const ok = await handle(get(`/recipe?url=${encodeURIComponent('https://kurz.example/r')}`), ENV, web.fetchImpl)
    expect((await ok.json()).url).toBe(PAGE_URL)
    const bad = await handle(get(`/recipe?url=${encodeURIComponent('https://boese.example/r')}`), ENV, web.fetchImpl)
    expect(bad.status).toBe(400)
    expect(web.calls).not.toContain('http://192.168.0.1/admin')
  })

  it('Fehlerfälle', async () => {
    const web = fakeWeb({ 'https://leer.example/': () => new Response('<html></html>') })
    expect((await handle(get('/recipe?url=https%3A%2F%2Fleer.example%2F'), ENV, web.fetchImpl)).status).toBe(422)
    expect((await handle(get('/recipe?url=https%3A%2F%2Ffehlt.example%2F'), ENV, web.fetchImpl)).status).toBe(502)
    expect((await handle(get('/recipe?url=file%3A%2F%2F%2Fetc%2Fpasswd'), ENV, web.fetchImpl)).status).toBe(400)
    expect((await handle(get('/recipe?url=x', 'Bearer falsch'), ENV, web.fetchImpl)).status).toBe(401)
    expect(web.calls).toEqual(['https://leer.example/', 'https://fehlt.example/'])
  })

  it('/image gibt nur Bilder weiter', async () => {
    const png = new Uint8Array([137, 80, 78, 71])
    const web = fakeWeb({
      'https://img.example/a.png': () => new Response(png, { headers: { 'Content-Type': 'image/png' } }),
      'https://img.example/a.svg': () => new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
      'https://img.example/a.html': () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }),
    })
    const ok = await handle(get('/image?url=https%3A%2F%2Fimg.example%2Fa.png'), ENV, web.fetchImpl)
    expect(ok.headers.get('Content-Type')).toBe('image/png')
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(png)
    expect((await handle(get('/image?url=https%3A%2F%2Fimg.example%2Fa.svg'), ENV, web.fetchImpl)).status).toBe(415)
    expect((await handle(get('/image?url=https%3A%2F%2Fimg.example%2Fa.html'), ENV, web.fetchImpl)).status).toBe(415)
  })

  it('Fehler mit Code für die App', async () => {
    const web = fakeWeb({
      'https://gesperrt.example/': () => new Response('nein', { status: 403 }),
      'https://leer.example/': () => new Response('<html></html>'),
    })
    const blocked = await handle(get('/recipe?url=https%3A%2F%2Fgesperrt.example%2F'), ENV, web.fetchImpl)
    expect(blocked.status).toBe(502)
    expect(await blocked.json()).toMatchObject({ code: 'site_status', status: 403 })
    expect(await (await handle(get('/recipe?url=https%3A%2F%2Fleer.example%2F'), ENV, web.fetchImpl)).json()).toMatchObject({ code: 'no_recipe' })
    expect(await (await handle(get('/recipe?url=ftp%3A%2F%2Fx.example'), ENV, web.fetchImpl)).json()).toMatchObject({ code: 'invalid_url' })
  })

  it('Bilder mit allgemeinem Typ werden an den ersten Bytes erkannt', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])
    const web = fakeWeb({
      'https://s3.example/a': () => new Response(jpeg, { headers: { 'Content-Type': 'binary/octet-stream' } }),
      'https://s3.example/b': () => new Response('kein bild', { headers: { 'Content-Type': 'application/octet-stream' } }),
      'https://s3.example/c': () => new Response('<html>', { headers: { 'Content-Type': 'image/jpeg' } }),
    })
    const ok = await handle(get('/image?url=https%3A%2F%2Fs3.example%2Fa'), ENV, web.fetchImpl)
    expect(ok.headers.get('Content-Type')).toBe('image/jpeg')
    expect((await handle(get('/image?url=https%3A%2F%2Fs3.example%2Fb'), ENV, web.fetchImpl)).status).toBe(415)
    // angeblich ein Bild, aber HTML: abgelehnt
    expect((await handle(get('/image?url=https%3A%2F%2Fs3.example%2Fc'), ENV, web.fetchImpl)).status).toBe(415)
  })

  it('Zeichensatz der Seite (ISO-8859-1)', async () => {
    const latin1 = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)))
    const page = `<script type="application/ld+json">{"@type":"Recipe","name":"Käsespätzle"}</script>`
    const web = fakeWeb({
      'https://alt.example/': () => new Response(latin1(page), { headers: { 'Content-Type': 'text/html; charset=ISO-8859-1' } }),
      'https://meta.example/': () => new Response(latin1(`<meta charset="windows-1252">${page}`), { headers: { 'Content-Type': 'text/html' } }),
    })
    for (const u of ['https://alt.example/', 'https://meta.example/']) {
      const data = await (await handle(get(`/recipe?url=${encodeURIComponent(u)}`), ENV, web.fetchImpl)).json()
      expect(data.recipes[0].name).toBe('Käsespätzle')
    }
  })

  it('zu große Seiten werden abgebrochen', async () => {
    const big = 'x'.repeat(6_000_000)
    const web = fakeWeb({ 'https://gross.example/': () => new Response(big) })
    expect((await handle(get('/recipe?url=https%3A%2F%2Fgross.example%2F'), ENV, web.fetchImpl)).status).toBe(413)
  })

  it.each([
    ['https://www.chefkoch.de/rezepte/1', true],
    ['http://example.org/a', true],
    ['ftp://example.org/a', false],
    ['https://localhost/a', false],
    ['https://intranet/a', false],
    ['https://nas.local/a', false],
    ['https://127.0.0.1/a', false],
    ['https://10.1.2.3/a', false],
    ['https://172.20.0.1/a', false],
    ['https://192.168.1.1/a', false],
    ['https://169.254.169.254/latest', false],
    ['https://[::1]/a', false],
    ['https://example.org:8080/a', false],
    ['https://user:pw@example.org/a', false],
    ['https://8.8.8.8/a', true],
    ['http://localhost./a', false],
    ['http://fritz.box/a', false],
    ['http://router.home.arpa/a', false],
    ['http://198.18.0.1/a', false],
    ['http://2130706433/a', false], // = 127.0.0.1 (URL normalisiert die Schreibweise)
  ])('publicUrl(%s) = %s', (url, ok) => {
    expect(!!publicUrl(url)).toBe(ok)
  })
})
