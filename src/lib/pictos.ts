// Piktogramm (Emoji) zu einem Zutaten-/Einkaufsnamen.
// Wird nur zur Anzeige abgeleitet, nichts davon landet im Repo.
// Reihenfolge zählt: Spezielles vor Allgemeinem (Kokosmilch vor Milch, Paprikapulver vor Paprika).

const L = 'a-zäöüß'
/** irgendwo im Wort – für lange, eindeutige Stämme (Kirschtomaten, Bergkäse) */
const any = (s: string) => `(?:${s})`
/** nur am Wortanfang (gehackte ≠ Hack, Preiselbeeren ≠ Reis) */
const start = (s: string) => `(?<![${L}])(?:${s})`
/** nur am Wortende (Rapsöl, Basmatireis) */
const end = (s: string) => `(?:${s})(?![${L}])`
const or = (...p: string[]) => p.join('|')

const RULES: [string, string][] = [
  // Gewürze, Pulver, Saucen, Dosen – vor den Grundzutaten, aus denen sie bestehen
  ['🧂', any('pulver|gewürz|salz|pfeffer|zimt|kümmel|kurkuma|curry|muskat|masala|vanille|nelke|kardamom|chiliflocken|lorbeer|piment|safran|sternanis')],
  ['🫗', any('essig|soja|sirup')],
  ['🥫', any('tomatenmark|passata|passierte|brühe|fond|bouillon|ketchup|sauce|soße')],
  ['🥥', any('kokos')],
  ['🥜', any('nuss|nüsse|mandel|pinienkern|cashew|pistazie|kerne')],
  ['🫒', any('olive')],
  ['🫗', or(end('öl'), start('öl'))],
  ['🍯', any('honig|marmelade|konfitüre|ahorn')],
  ['🍫', any('schoko|kakao|kuvertüre')],
  ['🌾', any('mehl|grieß|stärke|backpulver|natron')],
  ['🍬', any('zucker(?!schote)')],

  // Getränke
  ['🧃', any('(?<!zitronen|limetten)saft')],
  ['🍷', or(any('(?<!sch)wein(?!stein)'), any('sekt|prosecco'))],
  ['🍺', or(start('bier'), end('bier'))],
  ['☕', any('kaffee|espresso')],
  ['🍵', or(start('tee'), end('tee'))],
  ['💧', any('wasser(?!melone)')],

  // Milchprodukte, Eier
  ['🧀', any('käse|parmesan|mozzarella|gouda|feta|emmentaler|cheddar|ricotta|mascarpone|pecorino|halloumi|camembert|brie|gorgonzola|burrata')],
  ['🧈', any('butter(?!milch)|margarine|ghee')],
  ['🥛', any('milch(?!reis)|sahne|schmand|crème|creme|joghurt|jogurt|quark|kefir')],
  ['🥚', or(`${start('ei|eier|eiern')}(?![${L}])`,start('eigelb|eiweiß|eiklar'))],

  // Fleisch, Fisch
  ['🍗', or(any('hähnchen|hühn|huhn|geflügel|chicken'), start('pute|ente'))],
  ['🥓', any('speck|bacon|schinken|pancetta')],
  ['🌭', any('wurst|würst|salami|chorizo|wiener|frankfurter')],
  ['🦐', any('garnele|shrimp|krabbe|scampi|gamba')],
  ['🐟', any('fisch|lachs|kabeljau|forelle|dorsch|sardelle|sardine|makrele|hering|zander')],
  ['🥩', or(start('hack|rind|kalb|lamm'), any('rinder|schwein|fleisch|steak|gulasch|filet|schnitzel|braten'))],

  // Kohlenhydrate
  ['🍝', any('nudel|spaghetti|pasta|penne|fusilli|tagliatelle|lasagne|makkaroni|maccheroni|spätzle|gnocchi|tortellini|ravioli|farfalle|linguine|orzo')],
  ['🍚', or(start('reis|risotto|basmati'), end('reis'))],
  ['🥣', any('hafer|müsli|porridge|cornflakes|couscous|bulgur|quinoa|polenta')],
  ['🥐', any('croissant|brezel|laugen')],
  ['🥖', any('baguette|ciabatta')],
  ['🍞', any('brot|brötchen|toast|semmel|wrap|tortilla|pita|fladen')],
  ['🍠', any('süßkartoffel')],
  ['🥔', any('kartoffel|erdäpfel|pommes')],

  // Gemüse, Kräuter
  ['🌿', any('petersilie|basilikum|koriander|schnittlauch|dill|minze|thymian|rosmarin|oregano|kräuter|salbei|estragon|majoran|kerbel|liebstöckel')],
  ['🫘', any('kichererbse|bohne|linse|kidney')],
  ['🫛', any('erbse|zuckerschote|edamame')],
  ['🧄', any('knoblauch')],
  ['🧅', any('zwiebel|schalotte')],
  ['🫚', any('ingwer')],
  ['🍅', any('tomate')],
  ['🥕', any('möhre|karotte|rüebli|mohrrübe')],
  ['🌶️', any('chili|peperoni|jalapeño|jalapeno|peperoncino')],
  ['🫑', any('paprika')],
  ['🥒', any('gurke|zucchini|zucchetti')],
  ['🍆', any('aubergine')],
  ['🥦', any('brokkoli|broccoli|blumenkohl|romanesco')],
  ['🍄', any('pilz|champignon|pfifferling|shiitake')],
  ['🌽', start('mais')],
  ['🥑', any('avocado')],
  ['🥬', any('salat|spinat|rucola|kohl|mangold|lauch|porree|wirsing|chicorée|endivie|pak choi|sellerie|fenchel|spargel|kraut')],

  // Obst
  ['🍋', any('zitrone|limette')],
  ['🍊', any('orange|mandarine|clementine|grapefruit')],
  ['🍎', any('apfel|äpfel')],
  ['🍐', any('birne')],
  ['🍌', any('banane')],
  ['🫐', any('heidelbeere|blaubeere|cranberr')],
  ['🍓', any('erdbeere|himbeere|brombeere|johannisbeere|beere')],
  ['🍒', any('kirsche')],
  ['🍇', any('traube|rosine')],
  ['🍑', any('pfirsich|aprikose|nektarine|marille')],
  ['🍍', any('ananas')],
  ['🥭', any('mango')],
  ['🍉', any('melone')],
  ['🥝', any('kiwi')],
]

const COMPILED = RULES.map(([emoji, re]) => [emoji, new RegExp(re)] as const)

/** Emoji für einen Namen, oder undefined, wenn nichts passt */
export function pictoFor(name: string): string | undefined {
  const n = name.toLowerCase()
  for (const [emoji, re] of COMPILED) if (re.test(n)) return emoji
  return undefined
}
