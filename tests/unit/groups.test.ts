import { describe, expect, it } from 'vitest'
import { groupRecipes, recipeGroup, type GroupKey } from '../../src/lib/groups.ts'
import { de } from '../../src/lib/messages/de.ts'

const r = (name: string, tags: string[] = [], ingredients: string[] = []) => ({
  name,
  tags,
  ingredients: [{ items: ingredients.map((n) => ({ name: n })) }],
})
const g = (name: string, tags?: string[], ingredients?: string[]) => recipeGroup(r(name, tags, ingredients) as never)

describe('recipeGroup', () => {
  it.each<[string, GroupKey]>([
    ['Spaghetti Bolognese', 'pasta'],
    ['Lasagne', 'pasta'],
    ['Käsespätzle', 'pasta'],
    ['Spaghetti mit Pesto', 'pasta'],
    ['Penne in Tomatensoße', 'pasta'],
    ['Gebratene Nudeln mit Hähnchen', 'pasta'],
    ['Reisnudeln mit Gemüse', 'pasta'],
    ['Pilzrisotto', 'rice'],
    ['Gebratener Reis', 'rice'],
    ['Milchreis', 'dessert'],
    ['Kartoffelsuppe', 'soup'],
    ['Kartoffelsalat', 'salad'],
    ['Nudelsalat', 'salad'],
    ['Obstsalat', 'dessert'],
    ['Kartoffelgratin', 'potatoes'],
    ['Kartoffelpuffer', 'potatoes'],
    ['Bratkartoffeln', 'potatoes'],
    ['Chili con Carne', 'soup'],
    ['Linsencurry', 'curry'],
    ['Wiener Schnitzel', 'meat'],
    ['Sonntagsbraten', 'meat'],
    ['Currywurst', 'meat'],
    ['Lachs mit Reis', 'fish'],
    ['Chili-Garnelen', 'fish'],
    ['Gefüllte Paprika', 'veg'],
    ['Flammkuchen', 'pizza'],
    ['Pizza Margherita', 'pizza'],
    ['Pfannkuchen', 'pancakes'],
    ['Zwiebelkuchen', 'cake'],
    ['Käsekuchen', 'cake'],
    ['Zimtschnecken', 'cake'],
    ['Testbrötchen', 'bread'],
    ['Tiramisu', 'dessert'],
    ['Bananeneis', 'dessert'],
    ['Preiselbeerkompott', 'dessert'],
    ['Salatdressing', 'sauces'],
    ['Schnelles Pesto', 'sauces'],
    ['Bircher Müsli', 'breakfast'],
    ['Erdbeer-Smoothie', 'drinks'],
    ['Crostini', 'snacks'],
    // Fallen: Stichwort steckt in einem anderen Wort
    ['Kartoffelsalat klassisch', 'salad'],
    ['Spaghetti Knoblauch', 'pasta'],
    ['Thunfischsteak', 'fish'],
    ['Blumenkohlsteak', 'veg'],
    ['Erbsenpüree', 'veg'],
  ])('%s → %s', (name, group) => expect(g(name)).toBe(group))

  it('Tag „Klassiker“ ist kein Getränk', () => {
    expect(g('Omas Spezial', ['Klassiker'])).toBe('other')
  })

  it('nutzt Tags, wenn der Name nichts verrät', () => {
    expect(g('Omas Spezial', ['Familie', 'Pasta'])).toBe('pasta')
  })
  it('nutzt die Sättigungsbeilage aus den Zutaten als letzten Hinweis', () => {
    expect(g('Ofen-Feta', [], ['Feta', 'Kirschtomaten', 'Nudeln'])).toBe('pasta')
    expect(g('Omas Spezial', [], ['Zwiebel', 'Kartoffeln'])).toBe('potatoes')
    expect(g('Omas Spezial', [], ['Basmatireis', 'Zwiebel'])).toBe('rice')
  })
  it('Zutaten, die nur so heißen, sind keine Beilage', () => {
    expect(g('Sommerrollen', [], ['Reispapier', 'Reisessig', 'Tomatenpüree', 'Kartoffelstärke', 'Nudelholz'])).toBe('other')
  })
  it('merkt sich das Ergebnis je Rezept-Objekt', () => {
    const x = r('Lasagne')
    expect(recipeGroup(x as never)).toBe('pasta')
    x.name = 'Tomatensuppe' // Rezepte werden nie verändert, sondern ersetzt – daher bleibt der gemerkte Wert
    expect(recipeGroup(x as never)).toBe('pasta')
    expect(recipeGroup({ ...x } as never)).toBe('soup')
  })
  it('sonst „Sonstiges“', () => {
    expect(g('Omas Spezial', ['Familie'], ['Zwiebel'])).toBe('other')
  })
})

describe('groupRecipes', () => {
  it('sortiert Gruppen nach Name, Sonstiges zuletzt, Reihenfolge innerhalb bleibt', () => {
    const list = [r('Zauberei'), r('Tomatensuppe'), r('Spaghetti Carbonara'), r('Linsensuppe'), r('Penne')]
    const groups = groupRecipes(list as never[], (k) => de.labels.groups[k])
    expect(groups.map((x) => x.key)).toEqual(['pasta', 'soup', 'other'])
    expect(groups[0].recipes.map((x: { name: string }) => x.name)).toEqual(['Spaghetti Carbonara', 'Penne'])
  })
})
