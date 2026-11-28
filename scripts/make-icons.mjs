// Erzeugt die PNG-Icons aus public/favicon.svg
import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const pub = (f) => fileURLToPath(new URL(`../public/${f}`, import.meta.url))
const svg = (await readFile(pub('favicon.svg'))).toString()
const bg = '<rect width="512" height="512" rx="112" fill="#f7f1e6"/>'
const content = svg.replace(bg, '').replace(/<svg[^>]*>/, '').replace('</svg>', '')
const open = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#f7f1e6"/>'
// iOS und Android runden selbst ab -> volle Fläche
const square = `${open}${content}</svg>`
// Maskable: Inhalt in die Safe-Zone (80 %) verkleinern
const maskable = `${open}<g transform="translate(51.2 51.2) scale(.8)">${content}</g></svg>`

const out = (s, size, file) => sharp(Buffer.from(s), { density: 300 }).resize(size, size).png().toFile(pub(file))
await out(svg, 192, 'icon-192.png')
await out(svg, 512, 'icon-512.png')
await out(square, 180, 'apple-touch-icon.png')
await out(maskable, 512, 'icon-maskable-512.png')
console.log('Icons erzeugt')
