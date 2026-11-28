// Erzeugt die App-Icons für jedes Farbthema (hell und dunkel) nach public/icons/.
// Farben kommen aus src/styles.css; nach Änderungen dort `npm run icons` ausführen.
import sharp from 'sharp'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { readPalettes, themeName } from './palettes.mjs'

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url))

// Dampfender Kochtopf mit Blatt
const content = (c) => `
  <g transform="translate(-38 -30) scale(1.15)">
    <g fill="none" stroke="${c['ink-3']}" stroke-opacity=".55" stroke-width="18" stroke-linecap="round">
      <path d="M196 180 c-20-24 20-40 0-66"/>
      <path d="M256 174 c-20-24 20-40 0-66"/>
      <path d="M316 180 c-20-24 20-40 0-66"/>
    </g>
    <g fill="${c.accent}">
      <rect x="230" y="196" width="52" height="30" rx="12"/>
      <rect x="116" y="216" width="280" height="32" rx="16"/>
      <rect x="80" y="278" width="72" height="32" rx="16"/>
      <rect x="360" y="278" width="72" height="32" rx="16"/>
      <path d="M128 262 h256 v88 a66 66 0 0 1 -66 66 h-124 a66 66 0 0 1 -66 -66z"/>
    </g>
    <!-- Blatt in Hintergrundfarbe: kontrastiert auch bei grünem Akzent und im Dunkelmodus -->
    <path d="M222 382 C222 326 268 302 304 302 C304 358 262 382 222 382Z" fill="${c.bg}" opacity=".9"/>
    <path d="M232 372 L292 314" stroke="${c.accent}" stroke-width="8" stroke-linecap="round"/>
  </g>`

const svg = (c, { rounded = true, scale = 1 } = {}) => {
  const off = (512 * (1 - scale)) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512"${rounded ? ' rx="112"' : ''} fill="${c.bg}"/>
  <g transform="translate(${off} ${off}) scale(${scale})">${content(c)}
  </g>
</svg>
`
}

const png = (s, size, file) =>
  sharp(Buffer.from(s), { density: 300 }).resize(size, size).png({ compressionLevel: 9 }).toFile(dir + file)

// Ordner leeren statt löschen (unter Windows oft gesperrt, wenn er gerade geöffnet ist)
await mkdir(dir, { recursive: true })
for (const f of await readdir(dir)) await rm(dir + f)
for (const t of readPalettes()) {
  const n = themeName(t)
  await writeFile(dir + `${n}.svg`, svg(t.vars))
  await png(svg(t.vars), 192, `${n}-192.png`)
  await png(svg(t.vars), 512, `${n}-512.png`)
  // iOS und Android runden selbst ab -> volle Fläche
  await png(svg(t.vars, { rounded: false }), 180, `${n}-180.png`)
  // Maskable: Inhalt in die Safe-Zone (80 %) verkleinern
  await png(svg(t.vars, { rounded: false, scale: 0.8 }), 512, `${n}-maskable.png`)
}
console.log('Icons erzeugt')
