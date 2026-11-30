// Nährwerttabelle für „Fehlende Angaben vorschlagen“ aus der Schweizer Nährwertdatenbank erzeugen.
//
//   npm run nutrition                 # lädt die Excel-Datei von XLSX_URL (bei neuer Version die Adresse anpassen)
//   npm run nutrition -- datei.xlsx   # nimmt eine schon heruntergeladene Datei (naehrwertdaten.ch/de/downloads/)
//
// Quelle: Schweizer Nährwertdatenbank, Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV,
// naehrwertdaten.ch – freie Nutzung mit Quellenangabe. Ergebnis: src/lib/nutritionData.ts
// (pro Lebensmittel: [ID, Name, Synonyme, kcal, Fett, Kohlenhydrate, Eiweiß, Dichte] – Werte pro 100 g).
// Ohne Abhängigkeiten: eine .xlsx ist ein Zip-Archiv mit XML-Dateien.
import { readFileSync, writeFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'

/** Version 7.1; neuere Versionen stehen unter https://naehrwertdaten.ch/de/downloads/ */
const XLSX_URL = 'https://naehrwertdaten.ch/wp-content/uploads/2026/07/Schweizer_Nahrwertdatenbank.xlsx'
const OUT = new URL('../src/lib/nutritionData.ts', import.meta.url)

async function download(url) {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${url} – Adresse auf naehrwertdaten.ch/de/downloads/ prüfen`)
  return Buffer.from(await res.arrayBuffer())
}
/** fertige Gerichte und Nahrungsergänzung sind keine Zutaten */
const SKIP_CATEGORY = /^(Gerichte|Speziallebensmittel)\//

/** Dateien aus einem Zip-Archiv lesen (nur „stored“ und „deflate“, wie in .xlsx üblich) */
function unzip(buf) {
  let eocd = buf.length - 22
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--
  if (eocd < 0) throw new Error('Keine Zip-Datei')
  const count = buf.readUInt16LE(eocd + 10)
  let p = buf.readUInt32LE(eocd + 16)
  const files = new Map()
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10)
    const size = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28)
    const extraLen = buf.readUInt16LE(p + 30)
    const commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + size)
    files.set(name, method === 8 ? inflateRawSync(data) : data)
    p += 46 + nameLen + extraLen + commentLen
  }
  return files
}

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&')

/** Zeilen eines Arbeitsblatts als { Spalte: Wert } */
function readSheet(files, sheetName) {
  const wb = files.get('xl/workbook.xml').toString('utf8')
  const rels = files.get('xl/_rels/workbook.xml.rels').toString('utf8')
  const rid = new RegExp(`<sheet [^>]*name="${sheetName}"[^>]*r:id="([^"]+)"`).exec(wb)?.[1]
  const target = new RegExp(`<Relationship [^>]*Id="${rid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1]
  if (!target) throw new Error(`Arbeitsblatt „${sheetName}“ nicht gefunden`)
  const strings = [...files.get('xl/sharedStrings.xml').toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)]
    .map((m) => decode([...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((x) => x[1]).join('')))
  const xml = files.get(`xl/${target.replace(/^\/?xl\//, '')}`).toString('utf8')
  return [...xml.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)].map((r) => {
    const row = {}
    for (const c of r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = /<v>([^<]*)<\/v>/.exec(c[3] ?? '')?.[1] ?? /<t[^>]*>([^<]*)<\/t>/.exec(c[3] ?? '')?.[1] ?? ''
      row[c[1]] = /t="s"/.test(c[2]) ? strings[+v] : decode(v)
    }
    return row
  })
}

/** "12.3" -> 12.3, "<0.5" -> 0.25 (halber Grenzwert), "Sp." (Spuren) -> 0, "k.A." -> undefined */
function value(s) {
  const t = String(s ?? '').trim()
  if (!t || /^k\.?\s?A\.?$/i.test(t)) return undefined
  if (/^Sp\.?$/i.test(t)) return 0
  const lt = /^<\s*([\d.]+)$/.exec(t)
  const n = lt ? +lt[1] / 2 : +t
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : undefined
}

const file = process.argv[2]
const buf = file ? readFileSync(file) : await download(XLSX_URL)
const rows = readSheet(unzip(buf), 'Generische Lebensmittel')
const title = Object.values(rows[0] ?? {})[0] ?? ''
const version = /V\s*([\d.]+)/.exec(title)?.[1] ?? '?'
const headerIdx = rows.findIndex((r) => Object.values(r).includes('Name') && Object.values(r).includes('ID'))
const header = rows[headerIdx]
const col = (re) => {
  const hit = Object.entries(header).find(([, v]) => re.test(v))
  if (!hit) throw new Error(`Spalte ${re} fehlt`)
  return hit[0]
}
const C = {
  id: col(/^ID$/), name: col(/^Name$/), syn: col(/^Synonyme$/), cat: col(/^Kategorie$/), density: col(/^Dichte$/),
  unit: col(/^Bezugseinheit$/), kcal: col(/Kilokalorien/), fat: col(/^Fett, total/), carbs: col(/^Kohlenhydrate, verfügbar/), protein: col(/^Protein/),
}

const foods = []
for (const r of rows.slice(headerIdx + 1)) {
  if (!r[C.id] || !r[C.name] || SKIP_CATEGORY.test(r[C.cat] ?? '')) continue
  if (!/100\s?g/.test(r[C.unit] ?? '')) continue
  const kcal = value(r[C.kcal])
  if (kcal == null) continue
  const density = value(r[C.density])
  foods.push([
    +r[C.id], r[C.name].trim(), (r[C.syn] ?? '').split(';').map((s) => s.trim()).filter(Boolean).join(';'),
    Math.round(kcal), value(r[C.fat]) ?? 0, value(r[C.carbs]) ?? 0, value(r[C.protein]) ?? 0, density ?? 0,
  ])
}
foods.sort((a, b) => a[1].localeCompare(b[1], 'de'))

const source = `Schweizer Nährwertdatenbank V ${version}, Bundesamt für Lebensmittelsicherheit und Veterinärwesen BLV, naehrwertdaten.ch`
writeFileSync(OUT, [
  '// Erzeugt mit scripts/make-nutrition.mjs (npm run nutrition) – nicht von Hand ändern.',
  '// Pro Lebensmittel: [ID, Name, Synonyme (;-getrennt), kcal, Fett, Kohlenhydrate, Eiweiß, Dichte (g/ml, 0 = unbekannt)], Werte pro 100 g.',
  `export const SOURCE = ${JSON.stringify(source)}`,
  'export type FoodRow = [number, string, string, number, number, number, number, number]',
  'export const FOODS: FoodRow[] = [',
  ...foods.map((f) => `  ${JSON.stringify(f)},`),
  ']',
  '',
].join('\n'))
console.log(`${foods.length} Lebensmittel (V ${version}) -> src/lib/nutritionData.ts`)
