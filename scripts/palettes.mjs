// Liest die Farbthemen aus src/styles.css – damit Icons und Manifeste dieselben Farben
// verwenden wie die Oberfläche, ohne sie ein zweites Mal pflegen zu müssen.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/** @returns {{ id: string, scheme: 'light' | 'dark', vars: Record<string, string> }[]} */
export function readPalettes() {
  const css = readFileSync(fileURLToPath(new URL('../src/styles.css', import.meta.url)), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
  const themes = []
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const sel of selectors.split(',').map((s) => s.trim())) {
      const m = sel.match(/^(\[data-scheme="dark"\])?\[data-palette="([\w-]+)"\]$/)
      if (!m) continue
      const vars = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((v) => [v[1], v[2].trim()]))
      themes.push({ id: m[2], scheme: m[1] ? 'dark' : 'light', vars })
    }
  }
  if (!themes.length) throw new Error('Keine Farbthemen in src/styles.css gefunden')
  return themes
}

export const themeName = (t) => `${t.id}-${t.scheme}`
