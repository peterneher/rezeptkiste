import { describe, expect, it } from 'vitest'
import {
  amountText, applyEdit, blankRecipe, changedFields, draftHasContent, dropTarget, fromDraft, ingItems, insertAt, mainImageCredit, mergeImages,
  move, moveBy, moveTo, normalizeUrl, parseAmount, putIngItems, putStepItems, removeAt, stepItems, toDraft, updateAt,
  type RecipeDraft,
} from '../../src/lib/edit.ts'
import type { Recipe } from '../../src/lib/model.ts'

const recipe = (): Recipe => ({
  id: 'r-1',
  slug: 'pfannkuchen',
  name: 'Pfannkuchen',
  description: 'Klassisch',
  category: 'Backen & Süßspeisen',
  servings: { amount: 4, unit: 'Stück' },
  time_min: 30,
  difficulty: 2,
  tags: ['Frühstück', 'Schnell'],
  diet: ['vegetarian'],
  allergens: ['egg', 'milk', 'gluten'],
  nutrition_per_serving: { kcal: 320, protein: 9.5 },
  source: 'https://example.org/pfannkuchen',
  created: '2026-01-01',
  updated: '2026-01-02',
  ingredients: [
    { title: 'Teig', items: [{ amount: 250, unit: 'g', name: 'Mehl', note: 'gesiebt' }, { amount: 1 / 3, unit: 'TL', name: 'Salz' }] },
    { title: 'Zum Braten', items: [{ name: 'Butter' }] },
  ],
  steps: [{ title: '', steps: ['Alles verrühren.', 'Ausbacken.\nWarm servieren.'] }],
  tips: 'Mit Apfelmus.',
  images: ['img-a'],
  lastCooked: '2026-03-01T10:00:00Z',
})

const edit = (fn: (d: RecipeDraft) => void) => {
  const d = toDraft(recipe())
  fn(d)
  return fromDraft(d)
}

describe('parseAmount', () => {
  it.each([
    ['200', 200], ['1,5', 1.5], ['1.5', 1.5], ['½', 0.5], ['1½', 1.5], ['1 ½', 1.5],
    ['3/4', 0.75], ['1 1/2', 1.5], [' 2 ', 2],
  ])('%s -> %d', (t, n) => expect(parseAmount(t)).toBeCloseTo(n))

  it('leer bedeutet „ohne Menge“', () => expect(parseAmount('  ')).toBeNull())

  it.each(['etwas', '2-3', '1/0', '12/4x', '1,2,3'])('„%s“ ist ungültig', (t) => expect(parseAmount(t)).toBeUndefined())

  it('„12/4“ ist 3, nicht 1 + 2/4', () => expect(parseAmount('12/4')).toBe(3))
})

describe('amountText', () => {
  it('deutsches Komma, ohne Tausenderpunkt', () => {
    expect(amountText(1.5)).toBe('1,5')
    expect(amountText(1500)).toBe('1500')
    expect(amountText(undefined)).toBe('')
  })
})

describe('normalizeUrl', () => {
  it('ergänzt https:// bei fehlendem Schema', () => expect(normalizeUrl('chefkoch.de/rezept/1')).toBe('https://chefkoch.de/rezept/1'))
  it('lässt gültige Adressen stehen', () => expect(normalizeUrl('http://a.de/x')).toBe('http://a.de/x'))
  it('lehnt Unsinn und fremde Schemata ab', () => {
    expect(normalizeUrl('Omas Kochbuch')).toBeUndefined()
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined()
  })
  it('leer -> null', () => expect(normalizeUrl('')).toBeNull())
})

describe('toDraft / fromDraft', () => {
  it('unverändert hin und zurück ergibt die gleichen Felder', () => {
    const r = recipe()
    const res = fromDraft(toDraft(r))
    expect(res.errors).toBeUndefined()
    const { fields } = res
    expect(fields).toEqual({
      name: r.name, description: r.description, category: r.category, servings: r.servings, time_min: r.time_min,
      difficulty: r.difficulty, tags: r.tags, diet: r.diet, allergens: r.allergens, nutrition_per_serving: r.nutrition_per_serving,
      source: r.source, tips: r.tips, ingredients: r.ingredients, steps: r.steps,
    })
  })

  it('behält krumme Mengen exakt, solange das Mengenfeld unverändert ist', () => {
    const res = edit(() => {})
    expect(res.fields!.ingredients[0].items[1].amount).toBe(1 / 3)
  })

  it('Zutat „Name, Hinweis“ wird am ersten Komma getrennt', () => {
    const res = edit((d) => {
      d.ingredients[1].items.push({ key: 'x', amount: '1', unit: 'EL', text: 'Öl, neutral, z.B. Raps' })
    })
    expect(res.fields!.ingredients[1].items[1]).toEqual({ amount: 1, unit: 'EL', name: 'Öl', note: 'neutral, z.B. Raps' })
  })

  it('Name mit Komma bleibt ganz, solange die Zeile nicht geändert wird', () => {
    const r = { ...recipe(), ingredients: [{ title: '', items: [{ name: 'Salz, Pfeffer' }, { amount: 1, name: 'Ei' }] }] }
    const d = toDraft(r)
    d.ingredients[0].items[1].amount = '2' // andere Zeile ändern
    const items = fromDraft(d).fields!.ingredients[0].items
    expect(items[0]).toEqual({ name: 'Salz, Pfeffer' })
    // wird die Zeile selbst bearbeitet, gilt wieder „Name, Hinweis“
    d.ingredients[0].items[0].text = 'Salz, grob'
    expect(fromDraft(d).fields!.ingredients[0].items[0]).toEqual({ name: 'Salz', note: 'grob' })
  })

  it('„n. B.“ im Namensfeld wird zur Einheit, wenn Menge und Einheit leer sind', () => {
    const res = edit((d) => {
      d.ingredients[1].items.push(
        { key: 'a', amount: '', unit: '', text: 'Salz n. B.' },
        { key: 'b', amount: '', unit: '', text: 'Parmesan, gerieben, nach Belieben' },
        { key: 'c', amount: '', unit: '', text: 'n.B. Petersilie' },
        { key: 'd', amount: '1', unit: 'Prise', text: 'Zucker n. B.' },
      )
    })
    expect(res.fields!.ingredients[1].items.slice(1)).toEqual([
      { unit: 'n.B.', name: 'Salz' },
      { unit: 'n.B.', name: 'Parmesan', note: 'gerieben' },
      { unit: 'n.B.', name: 'Petersilie' },
      { amount: 1, unit: 'Prise', name: 'Zucker n. B.' }, // bewusst eingetippt: bleibt stehen
    ])
  })

  it('leere Zeilen, Schritte und Abschnitte entfallen', () => {
    const res = edit((d) => {
      d.ingredients.push({ key: 's', title: 'Leer', items: [{ key: 'e', amount: '', unit: '', text: '  ' }] })
      d.steps[0].steps.push({ key: 'st', text: '   ' })
      d.steps.push({ key: 's2', title: 'Nichts', steps: [] })
    })
    expect(res.fields!.ingredients).toHaveLength(2)
    expect(res.fields!.steps).toEqual(recipe().steps)
  })

  it('leere optionale Felder werden entfernt', () => {
    const res = edit((d) => {
      d.description = ' '
      d.category = ''
      d.time = ''
      d.kcal = ''
      d.protein = ''
      d.source = ''
      d.tips = ''
      d.tags = ' , '
    })
    const f = res.fields!
    expect(f.description).toBeUndefined()
    expect(f.category).toBeUndefined()
    expect(f.time_min).toBeUndefined()
    expect(f.nutrition_per_serving).toBeUndefined()
    expect(f.source).toBeUndefined()
    expect(f.tips).toBeUndefined()
    expect(f.tags).toEqual([])
  })

  it('Tags: getrimmt und ohne Doppelte', () => {
    expect(edit((d) => { d.tags = 'Schnell,  Party , Schnell' }).fields!.tags).toEqual(['Schnell', 'Party'])
  })

  it('meldet ungültige Eingaben pro Feld', () => {
    const d = toDraft(recipe())
    d.name = ' '
    d.servingsAmount = '0'
    d.time = '1,5'
    d.kcal = 'viel'
    d.source = 'Omas Buch'
    d.ingredients[0].items[0].amount = 'etwas'
    d.ingredients[0].items[1].text = ', nur Hinweis'
    const res = fromDraft(d)
    expect(res.errors).toEqual({
      name: expect.any(String),
      servings: expect.any(String),
      time: expect.any(String),
      kcal: expect.any(String),
      source: expect.any(String),
      [`ing:${d.ingredients[0].items[0].key}`]: expect.stringContaining('Menge'),
      [`ing:${d.ingredients[0].items[1].key}`]: expect.any(String),
    })
  })

  it('Rezept ohne Zutaten und Schritte bekommt je einen leeren Abschnitt', () => {
    const d = toDraft({ ...recipe(), ingredients: [], steps: [] })
    expect(d.ingredients).toHaveLength(1)
    expect(d.steps).toHaveLength(1)
    expect(fromDraft(d).fields!.ingredients).toEqual([])
  })
})

describe('applyEdit', () => {
  it('überträgt nur geänderte Felder und lässt Abgleich-Änderungen an anderen Feldern stehen', () => {
    const base = recipe()
    const before = fromDraft(toDraft(base)).fields!
    const d = toDraft(base)
    d.name = 'Omas Pfannkuchen'
    d.description = ''
    const after = fromDraft(d).fields!
    expect(changedFields(before, after)).toEqual(['name', 'description'])

    // inzwischen per Abgleich geändert: Tipps und ein Bild
    const current = { ...base, tips: 'Neu aus dem Repo', images: ['img-a', 'img-b'] }
    const next = applyEdit(current, before, after)
    expect(next.name).toBe('Omas Pfannkuchen')
    expect('description' in next).toBe(false)
    expect(next.tips).toBe('Neu aus dem Repo')
    expect(next.images).toEqual(['img-a', 'img-b'])
    expect(next.slug).toBe('pfannkuchen') // Ordner im Repo bleibt gleich
    expect(next.lastCooked).toBe(base.lastCooked)
  })
})

describe('move', () => {
  it('verschiebt innerhalb der Grenzen', () => {
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(move([1, 2, 3], 2, 0)).toEqual([3, 1, 2])
  })
  it('ignoriert Verschieben über den Rand', () => {
    const l = [1, 2]
    expect(move(l, 0, -1)).toBe(l)
    expect(move(l, 1, 2)).toBe(l)
  })
})

describe('moveTo', () => {
  type Sec = { title: string; items: string[] }
  const secs: Sec[] = [{ title: 'A', items: ['a1', 'a2'] }, { title: 'B', items: ['b1', 'b2', 'b3'] }]
  const mv = (from: [number, number], to: [number, number]) =>
    moveTo(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: from[0], i: from[1] }, { si: to[0], i: to[1] })
      .map((s) => s.items)

  it('verschiebt innerhalb eines Abschnitts (Ziel zählt ohne den Eintrag)', () => {
    expect(mv([1, 0], [1, 2])).toEqual([['a1', 'a2'], ['b2', 'b3', 'b1']])
    expect(mv([1, 2], [1, 0])).toEqual([['a1', 'a2'], ['b3', 'b1', 'b2']])
  })
  it('verschiebt in einen anderen Abschnitt', () => {
    expect(mv([0, 1], [1, 0])).toEqual([['a1'], ['a2', 'b1', 'b2', 'b3']])
    expect(mv([1, 1], [0, 2])).toEqual([['a1', 'a2', 'b2'], ['b1', 'b3']])
    expect(mv([1, 1], [0, 9])).toEqual([['a1', 'a2', 'b2'], ['b1', 'b3']])
  })
  it('gleiche Stelle oder ungültige Angaben ändern nichts', () => {
    const same = moveTo(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 0, i: 1 }, { si: 0, i: 1 })
    expect(same).toBe(secs)
    expect(moveTo(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 0, i: 5 }, { si: 1, i: 0 })).toBe(secs)
    expect(moveTo(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 0, i: 0 }, { si: 3, i: 0 })).toBe(secs)
  })
})

describe('moveBy', () => {
  type Sec = { title: string; items: string[] }
  const secs: Sec[] = [{ title: 'A', items: ['a1', 'a2'] }, { title: 'B', items: [] }, { title: 'C', items: ['c1', 'c2'] }]
  const mv = (si: number, i: number, dir: -1 | 1) =>
    moveBy(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si, i }, dir).map((s) => s.items)

  it('tauscht innerhalb eines Abschnitts mit dem Nachbarn', () => {
    expect(mv(0, 0, 1)).toEqual([['a2', 'a1'], [], ['c1', 'c2']])
    expect(mv(2, 1, -1)).toEqual([['a1', 'a2'], [], ['c2', 'c1']])
  })
  it('am Rand: ans Ende des vorigen bzw. an den Anfang des nächsten Abschnitts, auch in leere', () => {
    expect(mv(0, 1, 1)).toEqual([['a1'], ['a2'], ['c1', 'c2']])
    expect(mv(2, 0, -1)).toEqual([['a1', 'a2'], ['c1'], ['c2']])
    const twoSecs = [{ title: 'A', items: ['a1'] }, { title: 'C', items: ['c1'] }]
    expect(moveBy(twoSecs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 1, i: 0 }, -1).map((s) => s.items)).toEqual([['a1', 'c1'], []])
  })
  it('am Anfang und Ende der ganzen Liste unverändert', () => {
    expect(moveBy(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 0, i: 0 }, -1)).toBe(secs)
    expect(moveBy(secs, (s) => s.items, (s, items) => ({ ...s, items }), { si: 2, i: 1 }, 1)).toBe(secs)
  })
})

describe('updateAt / insertAt / removeAt', () => {
  it('ändern nur die eine Stelle und lassen die Liste selbst unverändert', () => {
    const l = ['a', 'b', 'c']
    expect(updateAt(l, 1, (x) => x.toUpperCase())).toEqual(['a', 'B', 'c'])
    expect(insertAt(l, 1, 'x')).toEqual(['a', 'x', 'b', 'c'])
    expect(insertAt(l, 3, 'x')).toEqual(['a', 'b', 'c', 'x'])
    expect(removeAt(l, 0)).toEqual(['b', 'c'])
    expect(l).toEqual(['a', 'b', 'c'])
  })
  it('Stelle außerhalb der Liste: nichts geändert bzw. entfernt', () => {
    expect(updateAt(['a'], 3, () => 'x')).toEqual(['a'])
    expect(removeAt(['a'], -1)).toEqual(['a'])
  })
})

describe('Abschnitts-Zugriff für moveTo/moveBy', () => {
  it('liest und ersetzt Zutaten- bzw. Schrittzeilen, ohne den Abschnitt zu verändern', () => {
    const d = toDraft(recipe())
    const ing = d.ingredients[0]
    expect(ingItems(ing)).toBe(ing.items)
    const swapped = moveTo(d.ingredients, ingItems, putIngItems, { si: 0, i: 0 }, { si: 1, i: 0 })
    expect(swapped.map((s) => s.items.map((i) => i.text))).toEqual([['Salz'], ['Mehl, gesiebt', 'Butter']])
    expect(swapped[0]).toMatchObject({ key: ing.key, title: 'Teig' })
    const step = d.steps[0]
    expect(stepItems(step)).toBe(step.steps)
    const next = putStepItems(step, [])
    expect(next).toEqual({ ...step, steps: [] })
    expect(step.steps).toHaveLength(2)
  })
})

describe('mainImageCredit', () => {
  const credit = { author: 'Oma', url: 'https://example.org' }
  const base = { images: ['a', 'b'], image_credit: credit }
  it('gilt, solange das Hauptbild dasselbe ist', () => {
    expect(mainImageCredit(['a'], base)).toBe(credit)
    expect(mainImageCredit(['a', 'x'], base)).toBe(credit)
  })
  it('neues oder kein Hauptbild: kein Bildnachweis', () => {
    expect(mainImageCredit(['b', 'a'], base)).toBeUndefined()
    expect(mainImageCredit([], base)).toBeUndefined()
    expect(mainImageCredit([], { images: [], image_credit: credit })).toBeUndefined()
  })
})

describe('draftHasContent', () => {
  const blank = () => toDraft(blankRecipe())
  it('leeres Rezept (auch nur Menge, Einheit oder Leerzeichen) hat keinen Inhalt', () => {
    const d = blank()
    expect(draftHasContent(d)).toBe(false)
    d.ingredients[0].items[0] = { ...d.ingredients[0].items[0], amount: '2', unit: 'EL', text: '  ' }
    d.steps[0].steps[0].text = ' '
    expect(draftHasContent(d)).toBe(false)
  })
  it('eine Zutat oder ein Schritt mit Text genügt', () => {
    const a = blank()
    a.ingredients[0].items[0].text = 'Mehl'
    expect(draftHasContent(a)).toBe(true)
    const b = blank()
    b.steps[0].steps[0].text = 'Rühren'
    expect(draftHasContent(b)).toBe(true)
  })
})

describe('dropTarget', () => {
  // Abschnitt A ab 0 mit Zeilen-Mitten 20/60, Abschnitt B ab 120 mit 160/200
  const zones = [{ top: 0, mids: [20, 60] }, { top: 120, mids: [160, 200] }]
  it('Stelle vor der ersten Zeile, deren Mitte tiefer liegt', () => {
    expect(dropTarget(zones, -50)).toEqual({ si: 0, i: 0 })
    expect(dropTarget(zones, 10)).toEqual({ si: 0, i: 0 })
    expect(dropTarget(zones, 30)).toEqual({ si: 0, i: 1 })
    expect(dropTarget(zones, 100)).toEqual({ si: 0, i: 2 })
  })
  it('ab der Oberkante des nächsten Abschnitts zählt dieser', () => {
    expect(dropTarget(zones, 120)).toEqual({ si: 1, i: 0 })
    expect(dropTarget(zones, 170)).toEqual({ si: 1, i: 1 })
    expect(dropTarget(zones, 999)).toEqual({ si: 1, i: 2 })
  })
  it('leerer Abschnitt nimmt an Stelle 0 auf', () => {
    expect(dropTarget([{ top: 0, mids: [20] }, { top: 80, mids: [] }], 90)).toEqual({ si: 1, i: 0 })
  })
})

describe('blankRecipe', () => {
  it('neues Rezept: je eine leere Zutat und ein leerer Schritt, nur der Name fehlt', () => {
    const r = blankRecipe()
    expect(r.id).toMatch(/^r-/)
    expect(blankRecipe().id).not.toBe(r.id)
    const d = toDraft(r)
    expect(d.ingredients[0].items).toHaveLength(1)
    expect(d.steps[0].steps).toHaveLength(1)
    expect(d.servingsAmount).toBe('4')
    expect(fromDraft(d).errors).toEqual({ name: expect.any(String) })
    d.name = 'Toast'
    expect(fromDraft(d).fields).toMatchObject({ name: 'Toast', ingredients: [], steps: [], servings: { amount: 4, unit: 'Portionen' } })
  })
})

describe('mergeImages', () => {
  it('ohne Änderungen am Stand der Gegenseite: Ergebnis wie im Formular', () => {
    expect(mergeImages(['a', 'b'], ['a', 'b', 'c'], ['a', 'b'])).toEqual(['a', 'b', 'c'])
    expect(mergeImages(['a', 'b'], ['b'], ['a', 'b'])).toEqual(['b'])
    expect(mergeImages([], ['x', 'y'], [])).toEqual(['x', 'y'])
  })

  it('neues Hauptbild kommt nach vorn, der Rest behält die Reihenfolge', () => {
    expect(mergeImages(['a', 'b', 'c'], ['c', 'a', 'b'], ['a', 'b', 'c'])).toEqual(['c', 'a', 'b'])
    // Hauptbild entfernt: das nächste im Formular wird Hauptbild
    expect(mergeImages(['a', 'b', 'c'], ['b', 'c'], ['a', 'b', 'c'])).toEqual(['b', 'c'])
  })

  it('behält, was der Abgleich während des Bearbeitens geändert hat', () => {
    // anderes Gerät hat Foto x hinzugefügt – es bleibt, das eigene neue kommt dazu
    expect(mergeImages(['a'], ['a', 'n'], ['a', 'x'])).toEqual(['a', 'x', 'n'])
    // anderes Gerät hat ein neues Hauptbild gesetzt, das Formular hat das Hauptbild nicht geändert
    expect(mergeImages(['a', 'b'], ['a', 'b', 'n'], ['x', 'a', 'b'])).toEqual(['x', 'a', 'b', 'n'])
    // anderes Gerät hat b gelöscht: bleibt gelöscht; im Formular entferntes a ebenso
    expect(mergeImages(['a', 'b', 'c'], ['b', 'c'], ['a', 'c'])).toEqual(['c'])
    // im Formular gewähltes Hauptbild gibt es auf dem aktuellen Stand nicht mehr: aktuelles bleibt
    expect(mergeImages(['a', 'b'], ['b', 'a'], ['a'])).toEqual(['a'])
  })
})
