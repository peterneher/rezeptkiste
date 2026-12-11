// Zeitangaben in Zubereitungsschritten erkennen („20 Minuten köcheln“, „1 Std. 30 Min.“,
// „5–7 Min.“, „eine halbe Stunde“, „1 ½ hours“), damit der Kochmodus sie als Timer anbietet.
// Rezepttexte sind frei geschrieben und oft auch englisch – daher beide Sprachen.
import { AMOUNT_PATTERN, amountInText } from './amount.ts'

export interface Duration {
  /** Position im Text (Zeichen), end exklusiv */
  start: number
  end: number
  /** der erkannte Text, z.B. „20 Minuten“ */
  text: string
  /** Dauer in Sekunden; bei Spannen („5–7 Min.“) der kleinere Wert – lieber früher nachsehen */
  seconds: number
}

const WORDS: Record<string, number> = {
  eineinhalb: 1.5, anderthalb: 1.5, zweieinhalb: 2.5, dreieinhalb: 3.5, dreiviertel: 0.75,
  ein: 1, eine: 1, einer: 1, einem: 1, einen: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7,
  acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12, fünfzehn: 15, zwanzig: 20, dreißig: 30, vierzig: 40,
  fünfzig: 50, sechzig: 60, neunzig: 90,
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90,
}

// Längere Wörter zuerst, damit „fünfzehn“ nicht als „fünf“ endet
const WORD_RE = Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')
// Ziffern, Dezimalzahl, Bruch („3/4“, „1 1/2“, „1 ½“) – oder ein Zahlwort, das vor einem Leerzeichen endet
const AMOUNT = `(?:${AMOUNT_PATTERN}|(?:${WORD_RE})(?=\\s))`
const UNIT = '(?:sekunden|sekunde|sek\\.?|seconds?|secs?\\.?|minuten|minute|minutes|min\\.?|mins\\.?|stunden|stunde|std\\.?|hours?|hrs?\\.?|h)'
const RANGE = '(?:-|–|—|bis|to|oder|or)'

const RE = new RegExp(
  '(?<![\\p{L}\\d.,/])(?:' +
    // „eine Viertelstunde“, „Dreiviertelstunde“
    '(?<quarter>(?:(?:eine[rnm]?|a)\\s+)?(?<three>drei)?viertelstunde)' +
    // „eine halbe Stunde“, „einer halben Stunde“, „half an hour“
    '|(?<half>(?:eine[rnm]?\\s+)?halbe[nr]?\\s+stunde|half\\s+an\\s+hour)' +
    `|(?<a>${AMOUNT})(?:\\s*${RANGE}\\s*(?<b>${AMOUNT}))?\\s*(?<unit>${UNIT})` +
  ')(?![\\p{L}\\d])',
  'giu',
)

/** Wert einer gefundenen Menge (Zahlwort, Ziffern oder Bruch); NaN, wenn sie sich nicht lesen lässt */
const amountValue = (raw: string): number => WORDS[raw.toLowerCase()] ?? amountInText(raw) ?? NaN

function unitSeconds(unit: string): number {
  const u = unit.toLowerCase()
  if (u.startsWith('st')) return 3600
  if (u.startsWith('s')) return 1
  if (u.startsWith('m')) return 60
  return 3600
}

/** Längste Dauer, die noch als Timer angeboten wird (alles darüber ist eher „über Nacht“) */
const MAX_SECONDS = 48 * 3600

/** alle Zeitangaben im Text, in Reihenfolge; „1 Std. 30 Min.“ wird zu einer Angabe zusammengefasst */
export function findDurations(text: string): Duration[] {
  const found: (Duration & { unit: number })[] = []
  for (const m of text.matchAll(RE)) {
    const g = m.groups!
    let seconds: number
    let unit: number
    if (g.quarter) {
      seconds = (g.three ? 45 : 15) * 60
      unit = 60
    } else if (g.half) {
      seconds = 30 * 60
      unit = 60
    } else {
      unit = unitSeconds(g.unit)
      const a = amountValue(g.a)
      const b = g.b ? amountValue(g.b) : NaN
      seconds = Math.round((Number.isFinite(b) ? Math.min(a, b) : a) * unit)
    }
    if (!(seconds > 0) || seconds > MAX_SECONDS) continue
    found.push({ start: m.index, end: m.index + m[0].length, text: m[0], seconds, unit })
  }

  // „1 Stunde und 20 Minuten“, „1 h 15 min“: direkt folgende kleinere Einheit gehört dazu
  const merged: typeof found = []
  for (const d of found) {
    const last = merged.at(-1)
    if (last && d.unit < last.unit && /^\s*(?:,|und|and)?\s*$/i.test(text.slice(last.end, d.start))) {
      last.end = d.end
      last.text = text.slice(last.start, last.end)
      last.seconds += d.seconds
      last.unit = d.unit
    } else merged.push({ ...d })
  }
  return merged.map(({ start, end, text, seconds }) => ({ start, end, text, seconds }))
}

/** Text in Abschnitte zerlegen: normaler Text und erkannte Zeitangaben abwechselnd */
export function splitDurations(text: string): (string | Duration)[] {
  const out: (string | Duration)[] = []
  let pos = 0
  for (const d of findDurations(text)) {
    if (d.start > pos) out.push(text.slice(pos, d.start))
    out.push(d)
    pos = d.end
  }
  if (pos < text.length) out.push(text.slice(pos))
  return out
}

// ---------- Name eines Timers aus dem Schritttext ----------
// Deutsche Schritte haben das Verb am Ende: „[Objekt] … <Zeit> … <Tätigkeit>“ („Teig abgedeckt 2 Stunden gehen
// lassen“). Der Name ist daher die Tätigkeit direkt hinter der Zeitangabe bis zum Ende des Satzteils, davor
// höchstens das Objekt vom Anfang des Satzteils: „Teig gehen lassen“, „Den Kuchen im Ofen lassen“.
// Steht dahinter keine Tätigkeit („das dauert etwa 10 Minuten“, „(ca. 15 Minuten)“), gibt es keinen Namen –
// lieber „Schritt 3“ als ein Satzfetzen. Englische Schritte haben das Verb vorn („Simmer for 20 minutes“).

/** Tätigkeiten bis zu dieser Länge ganz, sonst nur ihr Kern („unter häufigem Rühren schwach köcheln lassen“) */
const ACTION_MAX = 36
/** längster Name aus Objekt und Tätigkeit */
const NAME_MAX = 40
/** längstes Objekt („Den übrigen Knoblauch“) */
const OBJECT_MAX = 24

// Abkürzungen, nach denen ein Punkt keinen Satz beendet („ca. 20 Min.“, „z. B.“); einzelne Buchstaben ohnehin.
// „Min.“/„Std.“ fehlen absichtlich: „… 40 Min. Danach …“ beendet den Satz.
const ABBR = new Set(['ca', 'bzw', 'evtl', 'ggf', 'usw', 'etc', 'inkl', 'zzgl', 'mind', 'max', 'gr', 'pkg', 'pck', 'pkt', 'stk', 'bd', 'geh', 'gestr', 'el', 'tl', 'msp', 'nr', 'vgl', 'bspw', 'approx', 'tbsp', 'tsp', 'oz', 'lb', 'lbs'])
/** Einheiten, nach deren Punkt eine Zahl folgen darf, ohne dass der Satz endet („1 Std. 30 Min.“) */
const UNIT_ABBR = new Set(['min', 'std', 'sek'])
const ARTICLES = new Set(['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer', 'the', 'a', 'an'])
const PREPOSITIONS = new Set(['an', 'am', 'auf', 'aus', 'bei', 'beim', 'durch', 'für', 'im', 'in', 'ins', 'mit', 'nach', 'ohne', 'über', 'unter', 'vom', 'von', 'vor', 'zu', 'zum', 'zur'])
// Wörter am Anfang eines Satzteils, die kein Objekt sind („Zugedeckt …“, „Bei mittlerer Hitze …“, „Weitere 30 Minuten …“)
const NOT_OBJECT = new Set([...PREPOSITIONS, 'bis', 'während', 'um', 'alle', 'alles', 'ca', 'circa', 'etwa', 'ungefähr', 'mindestens',
  'höchstens', 'weitere', 'weiteren', 'noch', 'nochmal', 'nochmals', 'sofort', 'sobald', 'wenn', 'so', 'dabei', 'darin', 'dazu',
  'inzwischen', 'währenddessen', 'eventuell', 'je', 'jeweils', 'offen', 'kurz', 'gut', 'leicht', 'langsam', 'sanft', 'portionsweise',
  'insgesamt', 'nur', 'es', 'sie', 'er', 'du', 'ich', 'man', 'wir'])
// davor überspringen: „Danach den Reis … ruhen lassen“
const LEADING = new Set(['dann', 'danach', 'anschließend', 'nun', 'jetzt', 'zuerst', 'zunächst'])
// Füllwörter in der Tätigkeit: „bei ca. 25 °C ruhen lassen“
const FILLER = /(?<=^|\s)(?:ca\.?|circa|zirka|etwa|ungefähr)(?=\s|$)/giu
// Eine Tätigkeit mit Subjekt ist kein Name („Mindestens 2 Stunden sollte sie aber köcheln“)
const PRONOUN = /(?<=^|\s)(?:sie|er|es|du|ich|man|wir|ihr)(?=\s|$)/iu
// Trennstellen zwischen Satzteilen; Klammern zählen mit
const CUT_RE = /,\s|\s[–—-]\s|\s(?:und|and|oder|or|dann|then|sowie|anschließend|danach)\s|[()]/gi

const isWord = (w = '') => /^\p{L}[\p{L}/-]*$/u.test(w) // auch „Ober-/Unterhitze“
const isNumber = (w = '') => /^(?:[\d°][\d°.,/–-]*\p{L}*|%)$/u.test(w) // „180“, „°C“, „50 %“
const isLower = (w = '') => /^\p{Ll}+$/u.test(w)
const isNoun = (w = '') => /^\p{Lu}[\p{L}-]*$/u.test(w)
const tidy = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,;:.!?–—()/-]+|[\s,;:.!?–—()/-]+$/g, '')

/** Satzgrenzen (Index nach dem Satzzeichen) */
function sentenceEnds(text: string): number[] {
  const ends: number[] = []
  for (const m of text.matchAll(/[.!?;:…](?=\s|$)|\n/g)) {
    const i = m.index
    if (m[0] === '.') {
      const before = text.slice(0, i)
      const rest = text.slice(i + 1)
      const word = /(?:^|[^\p{L}°])(\p{L}+)$/u.exec(before)?.[1]?.toLowerCase()
      if (word && (word.length === 1 || ABBR.has(word))) continue
      // Ordnungszahl: „die 2. Hälfte“
      if (/\d$/.test(before)) continue
      // „Min. backen“, „Min. „knusprig“ backen“: geht es klein weiter, endet der Satz nicht
      if (/^\s+[„“"‚'»«]?\p{Ll}/u.test(rest)) continue
      if (word && UNIT_ABBR.has(word) && /^\s+\d/.test(rest)) continue
    }
    ends.push(i + 1)
  }
  return ends
}

/** Komma oder „und“ in einer Aufzählung („Zwiebeln, Möhren und Lauch“, „die Zwiebeln, den Knoblauch“): großgeschriebenes
 *  Wort davor und danach – außer direkt hinter einer Zeitangabe („20 Minuten und die Möhren …“) */
function inList(text: string, at: number, sep: string, all: Duration[]): boolean {
  if (!/^(?:,|und|and|sowie|oder|or)$/i.test(sep.trim())) return false
  if (all.some((o) => o.end <= at && /^[\s.)]*$/.test(text.slice(o.end, at)))) return false
  // „… und das übrige Gemüse“: Artikel und ein Eigenschaftswort davor überspringen (ohne i-Flag, sonst passt \p{Ll} auf alles)
  const next = text.slice(at + sep.length).replace(/^\s*(?:[Dd](?:er|ie|as|en|em|es)|[Ee]in(?:e|en|em|er)?|[Tt]he|[Aa]n?)\s+(?:\p{Ll}+\s+(?=\p{Lu}))?/u, '')
  return /(?:^|\s)\p{Lu}\S*$/u.test(text.slice(0, at).trimEnd()) && /^\s*\p{Lu}/u.test(next)
}

/** „zu einem glatten, festen Teig kneten“: Eigenschaft hinter Artikel oder Präposition, Komma, weitere Eigenschaft
 *  und Nomen – dann geht hinter dem Komma kein neuer Satzteil los (anders als bei „…, über Nacht kühl stellen“) */
function adjectiveGoesOn(before: string, rest: string): boolean {
  const adjective = (w: string) => /(?:e|en|em|er|es)$/.test(w) && !ARTICLES.has(w) && !PREPOSITIONS.has(w)
  const prev = /(?:^|\s)(\p{Ll}+)\s+(\p{Ll}+)$/u.exec(before)
  const next = /^(\p{Ll}+)\s+\p{Lu}/u.exec(rest)
  return !!prev && !!next && (ARTICLES.has(prev[1]) || PREPOSITIONS.has(prev[1])) && adjective(prev[2]) && adjective(next[1])
}

/** Trennstellen [at, end) zwischen Satzteilen – nie innerhalb einer Zeitangabe (außer dem Punkt von „Min.“ am Ende) */
function cutsOf(text: string, all: Duration[]): { at: number; end: number }[] {
  const cuts: { at: number; end: number }[] = []
  for (const e of sentenceEnds(text)) {
    if (!all.some((o) => e - 1 >= o.start && e < o.end)) cuts.push({ at: e - 1, end: e })
  }
  for (const m of text.matchAll(CUT_RE)) {
    if (all.some((o) => m.index >= o.start && m.index < o.end)) continue
    if (m[0].startsWith(',') && adjectiveGoesOn(text.slice(0, m.index), text.slice(m.index + m[0].length))) continue
    if (inList(text, m.index, m[0], all)) continue
    cuts.push({ at: m.index, end: m.index + m[0].length })
  }
  return cuts
}

/** Klammern ausblenden (Leerzeichen, damit die Positionen stimmen): fremde ganz, die um die Zeitangabe nur, wenn
 *  außer ihr nichts drinsteht („langsam (mind. 30 Minuten) darin garen“) */
function maskBrackets(text: string, d: Pick<Duration, 'start' | 'end'>): string {
  return text.replace(/\(([^()]*)\)/g, (group, inner: string, at: number) => {
    if (d.start <= at || d.end >= at + group.length) return ' '.repeat(group.length)
    const rest = (text.slice(at + 1, d.start) + ' ' + text.slice(d.end, at + group.length - 1)).replace(FILLER, ' ')
    return /\p{L}/u.test(rest.replace(/(?<=^|\s)(?:mind\.?|mindestens|max\.?)(?=\s|$)/giu, '')) ? group : ` ${inner} `
  })
}

/** Kern einer Tätigkeit: die letzten kleingeschriebenen Wörter (höchstens zwei); ein einzelnes Verb mit dem
 *  Nomen davor („… festen Teig kneten“ → „Teig kneten“, „… in den Backofen geben“) */
function coreOf(action: string): string {
  const w = action.split(' ')
  let n = 0
  while (n < 2 && n < w.length && isLower(w[w.length - 1 - n])) n++
  if (n === 1 && isNoun(w[w.length - 2])) {
    let s = w.length - 2
    if (ARTICLES.has(w[s - 1]?.toLowerCase())) s-- // „die Oliven dazugeben“
    if (PREPOSITIONS.has(w[s - 1]?.toLowerCase())) s-- // „in den Backofen geben“, „im Kühlschrank stellen“
    n = w.length - s
  }
  return w.slice(-n).join(' ')
}

/** Objekt am Anfang des Satzteils: „Teig“, „Den Kuchen“, „den übrigen Knoblauch“; leer bei Aufzählungen */
function objectOf(before: string): string {
  const w = tidy(before).split(' ').filter(Boolean)
  let i = 0
  while (i < w.length && LEADING.has(w[i].toLowerCase())) i++
  const np: string[] = []
  if (ARTICLES.has(w[i]?.toLowerCase())) {
    np.push(w[i++])
    if (isLower(w[i]) && isNoun(w[i + 1])) np.push(w[i++])
  } else if (isNoun(w[i]) && isNoun(w[i + 1]) && /(?:e|en|er|es)$/.test(w[i]) && !NOT_OBJECT.has(w[i].toLowerCase())) {
    np.push(w[i++]) // „Kalte Butter“
  }
  const noun = w[i]
  if (!isNoun(noun)) return ''
  if (!np.length && (NOT_OBJECT.has(noun.toLowerCase()) || /^(?:ab|zu|be|ge)\p{Ll}*t$/iu.test(noun) || /lich$/.test(noun))) return ''
  // Aufzählung („Fisch und Gambas …“) oder Menge dahinter („Restliche 2 EL Öl“): kein einzelnes Objekt
  if (/^(?:und|sowie|oder|&|\d.*)$/i.test(w[i + 1] ?? '')) return ''
  np.push(noun)
  const obj = np.join(' ')
  return obj.length <= OBJECT_MAX ? obj : ''
}

function germanName(before: string, after: string): string {
  let action = tidy(after.replace(/^\s*(?:lang|oder)(?!\p{L})/iu, '').replace(FILLER, ' ').replace(/[„“”"‚‘’»«]/g, ''))
  const words = action.split(' ')
  // endet auf ein Verb (kleingeschrieben), nur Wörter, Zahlen und Grade („bei 180 °C“), ohne Subjekt
  if (!isLower(words.at(-1)) || PRONOUN.test(action)) return ''
  // Komma nur in einer Reihe von Eigenschaften („glatten, festen Teig“)
  if (!words.every((w) => (w.endsWith(',') ? isLower(w.slice(0, -1)) : isWord(w) || isNumber(w)))) return ''
  const core = coreOf(action)
  if (action.length > ACTION_MAX) action = core
  const obj = objectOf(before)
  // nie zwei Nomen hintereinander („Die Sahne Schnee schlagen“)
  const joins = (a: string) => isLower(a.split(' ')[0]) && obj.length + 1 + a.length <= NAME_MAX
  if (!obj || !isLower(action.split(' ')[0])) return action
  if (joins(action)) return `${obj} ${action}`
  return joins(core) ? `${obj} ${core}` : action
}

function englishName(before: string): string {
  let s = tidy(before)
  let prev
  do {
    prev = s
    s = s.replace(/(?:^|\s+)(?:for|about|approx\.?|approximately|around|roughly|another|after|within|further|additional|at least|up to|or|each|the|a)$/i, '')
  } while (s !== prev)
  const w = s.split(' ').filter(Boolean).slice(0, 5)
  while (w.length > 1 && /^(?:the|a|an|in|on|at|with|to|of|and|or)$/i.test(w.at(-1)!)) w.pop()
  return w.length && isWord(w[0]) ? w.join(' ').replace(/[,;:]$/, '') : ''
}

/** Sprache des Texts nach Einheiten und häufigen Wörtern: > 0 englisch, < 0 deutsch, 0 unklar */
const language = (text: string) =>
  (text.match(/\b(?:[Tt]he|and|with|until|into|for|of|minutes?|hours?|mins|hrs?)\b/g)?.length ?? 0) -
  (text.match(/\b(?:[Uu]nd|[Dd]er|[Dd]ie|[Dd]as|[Dd]en|[Dd]em|[Mm]it|[Bb]ei|[Bb]is|[Zz]u|[Ii]m|[Aa]uf|[Cc]a|Minuten|Minute|Stunden?|Std|Min|lassen)\b/g)?.length ?? 0)

/**
 * Name für einen Timer aus einer Zeitangabe im Schritt: die Tätigkeit dahinter, davor höchstens das Objekt
 * („Teig abgedeckt 2 Stunden gehen lassen.“ → „Teig gehen lassen“). Gleiche Namen im selben Schritt werden
 * durchgezählt („Braten“, „Braten (2)“). Leer, wenn sich keine Tätigkeit findet – dann zeigt die App „Schritt 3“.
 */
export function timerName(text: string, d: Pick<Duration, 'start' | 'end'>): string {
  const name = nameAt(text, d)
  if (!name) return ''
  const same = findDurations(text).filter((o) => o.start < d.start && nameAt(text, o) === name).length
  return same ? `${name} (${same + 1})` : name
}

function nameAt(text: string, d: Pick<Duration, 'start' | 'end'>): string {
  const masked = maskBrackets(text, d)
  const all = findDurations(masked)
  // Satzteil um die Zeitangabe: von der letzten Trennstelle (oder Zeitangabe) davor bis zur nächsten dahinter
  let from = 0
  let to = masked.length
  for (const c of cutsOf(masked, all)) {
    if (c.end <= d.start) from = Math.max(from, c.end)
    else if (c.at >= d.start) to = Math.min(to, Math.max(c.at, d.end))
  }
  for (const o of all) {
    if (o.end <= d.start) from = Math.max(from, o.end)
    else if (o.start >= d.end) to = Math.min(to, o.start)
  }
  const before = masked.slice(from, d.start)
  const lang = language(text)
  // unklar („Simmer 10 min.“): deutsch versuchen, sonst englisch
  const name = lang > 0 ? englishName(before) : germanName(before, masked.slice(d.end, to)) || (lang === 0 ? englishName(before) : '')
  return name.charAt(0).toUpperCase() + name.slice(1)
}

/** Restzeit als Uhr: „9:05“, „1:02:03“ (aufgerundet auf volle Sekunden) */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}
