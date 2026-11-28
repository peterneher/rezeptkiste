// Erzeugt die App-Icons für jedes Farbthema (hell und dunkel) nach public/icons/.
// Farben kommen aus src/styles.css; nach Änderungen dort `npm run icons` ausführen.
import sharp from 'sharp'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { readPalettes, themeName } from './palettes.mjs'

const dir = fileURLToPath(new URL('../public/icons/', import.meta.url))

// Kiste mit Deckel und Griff, vorn ein Herz
const content = (c) => `
  <g transform="translate(0 -24)">
    <g fill="${c.accent}">
      <rect x="210" y="128" width="92" height="48" rx="18"/>
      <rect x="104" y="232" width="304" height="200" rx="30"/>
      <!-- Kontur in Hintergrundfarbe trennt den Deckel sichtbar vom Kasten -->
      <rect x="78" y="160" width="356" height="84" rx="24" stroke="${c.bg}" stroke-width="16" paint-order="stroke"/>
    </g>
    <!-- Herz in Hintergrundfarbe: kontrastiert in jedem Thema, hell wie dunkel -->
    <path d="M256 398 C196 360 172 330 172 302 C172 278 190 260 214 260 C232 260 246 270 256 286 C266 270 280 260 298 260 C322 260 340 278 340 302 C340 330 316 360 256 398 Z" fill="${c.bg}"/>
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
