// Beispielrezepte für die Demo (öffentlich, keine Familienrezepte)
import type { Recipe } from './model.ts'
import { newId, today } from './model.ts'

type Sample = Omit<Recipe, 'id' | 'created' | 'updated' | 'images'>

const SAMPLES: Sample[] = [
  {
    slug: 'kaesespaetzle',
    name: 'Käsespätzle',
    description: 'Hausgemachte Spätzle mit würzigem Bergkäse und Röstzwiebeln.',
    category: 'Kochen & Braten',
    servings: { amount: 4, unit: 'Portionen' },
    time_min: 45,
    difficulty: 2,
    tags: ['Schwäbisch', 'Hauptgericht', 'Familienrezept'],
    diet: ['vegetarian'],
    allergens: ['gluten', 'egg', 'milk'],
    nutrition_per_serving: { kcal: 780, fat: 38, carbs: 70, protein: 36 },
    ingredients: [
      { title: 'Spätzleteig', items: [
        { amount: 500, unit: 'g', name: 'Mehl', note: 'Type 405' },
        { amount: 5, name: 'Eier' },
        { amount: 150, unit: 'ml', name: 'Mineralwasser' },
        { amount: 1, unit: 'TL', name: 'Salz' },
      ] },
      { title: 'Käse & Zwiebeln', items: [
        { amount: 300, unit: 'g', name: 'Bergkäse', note: 'gerieben' },
        { amount: 3, name: 'Zwiebeln' },
        { amount: 2, unit: 'EL', name: 'Butter' },
        { unit: 'n.B.', name: 'Schnittlauch' },
      ] },
    ],
    steps: [
      { title: 'Teig', steps: [
        'Mehl, Eier, Salz und Wasser verrühren und so lange schlagen, bis der Teig Blasen wirft. 10 Minuten ruhen lassen.',
      ] },
      { title: 'Zwiebeln', steps: [
        'Zwiebeln in Ringe schneiden und in Butter langsam goldbraun braten.',
      ] },
      { title: 'Fertigstellen', steps: [
        'Teig portionsweise in kochendes Salzwasser schaben. Sobald die Spätzle oben schwimmen, abschöpfen.',
        'Spätzle und Käse abwechselnd in eine warme Form schichten, mit Röstzwiebeln und Schnittlauch servieren.',
      ] },
    ],
    tips: 'Mit grünem Salat servieren. Reste lassen sich in der Pfanne mit etwas Butter wunderbar aufbraten.',
  },
  {
    slug: 'linsen-dal',
    name: 'Rotes Linsen-Dal',
    description: 'Cremiges Dal mit Kokosmilch, Tomaten und Garam Masala – fertig in 30 Minuten.',
    category: 'Kochen & Braten',
    servings: { amount: 4, unit: 'Portionen' },
    time_min: 30,
    difficulty: 1,
    tags: ['Indisch', 'Curry', 'Hülsenfrüchte', 'Schnell', 'One-Pot'],
    diet: ['vegan', 'vegetarian', 'gluten-free', 'lactose-free'],
    allergens: [],
    nutrition_per_serving: { kcal: 420, fat: 16, carbs: 48, protein: 18 },
    ingredients: [{ title: '', items: [
      { amount: 250, unit: 'g', name: 'rote Linsen' },
      { amount: 1, name: 'Zwiebel' },
      { amount: 2, unit: 'Zehen', name: 'Knoblauch' },
      { amount: 1, unit: 'cm', name: 'Ingwer' },
      { amount: 400, unit: 'ml', name: 'Kokosmilch' },
      { amount: 1, unit: 'Dose', name: 'gehackte Tomaten' },
      { amount: 500, unit: 'ml', name: 'Gemüsebrühe' },
      { amount: 2, unit: 'TL', name: 'Garam Masala' },
      { amount: 1, unit: 'TL', name: 'Kurkuma' },
      { amount: 0.5, name: 'Limette', note: 'Saft' },
    ] }],
    steps: [{ title: '', steps: [
      'Zwiebel, Knoblauch und Ingwer fein hacken und in etwas Öl glasig anschwitzen.',
      'Gewürze kurz mitrösten, dann Linsen, Tomaten, Kokosmilch und Brühe zugeben.',
      'Etwa 20 Minuten köcheln lassen, bis die Linsen zerfallen. Mit Limettensaft und Salz abschmecken.',
    ] }],
  },
  {
    slug: 'zwetschgenkuchen',
    name: 'Zwetschgenkuchen vom Blech',
    description: 'Hefeteig, reichlich Zwetschgen und knusprige Streusel.',
    category: 'Backen & Süßspeisen',
    servings: { amount: 20, unit: 'Stück' },
    time_min: 150,
    difficulty: 3,
    tags: ['Blechkuchen', 'Hefeteig', 'Kaffee & Kuchen', 'Deutsch'],
    diet: ['vegetarian'],
    allergens: ['gluten', 'egg', 'milk'],
    ingredients: [
      { title: 'Hefeteig', items: [
        { amount: 500, unit: 'g', name: 'Mehl' },
        { amount: 1, unit: 'Würfel', name: 'Hefe' },
        { amount: 250, unit: 'ml', name: 'Milch', note: 'lauwarm' },
        { amount: 75, unit: 'g', name: 'Zucker' },
        { amount: 75, unit: 'g', name: 'Butter', note: 'weich' },
        { amount: 1, name: 'Ei' },
      ] },
      { title: 'Belag', items: [
        { amount: 2, unit: 'kg', name: 'Zwetschgen' },
      ] },
      { title: 'Streusel', items: [
        { amount: 200, unit: 'g', name: 'Mehl' },
        { amount: 125, unit: 'g', name: 'Zucker' },
        { amount: 125, unit: 'g', name: 'Butter' },
        { amount: 1, unit: 'TL', name: 'Zimt' },
      ] },
    ],
    steps: [
      { title: 'Teig', steps: [
        'Hefe in der Milch auflösen, mit den übrigen Teigzutaten 8 Minuten kneten und abgedeckt 1 Stunde gehen lassen.',
      ] },
      { title: 'Belegen', steps: [
        'Zwetschgen waschen, entsteinen und einschneiden.',
        'Teig auf einem gefetteten Blech ausrollen und dicht mit Zwetschgen belegen.',
        'Streuselzutaten krümelig verkneten und darüberstreuen.',
      ] },
      { title: 'Backen', steps: [
        'Bei 180 °C Ober-/Unterhitze etwa 40 Minuten backen.',
      ] },
    ],
  },
  {
    slug: 'shakshuka',
    name: 'Shakshuka',
    description: 'Eier pochiert in würziger Paprika-Tomatensauce, dazu frisches Brot.',
    category: 'Kochen & Braten',
    servings: { amount: 2, unit: 'Portionen' },
    time_min: 25,
    difficulty: 1,
    tags: ['Frühstück', 'Schnell', 'One-Pot', 'Arabisch'],
    diet: ['vegetarian', 'gluten-free'],
    allergens: ['egg'],
    nutrition_per_serving: { kcal: 310, fat: 18, carbs: 20, protein: 17 },
    ingredients: [{ title: '', items: [
      { amount: 1, name: 'rote Paprika' },
      { amount: 1, name: 'Zwiebel' },
      { amount: 2, unit: 'Zehen', name: 'Knoblauch' },
      { amount: 1, unit: 'Dose', name: 'stückige Tomaten' },
      { amount: 1, unit: 'TL', name: 'Kreuzkümmel' },
      { amount: 1, unit: 'TL', name: 'Paprikapulver', note: 'geräuchert' },
      { amount: 4, name: 'Eier' },
      { unit: 'n.B.', name: 'Petersilie' },
    ] }],
    steps: [{ title: '', steps: [
      'Paprika, Zwiebel und Knoblauch würfeln und in Olivenöl weich dünsten.',
      'Gewürze und Tomaten zugeben, 10 Minuten einkochen lassen.',
      'Vier Mulden formen, Eier hineingleiten lassen und zugedeckt 6–8 Minuten stocken lassen.',
      'Mit Petersilie bestreuen und in der Pfanne servieren.',
    ] }],
  },
]

export function sampleRecipes(): Recipe[] {
  const d = today()
  return SAMPLES.map((s) => ({ ...structuredClone(s), id: newId('r'), created: d, updated: d, images: [] }))
}
