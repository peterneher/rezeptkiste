import { describe, expect, it } from 'vitest'
import { pictoFor } from '../../src/lib/pictos.ts'
import { sampleRecipes } from '../../src/lib/samples.ts'

describe('pictoFor', () => {
  it.each([
    ['Mehl', '🌾'], ['Eier', '🥚'], ['Ei', '🥚'], ['Bio-Eier', '🥚'], ['Milch', '🥛'], ['Butter', '🧈'],
    ['Bergkäse', '🧀'], ['Zwiebeln', '🧅'], ['Frühlingszwiebeln', '🧅'], ['Knoblauch', '🧄'],
    ['Schnittlauch', '🌿'], ['Lauch', '🥬'], ['rote Linsen', '🫘'], ['Kichererbsen', '🫘'], ['Erbsen', '🫛'],
    ['Kokosmilch', '🥥'], ['gehackte Tomaten', '🍅'], ['Kirschtomaten', '🍅'], ['Tomatenmark', '🥫'],
    ['Gemüsebrühe', '🥫'], ['Paprikapulver', '🧂'], ['rote Paprika', '🫑'], ['Salz', '🧂'],
    ['Olivenöl', '🫒'], ['Rapsöl', '🫗'], ['Öl', '🫗'], ['Mineralwasser', '💧'], ['Wassermelone', '🍉'],
    ['Zitronensaft', '🍋'], ['Apfelsaft', '🧃'], ['Rotwein', '🍷'], ['Schweinefleisch', '🥩'],
    ['Hackfleisch', '🥩'], ['Hähnchenbrust', '🍗'], ['Clementinen', '🍊'], ['Lachsfilet', '🐟'],
    ['Basmatireis', '🍚'], ['Reis', '🍚'], ['Preiselbeeren', '🍓'], ['Heidelbeeren', '🫐'],
    ['Zuckerschoten', '🫛'], ['Puderzucker', '🍬'], ['Erdnussbutter', '🥜'], ['Muskatnuss', '🧂'],
    ['Buttermilch', '🥛'], ['Spaghetti', '🍝'], ['Kartoffeln', '🥔'], ['Süßkartoffel', '🍠'],
  ])('%s → %s', (name, emoji) => {
    expect(pictoFor(name)).toBe(emoji)
  })

  it('unbekannt → undefined', () => {
    expect(pictoFor('Hefe')).toBeUndefined()
    expect(pictoFor('Backpapier')).toBeUndefined()
  })

  it('deckt die meisten Zutaten der Beispielrezepte ab', () => {
    const names = sampleRecipes().flatMap((r) => r.ingredients.flatMap((g) => g.items.map((i) => i.name)))
    const missing = names.filter((n) => !pictoFor(n))
    expect(missing.length / names.length).toBeLessThan(0.15)
  })
})
