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

/** Restzeit als Uhr: „9:05“, „1:02:03“ (aufgerundet auf volle Sekunden) */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}
