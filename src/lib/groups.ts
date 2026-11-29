// Automatische Gruppen für die Sortierung „Gruppen“: leitet aus Name, Tags und Zutaten
// ab, wozu ein Rezept gehört (Pasta, Suppe, Kuchen …). Reine Heuristik über Stichwörter.
import type { Recipe } from './model.ts'

export type GroupKey =
  | 'pasta' | 'rice' | 'potatoes' | 'soup' | 'salad' | 'curry' | 'meat' | 'fish' | 'veg'
  | 'pizza' | 'bread' | 'cake' | 'dessert' | 'pancakes' | 'breakfast' | 'drinks' | 'snacks' | 'sauces'
  | 'other'

/**
 * Stichwörter (Regex-Quellen) über gefaltetem Text: klein, ohne Akzente/Umlaute (ä→a), ß→ss.
 * Wörter ohne \b treffen auch in Komposita („Tomatensuppe“).
 */
const KEYWORDS: Record<Exclude<GroupKey, 'other'>, string[]> = {
  pasta: [
    'nudel', 'pasta', 'spaghetti', 'penne', 'tagliatelle', 'fettuccine', 'linguine', 'fusilli', 'farfalle', 'rigatoni',
    'maccheroni', 'makkaroni', 'macaroni', 'lasagne', 'lasagna', 'tortellini', 'tortelloni', 'ravioli', 'cannelloni',
    'gnocchi', 'spatzle', 'orecchiette', 'pappardelle', 'orzo', 'kritharaki', 'conchiglie', 'maultasche', 'carbonara',
    'bolognese', 'aglio e olio', 'arrabbiata', '\\bmie\\b', '\\budon\\b', '\\bsoba\\b',
  ],
  rice: ['(?<![pkg])reis(?!el)', 'risotto', 'paella', 'pilaw', 'pilau', 'biryani', 'biriyani', '\\brice\\b', 'jambalaya', 'bibimbap'],
  potatoes: [
    'kartoffel', 'erdapfel', 'pommes', 'rosti', 'krokette', 'puree', 'knodel', 'kloss', 'schupfnudel', 'reibekuchen',
    'reiberdatschi', 'potato', 'wedges',
  ],
  soup: [
    'suppe', 'eintopf', 'bruhe', 'bouillon', '\\bsoup', '\\bstew\\b', '\\bramen\\b', '\\bpho\\b', 'minestrone', 'borschtsch',
    'borscht', 'gazpacho', 'soljanka', '\\bchili\\b',
  ],
  salad: ['salat', 'salad', 'slaw\\b', '\\bbowls?\\b'],
  curry: ['curry', '\\bdal\\b', 'dhal', 'daal', 'korma', 'tikka', 'masala', 'vindaloo'],
  meat: [
    'fleisch', 'hahnchen', 'huhn', 'huhner', 'chicken', 'pute', 'truthahn', '\\bente\\b', 'entenbrust', 'entenkeule',
    '\\bgans\\b', 'ganse', 'rind', 'schwein', 'lamm', 'kalb', 'hirsch', 'wildschwein', 'schnitzel', 'gulasch', 'braten\\b',
    'steak', 'frikadelle', 'bulette', 'hack', 'kotelett', 'roulade', 'geschnetzeltes', 'wurst', 'cevapcici', 'kebab',
    'kebap', 'doner', 'meatball', 'pflanzerl',
  ],
  fish: [
    'fisch', 'lachs', 'forelle', 'kabeljau', 'dorsch', 'zander', 'scholle', 'hering', 'matjes', 'makrele', 'sardine',
    'garnele', 'shrimp', 'scampi', 'krabbe', 'gamba', 'muschel', 'calamar', 'oktopus', 'meeresfrucht', 'salmon', 'tuna',
    'sushi',
  ],
  veg: [
    'gemuse', 'zucchini', 'aubergine', 'brokkoli', 'broccoli', 'blumenkohl', 'kohl', 'kurbis', 'spinat', 'paprika', 'pilz',
    'champignon', 'pfifferling', 'spargel', 'mangold', 'fenchel', 'karotte', 'mohre', 'rote bete', 'rote beete', 'lauch',
    'porree', 'tomate', 'linsen', 'bohnen', 'kichererbse', 'erbsen', 'tofu', 'tempeh', 'falafel', 'ratatouille',
    'vegetable', 'veggie', '\\bmais\\b', 'sellerie',
  ],
  pizza: ['pizza', 'flammkuchen', 'tarte flambee', 'calzone', 'quiche', 'lahmacun', '\\bpide\\b'],
  bread: [
    'brot', 'semmel', 'baguette', 'ciabatta', 'focaccia', 'zopf', 'bagel', 'croissant', 'brezel', 'breze\\b', 'naan',
    'bread', '\\bbuns?\\b',
  ],
  cake: [
    'kuchen', 'torte', 'tarte\\b', 'muffin', 'cupcake', 'keks', 'platzchen', 'cookie', 'brownie', 'blondie', 'geback(?!en)',
    'strudel', 'schnecke', 'krapfen', 'berliner\\b', 'donut', 'doughnut', 'cheesecake', 'biskuit', 'makrone', 'stollen',
    'baiser', 'meringue', 'scones?\\b', 'madeleine', 'cantuccini', 'florentiner', 'tartelette', 'eclair', 'windbeutel',
    'plunder', '\\bcake\\b',
  ],
  dessert: [
    'dessert', 'nachtisch', 'pudding', 'mousse', 'creme\\b', 'creme brulee', 'tiramisu', 'panna cotta', '(?<!r)eis\\b',
    'eiscreme', 'sorbet', 'parfait', 'grutze', 'kompott', 'crumble', 'milchreis', 'griessbrei', 'griesbrei', 'quarkspeise',
    'trifle', 'souffle', 'zabaione', 'obstsalat',
  ],
  pancakes: ['pfannkuchen', 'eierkuchen', 'pancake', 'crepe', 'palatschinke', 'kaiserschmarrn', 'waffel', 'poffertjes', 'blini'],
  breakfast: [
    'musli', 'granola', 'porridge', 'haferbrei', 'overnight oats', 'bircher', 'ruhrei', 'omelett', 'spiegelei', 'fruhstuck',
    'shakshuka', 'frittata',
  ],
  drinks: [
    'smoothie', 'limonade', 'cocktail', 'punsch', 'gluhwein', 'sirup', 'eistee', 'lassi', 'shake\\b', 'kakao',
    'heisse schokolade', '\\bchai\\b', '\\bbowle\\b', 'likor',
  ],
  snacks: [
    'snack', 'fingerfood', '\\bwraps?\\b', 'sandwich', '\\btoast\\b', 'taco', 'burrito', 'quesadilla', 'nachos', 'enchilada',
    'burger', 'hot ?dog', 'fruhlingsrolle', 'bruschetta', 'crostini', 'chips', 'popcorn', 'spiess', 'empanada', 'samosa',
    'dumpling', 'gyoza', 'nuggets',
  ],
  sauces: [
    'sauce', 'sosse', 'dips?\\b', 'dressing', 'pesto', 'aioli', 'hummus', 'guacamole', '\\bsalsa\\b', 'chutney',
    'marinade', 'aufstrich', 'mayo', 'tzatziki', 'zaziki', 'remoulade', 'vinaigrette', 'ketchup', '\\bjus\\b', 'bechamel',
    'hollandaise', 'gravy', 'marmelade', 'konfiture', 'gelee',
  ],
}

/** bei Zutaten nur die „Sättigungsbeilage“ als Hinweis werten, in dieser Rangfolge */
const INGREDIENT_GROUPS: GroupKey[] = ['pasta', 'rice', 'potatoes']

const PATTERNS = Object.entries(KEYWORDS).flatMap(([group, words]) =>
  words.map((w) => ({ group: group as GroupKey, re: new RegExp(w, 'g') })),
)

export const foldGroupText = (s: string) =>
  s.toLowerCase().replace(/ß/g, 'ss').normalize('NFKD').replace(/\p{M}/gu, '')

/**
 * Bestes Stichwort in einem Text: das am weitesten hinten endende (deutsches Kompositum:
 * „Nudelsalat“ ist ein Salat), bei Gleichstand das längere („Milchreis“ vor „Reis“).
 */
export function bestGroup(text: string, only?: GroupKey[]): GroupKey | undefined {
  const s = foldGroupText(text)
  let best: { group: GroupKey; end: number; start: number } | undefined
  for (const p of PATTERNS) {
    if (only && !only.includes(p.group)) continue
    for (const m of s.matchAll(p.re)) {
      const start = m.index, end = start + m[0].length
      if (!best || end > best.end || (end === best.end && start < best.start)) best = { group: p.group, end, start }
    }
  }
  return best?.group
}

/** „Spaghetti mit Pesto“: der Teil vor „mit/in/an …“ ist das Gericht, der Rest die Beilage */
const SPLIT = /\s(?:mit|in|an|auf|im|vom|von|nach|zu|zum|alla?|al|con|with)\s/i

export function recipeGroup(r: Pick<Recipe, 'name' | 'tags' | 'ingredients'>): GroupKey {
  const [head, ...rest] = r.name.split(SPLIT)
  const fromName = bestGroup(head) ?? (rest.length ? bestGroup(rest.join(' ')) : undefined)
  if (fromName) return fromName
  for (const tag of r.tags) {
    const g = bestGroup(tag)
    if (g) return g
  }
  const found = new Set(r.ingredients.flatMap((s) => s.items).map((i) => bestGroup(i.name, INGREDIENT_GROUPS)))
  return INGREDIENT_GROUPS.find((g) => found.has(g)) ?? 'other'
}

export interface RecipeGroup<R> {
  key: GroupKey
  recipes: R[]
}

/** Rezepte in Gruppen aufteilen; Gruppen nach Name (Sonstiges zuletzt), Reihenfolge innerhalb bleibt */
export function groupRecipes<R extends Pick<Recipe, 'name' | 'tags' | 'ingredients'>>(
  list: R[],
  label: (k: GroupKey) => string,
  locale = 'de',
): RecipeGroup<R>[] {
  const map = new Map<GroupKey, R[]>()
  for (const r of list) {
    const k = recipeGroup(r)
    map.set(k, [...(map.get(k) ?? []), r])
  }
  return [...map.entries()]
    .map(([key, recipes]) => ({ key, recipes }))
    .sort((a, b) => Number(a.key === 'other') - Number(b.key === 'other') || label(a.key).localeCompare(label(b.key), locale))
}
