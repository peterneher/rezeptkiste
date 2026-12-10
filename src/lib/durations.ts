// Zeitangaben in Zubereitungsschritten erkennen („20 Minuten köcheln“, „1 Std. 30 Min.“,
// „5–7 Min.“, „eine halbe Stunde“, „1 ½ hours“), damit der Kochmodus sie als Timer anbietet.
// Rezepttexte sind frei geschrieben und oft auch englisch – daher beide Sprachen.

export interface Duration {
  /** Position im Text (Zeichen), end exklusiv */
  start: number
  end: number
  /** der erkannte Text, z.B. „20 Minuten“ */
  text: string
  /** Dauer in Sekunden; bei Spannen („5–7 Min.“) der kleinere Wert – lieber früher nachsehen */
  seconds: number
}

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 }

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
const FRAC = '[½¼¾⅓⅔]'
// Ziffern, Dezimalzahl, Bruch („3/4“, „1 1/2“, „1 ½“) – oder ein Zahlwort, das vor einem Leerzeichen endet
const AMOUNT = `(?:\\d+\\s+\\d+\\s*/\\s*\\d+|\\d+\\s*/\\s*\\d+|\\d+(?:[.,]\\d+)?(?:\\s*${FRAC})?|${FRAC}|(?:${WORD_RE})(?=\\s))`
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

function parseAmount(raw: string): number {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ')
  if (s in WORDS) return WORDS[s]
  let m = /^(\d+) (\d+) ?\/ ?(\d+)$/.exec(s)
  if (m) return +m[1] + +m[2] / +m[3]
  m = /^(\d+) ?\/ ?(\d+)$/.exec(s)
  if (m) return +m[1] / +m[2]
  m = new RegExp(`^(\\d+(?:[.,]\\d+)?)? ?(${FRAC})?$`).exec(s)
  if (m) return (m[1] ? parseFloat(m[1].replace(',', '.')) : 0) + (m[2] ? FRACTIONS[m[2]] : 0)
  return NaN
}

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
      const a = parseAmount(g.a)
      const b = g.b ? parseAmount(g.b) : NaN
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

/** längster Timer-Name; was länger ist, wird in der Mitte auf SHORT_MAX gekürzt */
const NAME_MAX = 40
const SHORT_MAX = 32
// Abkürzungen, nach denen ein Punkt keinen Satz beendet („ca. 20 Min.“, „z. B.“); einzelne Buchstaben ohnehin.
// „Min.“/„Std.“ fehlen absichtlich: „… 40 Min. Danach …“ beendet den Satz.
const ABBR = new Set(['ca', 'bzw', 'evtl', 'ggf', 'usw', 'etc', 'inkl', 'zzgl', 'mind', 'max', 'gr', 'pkg', 'pck', 'pkt', 'stk', 'bd', 'geh', 'gestr', 'el', 'tl', 'msp', 'nr', 'vgl', 'bspw', 'approx', 'tbsp', 'tsp', 'oz', 'lb', 'lbs'])
// Füllwörter direkt vor der Zeitangabe: „für weitere ca. 10 Minuten“, „nach 5 Min.“, „je 3 Min.“, „for 25 minutes“
const FILLER_END = /(^|[^\p{L}])(?:ca\.|circa|zirka|etwa|ungefähr|rund|knapp|mind\.|mindestens|max\.|maximal|höchstens|noch|nochmal|nochmals|weitere[nrs]?|für|nach|in|während|binnen|innerhalb|bis zu|letzten|ersten|den|die|der|je|jeweils|oder|about|approx\.|approximately|around|roughly|for|another|after|within|further|at least|up to|additional|the|last|first|each|or)\s*$/iu
// Verbindungen am Anfang oder Ende, die nach dem Herauslösen übrig bleiben können
const LINK_START = /^(?:und|and|oder|or|dann|then|anschließend|danach|nun|jetzt|now)(?:\s+|$)/i
const LINK_END = /(?:^|\s+)(?:und|and|oder|or|dann|then)$/i
// schwache Wörter, mit denen ein gekürzter Name nicht vor dem „…“ enden soll
const WEAK = /^(?:an|in|im|am|auf|bei|mit|zu|zum|zur|den|dem|der|die|das|des|ein|eine|einem|einer|einen|und|oder|von|vom|aus|über|unter|bis|the|a|on|at|with|to|of|for|and|or|until)$/i

/** Satzgrenzen (Index nach dem Satzzeichen) */
function sentenceEnds(text: string): number[] {
  const ends: number[] = []
  for (const m of text.matchAll(/[.!?;:…](?=\s|$)|\n/g)) {
    const i = m.index
    if (m[0] === '.') {
      const word = /(?:^|[^\p{L}°])(\p{L}+)$/u.exec(text.slice(0, i))?.[1]
      if (word && (word.length === 1 || ABBR.has(word.toLowerCase()))) continue
      // Ordnungszahl: „die 2. Hälfte“
      if (/\d$/.test(text.slice(0, i))) continue
      // „ca. 20“, „Min. backen“: geht es klein oder mit Ziffer weiter, ist es kein Satzende
      if (/^\s+[\p{Ll}\d]/u.test(text.slice(i + 1))) continue
    }
    ends.push(i + 1)
  }
  return ends
}

const ARTICLE_START = /^\s*(?:der|die|das|den|dem|des|ein|eine|einen|einem|einer|the|a|an)\s+/i

/** Komma oder „und“ in einer Aufzählung („Zwiebeln, Möhren und Lauch“, „die Zwiebeln, den Knoblauch“):
 *  großgeschriebenes Wort davor und danach – außer direkt hinter einer Zeitangabe („20 Minuten, dann …“) */
function inList(text: string, m: RegExpExecArray, all: Duration[]): boolean {
  if (!/^(?:,|\s(?:und|and|sowie)\s)$/i.test(m[0])) return false
  if (all.some((o) => o.end <= m.index && /^[\s.)]*$/.test(text.slice(o.end, m.index)))) return false
  const next = text.slice(m.index + m[0].length).replace(ARTICLE_START, '')
  return /(?:^|\s)\p{Lu}\S*$/u.test(text.slice(0, m.index).trimEnd()) && /^\s*\p{Lu}/u.test(next)
}

/** Bereich um [start, end) zwischen den nächsten Trennstellen (Treffer von `re`), nie innerhalb einer Zeitangabe
 *  („5 – 7 Min.“); mit `lists` auch nicht in Aufzählungen */
function around(text: string, start: number, end: number, re: RegExp, all: Duration[], lists: boolean): [number, number] {
  let from = 0
  let to = text.length
  for (const m of text.matchAll(re)) {
    if (all.some((o) => m.index >= o.start && m.index < o.end) || (lists && inList(text, m, all))) continue
    if (m.index + m[0].length <= start) from = m.index + m[0].length
    else if (m.index >= end) {
      to = m.index
      break
    }
  }
  return [from, to]
}

function tidy(s: string): string {
  s = s.replace(/\(\s*\)/g, ' ').replace(/\s+/g, ' ').replace(/\s+([,.;:!?)])/g, '$1').replace(/\(\s+/g, '(')
  let prev
  do {
    prev = s
    s = s.replace(/^[\s,;:.!?–—-]+|[\s,;:.!?–—-]+$/g, '').replace(LINK_START, '').replace(LINK_END, '')
  } while (s !== prev)
  if (!/\p{L}{2}/u.test(s)) return ''
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** Text in [from, to) ohne die Zeitangaben darin samt Füllwörtern („nach 10 Minuten“, „10 Minuten lang“) */
function withoutDurations(text: string, from: number, to: number, all: Duration[]): string {
  let out = ''
  let pos = from
  for (const d of all) {
    if (d.start < from || d.end > to) continue
    out += text.slice(pos, d.start)
    let prev
    do {
      prev = out
      out = out.replace(FILLER_END, '$1')
    } while (out !== prev)
    out += ' '
    pos = d.end
    // „10 Minuten lang rühren“, „30 minutes or until golden“
    const lang = /^\s*(?:lang|long|oder|or)(?!\p{L})/iu.exec(text.slice(pos, to))
    if (lang) pos += lang[0].length
  }
  return tidy(out + text.slice(pos, to))
}

/** zu lange Namen kürzen – im Deutschen steht das Verb am Ende, also hinten nichts weglassen:
 *  erst Klammern, dann vordere Teile bis zu einem Komma, sonst in der Mitte („Den Teig … gehen lassen“) */
function shorten(s: string): string {
  if (s.length <= NAME_MAX) return s
  s = s.replace(/\s*\([^()]*\)/g, '')
  if (s.length <= NAME_MAX) return s
  const parts = s.split(', ')
  for (let k = 1; k < parts.length; k++) {
    const rest = parts.slice(k).join(', ')
    if (rest.length <= NAME_MAX && rest.includes(' ')) return rest.charAt(0).toUpperCase() + rest.slice(1)
  }
  const words = s.split(' ')
  let tailCount = Math.min(2, words.length - 1)
  if (words.slice(-tailCount).join(' ').length > SHORT_MAX / 2) tailCount = 1
  const tail = words.slice(-tailCount).join(' ')
  if (tailCount < 1 || tail.length > SHORT_MAX - 4) return `${s.slice(0, SHORT_MAX - 1).trimEnd()}…`
  const head: string[] = []
  for (const w of words.slice(0, words.length - tailCount)) {
    if ([...head, w].join(' ').length + tail.length + 3 > SHORT_MAX) break
    head.push(w)
  }
  while (head.length > 1 && WEAK.test(head.at(-1)!)) head.pop()
  // schon das erste Wort zu lang („Schweinefiletmedaillons …“): nur das Ende
  const short = head.length ? `${head.join(' ').replace(/[,;:]$/, '')} … ${tail}` : tail
  return short.charAt(0).toUpperCase() + short.slice(1)
}

/**
 * Name für einen Timer aus einer Zeitangabe im Schritt: der Satz drumherum ohne die Zeitangabe
 * („Teig 2 Stunden gehen lassen.“ → „Teig gehen lassen“). Ist der Satz zu lang oder stehen darin
 * weitere Zeitangaben, nur der Teilsatz (bis zum Komma, sonst bis „und“). Leer, wenn kein Text bleibt
 * oder sich der Teil nicht von dem einer anderen Zeitangabe trennen lässt – zwei Timer sollen nie gleich heißen.
 */
export function timerName(text: string, d: Pick<Duration, 'start' | 'end'>): string {
  const all = findDurations(text)
  let from = 0
  let to = text.length
  for (const e of sentenceEnds(text)) {
    if (e <= d.start) from = e
    else if (e >= d.end) {
      to = e
      break
    }
  }
  const CLAUSE = /,(?=\s)|\s[–—-]\s/g
  const PART = /,(?=\s)|\s[–—-]\s|\s(?:und|and|dann|then|anschließend|danach|sowie)\s/gi
  const candidate = ([a, b]: [number, number]) => {
    a = Math.max(from, a)
    b = Math.min(to, b)
    return {
      name: withoutDurations(text, a, b, all),
      // keine weitere Zeitangabe im Bereich
      alone: !all.some((o) => o.start !== d.start && o.start >= a && o.end <= b),
    }
  }
  // vom ganzen Satz zum kleinsten Teilsatz; Aufzählungen bleiben dabei zusammen
  const candidates = [[from, to] as [number, number], around(text, d.start, d.end, CLAUSE, all, true), around(text, d.start, d.end, PART, all, true)]
    .map(candidate)
    .filter((c) => c.name && c.alone)
  const best = candidates.find((c) => c.name.length <= NAME_MAX)
    ?? candidates.at(-1)
    // mehrere Zeitangaben in einer Aufzählung („Den Reis 20 Minuten im Ofen, das Gemüse 10 Minuten …“): an jeder Trennstelle
    ?? [candidate(around(text, d.start, d.end, PART, all, false))].find((c) => c.name && c.alone)
  return best ? shorten(best.name) : ''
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
