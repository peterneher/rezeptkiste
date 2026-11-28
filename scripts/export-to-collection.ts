// Wandelt einen JSON-Export der alten Rezept-App in ein Sammlungs-Repo um (docs/FORMAT.md).
//
//   node --experimental-strip-types scripts/export-to-collection.ts <export.json> <repo-ordner> [Name] [Icon]
//
// Vorhandene Rezepte (gleicher Ordnername) werden nicht überschrieben.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { convertLegacy, isLegacyExport } from '../src/lib/legacyImport.ts'
import { collectionToYaml, recipeToMarkdown, uniqueSlugs } from '../src/lib/format.ts'

const [file, dir, name = 'Familie', icon = '🏠'] = process.argv.slice(2)
if (!file || !dir) {
  console.error('Aufruf: export-to-collection.ts <export.json> <repo-ordner> [Name] [Icon]')
  process.exit(1)
}

const data = JSON.parse(readFileSync(file, 'utf8'))
if (!isLegacyExport(data)) throw new Error('Unbekanntes Exportformat')
const recipes = uniqueSlugs(data.recipes.map(convertLegacy))

const categories = [...new Set(recipes.map((r) => r.category).filter(Boolean) as string[])].sort()
mkdirSync(join(dir, 'recipes'), { recursive: true })
if (!existsSync(join(dir, 'collection.yaml'))) {
  writeFileSync(join(dir, 'collection.yaml'), collectionToYaml({ id: '', name, icon, categories }))
}
writeFileSync(join(dir, 'FORMAT.md'), readFileSync(new URL('../docs/FORMAT.md', import.meta.url), 'utf8'))

let written = 0
let skipped = 0
for (const r of recipes) {
  const folder = join(dir, 'recipes', r.slug)
  if (existsSync(join(folder, 'recipe.md'))) {
    skipped++
    continue
  }
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'recipe.md'), recipeToMarkdown(r))
  written++
}
console.log(`${written} Rezepte geschrieben, ${skipped} übersprungen (schon vorhanden) → ${dir}`)
