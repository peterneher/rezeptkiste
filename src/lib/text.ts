// Texte aus fremden Quellen (Rezeptseiten, Antworten der KI, Bilddienste) in schlichten Text:
// HTML-Tags und Entities entfernen, Leerraum zusammenfassen.

/** benannte HTML-Entities, die auf Rezeptseiten vorkommen (Groß-/Kleinschreibung zählt) */
const ENTITIES: Record<string, string> = {
  amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', shy: '', ensp: ' ', emsp: ' ', thinsp: ' ',
  auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß',
  eacute: 'é', egrave: 'è', ecirc: 'ê', aacute: 'á', agrave: 'à', acirc: 'â', ccedil: 'ç', ntilde: 'ñ',
  iacute: 'í', oacute: 'ó', uacute: 'ú',
  deg: '°', ndash: '–', mdash: '—', minus: '−', times: '×', middot: '·', bull: '•', hellip: '…', euro: '€',
  frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔',
  rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bdquo: '„', sbquo: '‚', laquo: '«', raquo: '»',
  copy: '©', reg: '®', trade: '™',
}

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
  })
}

/** nur echte Tags ("<b>", "</p>", "<br/>") entfernen – "< 5 °C" oder "> 100" bleiben stehen */
function stripTags(s: string): string {
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|div)>/gi, '\n')
    .replace(/<\/?[a-z][^<>]*>/gi, '')
}

/** HTML-Reste und Entities entfernen, Leerraum zusammenfassen; Absätze bleiben */
export function cleanText(v: unknown): string {
  if (typeof v !== 'string' && typeof v !== 'number') return ''
  // Tags vor und nach dem Dekodieren entfernen: manche Seiten kodieren HTML doppelt ("&lt;b&gt;")
  return stripTags(decodeEntities(stripTags(String(v))))
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** wie cleanText, aber in einer Zeile (Zeilenumbrüche werden zu Leerzeichen) */
export const oneLine = (v: unknown) => cleanText(v).replace(/\s*\n\s*/g, ' ')
