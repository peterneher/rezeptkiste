// Nährwerte aus Zutaten berechnen – mit der Schweizer Nährwertdatenbank (src/lib/nutritionData.ts).
// Die App sucht pro Zutat passende Lebensmittel heraus (candidates), die KI im Worker wählt das richtige
// und schätzt nur das Gewicht von Angaben wie „1 Zwiebel“. Gerechnet wird hier, nicht von der KI.
import type { Ingredient, Nutrition } from './model.ts'
import type { FoodRow } from './nutritionData.ts'

export interface Food {
  id: number
  name: string
  synonyms: string[]
  /** pro 100 g */
  kcal: number
  fat: number
  carbs: number
  protein: number
  /** g pro ml, falls bekannt */
  density?: number
}

export const toFood = (r: FoodRow): Food => ({
  id: r[0], name: r[1], synonyms: r[2] ? r[2].split(';') : [], kcal: r[3], fat: r[4], carbs: r[5], protein: r[6],
  ...(r[7] > 0 ? { density: r[7] } : {}),
})

let loaded: Promise<{ foods: Food[]; source: string }> | undefined
/** Tabelle erst bei Bedarf laden (eigener Teil des App-Pakets, rund 20 KB komprimiert) */
export function loadFoods() {
  loaded ??= import('./nutritionData.ts').then((m) => ({ foods: m.FOODS.map(toFood), source: m.SOURCE }))
  return loaded
}

// ---------- Zuordnung Zutat -> Lebensmittel ----------

/** klein, ß -> ss (Schweizer Schreibung), Umlaute und Akzente vereinfacht */
const fold = (s: string) =>
  s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '')

/** grobe Grundform: „Kartoffeln“, „Tomaten“, „Eier“ -> „kartoffel“, „tomat“, „ei“ (auf beiden Seiten gleich angewendet) */
const stem = (w: string) => (w.length >= 5 ? w.replace(/(en|er|e)$/, '').replace(/ln$/, 'l') : w)

/** Wörter, die beim Zuordnen nichts aussagen */
const STOP = new Set(['und', 'oder', 'mit', 'ohne', 'von', 'aus', 'fur', 'zum', 'zur', 'der', 'die', 'das', 'frisch', 'frische', 'frischer', 'klein', 'kleine', 'gross', 'grosse', 'mittelgross', 'etwas', 'ca', 'evtl'])

/** Zubereitungen in der Tabelle: für eine Zutat ist meist der Rohzustand gemeint */
const PREPARED = new Set(['gekocht', 'gedunstet', 'gedampft', 'gebraten', 'gebacken', 'geroestet', 'gerostet', 'zubereitet', 'hausgemacht', 'frittiert', 'paniert', 'aufgewarmt', 'abgetropft', 'konserve', 'eingelegt', 'getrocknet', 'gedorrt'].map(stem))

/** deutsche Begriffe -> Schreibweise der Schweizer Tabelle (auf gefaltetem Text) */
const ALIASES: [RegExp, string][] = [
  [/\bsaure sahne\b|\bschmand\b|\bcreme fraiche\b/g, 'sauerrahm'],
  [/\bschlagsahne\b|\bsahne\b/g, 'vollrahm'],
  [/\bkochsahne\b/g, 'halbrahm'],
  [/\bhahnchenbrust(filet)?s?\b|\bhuhnerbrust\b/g, 'poulet brust'],
  [/\bhahnchen\w*|\bhuhnchen\w*|\bhuhn\b/g, 'poulet'],
  [/\bputenbrust\w*/g, 'truthahn brust'],
  [/\bpute\w*/g, 'truthahn'],
  [/\brinderhack\w*/g, 'rind gehacktes'],
  [/\bhackfleisch\b|\bhack\b|\bgehacktes\b/g, 'gehacktes'],
  // erst die Schoten, dann das Gewürz – sonst würde aus „paprika gewurz“ wieder „peperoni“
  [/\bpaprika(schote)?n?\b(?! ?(pulver|edelsuss|rosenscharf|gewurz))/g, 'peperoni'],
  [/\bpaprikapulver\b|\bpaprika (pulver|edelsuss|rosenscharf)\b/g, 'paprika gewurz'],
  [/\bknoblauchzehen?\b/g, 'knoblauch'],
  [/\bchampignons\b/g, 'champignon'],
  [/\bbrokkoli\b/g, 'broccoli'],
  [/\bgeriebener kase\b|\breibekase\b/g, 'reibkase'],
  [/\b(gouda|edamer|bergkase|gruyere|greyerzer|tilsiter|appenzeller|leerdammer|cheddar|butterkase|kase)\b/g, 'hart halbhartkase'],
  [/\bmohren?\b|\bmohrruben?\b|\bmoehren?\b/g, 'karotte'],
  [/\bporree\b/g, 'lauch'],
  [/\brote bete\b|\brote beete\b/g, 'rande'],
  [/\b(nudeln|spaghetti|pasta|makkaroni|penne|fusilli|tagliatelle|bandnudeln|lasagneplatten|farfalle|spatzle)\b/g, 'teigwaren'],
  [/\bweizenmehl\b|\bmehl type? ?(405|550)\b/g, 'mehl hell'],
  [/\bpuderzucker\b|\bstaubzucker\b|\bkristallzucker\b/g, 'zucker weiss'],
  [/\bbrauner zucker\b/g, 'zucker braun'],
  [/\beigelbe?\b|\beidotter\b/g, 'huhnereigelb'],
  [/\beiweisse?\b|\beiklar\b/g, 'huhnereiweiss'],
  [/\beier\b|\bei\b/g, 'huhnerei'],
  [/\bwalnuss\w*/g, 'baumnuss'],
  [/\bspeisestarke\b/g, 'maisstarke'],
  [/\bblattspinat\b/g, 'spinat'],
  [/\bschweinefleisch\b/g, 'schwein fleisch'],
  [/\brindfleisch\b/g, 'rind fleisch'],
  [/\b(pflanzenol|speiseol|bratol|ol)\b/g, 'rapsol'],
  [/\bfrischhefe\b|\bhefe\b/g, 'backerhefe'],
  [/\bkokosmilch\b/g, 'kokosnussgetrank'],
  [/\bschlagrahm\b/g, 'vollrahm'],
]

/**
 * Zutaten ohne passenden Eintrag in der Tabelle: Brühe, Fond und Wasser. Sonst landen sie bei
 * „Brühwurst“ oder „Gemüse, roh“ – bei „1 l Brühe“ wären das Hunderte kcal zu viel.
 */
const NO_MATCH = /\b(\w*bruhe|\w*bouillon|bruhwurfel|fond|\w+fond|wasser|mineralwasser|leitungswasser|eiswasser|eiswurfel)\b/

/** Wörter für den Vergleich; aliases nur für die Zutat, nicht für die Tabelle */
const words = (s: string, aliases = false) => {
  let t = fold(s)
  if (aliases) for (const [re, to] of ALIASES) t = t.replace(re, to)
  return t.split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem)
}

interface Indexed {
  food: Food
  /** Wörter des Namens (erstes = Hauptwort) */
  main: string[]
  /** Wörter der Synonyme */
  syn: string[]
}
const index = new WeakMap<Food[], Indexed[]>()
const indexed = (foods: Food[]) => {
  let ix = index.get(foods)
  if (!ix) {
    ix = foods.map((food) => ({ food, main: words(food.name), syn: food.synonyms.flatMap((s) => words(s)) }))
    index.set(foods, ix)
  }
  return ix
}

/** Wort der Zutat passt zu einem Wort der Tabelle: gleich, oder als Teil eines zusammengesetzten Worts */
function wordScore(w: string, fw: string): number {
  if (w === fw) return 3
  // zusammengesetzte Wörter: Das Grundwort steht hinten („weizenmehl“ ist ein „mehl“) und zählt mehr
  // als der Anfang („lachsfilet“ ~ „lachs“)
  if (fw.length >= 4 && w.endsWith(fw)) return 2
  if (fw.length >= 4 && w.startsWith(fw)) return 1.5
  if (w.length >= 4 && (fw.endsWith(w) || fw.startsWith(w))) return 1
  return 0
}

/** Eigenschaftswörter zählen wenig: bei „rote Linsen“ entscheidet „Linse“, nicht „rot“ */
const MINOR = new Set(['rot', 'grun', 'gelb', 'weiss', 'schwarz', 'braun', 'hell', 'dunkel', 'ganz', 'gemahl', 'gehackt', 'geschalt', 'gross', 'fein', 'grob'].map(stem))

/** die passendsten Lebensmittel für eine Zutat (die KI wählt daraus) */
export function candidates(foods: Food[], name: string, n = 8): Food[] {
  if (NO_MATCH.test(fold(name))) return []
  const ws = words(name, true)
  if (!ws.length) return []
  const scored: [number, Food][] = []
  for (const { food, main, syn } of indexed(foods)) {
    let score = 0
    let mainHit = false
    for (const w of ws) {
      let best = 0
      main.forEach((fw, i) => {
        const s = wordScore(w, fw)
        if (s > best) best = s
        if (s >= 1.5 && i === 0 && !MINOR.has(w)) mainHit = true
      })
      // Synonyme: ein genauer Treffer zählt voll („Weisswein“), Teilwörter etwas weniger als im Namen
      for (const fw of syn) {
        const s = wordScore(w, fw)
        best = Math.max(best, s === 3 ? 3 : s - 1)
      }
      score += MINOR.has(w) ? Math.min(best, 1) : best
    }
    if (score <= 0) continue
    if (mainHit) score += 3
    for (const fw of main) {
      if (PREPARED.has(fw) && !ws.includes(fw)) score -= 1
      if (fw === 'roh') score += 1
      // bei sonst gleichem Treffer die Grundform: „Joghurt, nature“ vor „Joghurt-Butter“
      if (fw === 'natur' || fw === 'durchschnitt') score += 0.5
    }
    // kürzere, allgemeine Namen bevorzugen („Mehl, hell“ vor „Mehl, hell, mit Zusatz von …“)
    score -= main.length * 0.15
    scored.push([score, food])
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length).slice(0, n).map((x) => x[1])
}

// ---------- Gewichte ----------

const WEIGHT: Record<string, number> = { g: 1, gr: 1, gramm: 1, kg: 1000, mg: 0.001 }
const VOLUME: Record<string, number> = { ml: 1, cl: 10, dl: 100, l: 1000, liter: 1000 }

/**
 * Gewicht in g, wenn es sich aus Menge und Einheit ergibt: g, kg – und ml, l nur, wenn die Tabelle
 * die Dichte kennt („250 ml Mehl“ wiegt nicht 250 g). Sonst undefined: Dann schätzt die KI.
 */
export function knownGrams(ing: Pick<Ingredient, 'amount' | 'unit'>, food?: Food): number | undefined {
  if (ing.amount == null || !(ing.amount > 0)) return undefined
  const u = (ing.unit ?? '').trim().toLowerCase().replace(/\.$/, '')
  if (u in WEIGHT) return ing.amount * WEIGHT[u]
  if (u in VOLUME && food?.density) return ing.amount * VOLUME[u] * food.density
  return undefined
}

// ---------- Rechnen ----------

export interface NutritionRow {
  food: Food
  grams: number
}

/** Summe der Zutaten, geteilt durch die Portionen; ganze Zahlen wie beim Webseiten-Import */
export function nutritionPerServing(rows: NutritionRow[], servings: number): Nutrition | undefined {
  if (!rows.length || !(servings > 0)) return undefined
  const sum = (k: 'kcal' | 'fat' | 'carbs' | 'protein') => rows.reduce((a, r) => a + (r.food[k] * r.grams) / 100, 0) / servings
  return {
    kcal: Math.round(sum('kcal')),
    fat: Math.round(sum('fat')),
    carbs: Math.round(sum('carbs')),
    protein: Math.round(sum('protein')),
  }
}
