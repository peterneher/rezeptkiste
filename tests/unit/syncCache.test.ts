// Der Abgleich läuft jede Minute: unveränderte Daten dürfen dabei nicht jedes Mal neu in Text umgewandelt werden
import { beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { FakeRepo } from '../../src/lib/sync/fake.ts'
import { emptyMeta, syncCollection, type CollectionData, type SyncMeta } from '../../src/lib/sync/engine.ts'

const calls = vi.hoisted(() => ({ toMarkdown: 0, fromMarkdown: 0, planToFiles: 0, shoppingToText: 0 }))

vi.mock('../../src/lib/format.ts', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/lib/format.ts')>()
  return {
    ...m,
    recipeToMarkdown: (...a: Parameters<typeof m.recipeToMarkdown>) => (calls.toMarkdown++, m.recipeToMarkdown(...a)),
    markdownToRecipe: (...a: Parameters<typeof m.markdownToRecipe>) => (calls.fromMarkdown++, m.markdownToRecipe(...a)),
  }
})
vi.mock('../../src/lib/sync/files.ts', async (importOriginal) => {
  const m = await importOriginal<typeof import('../../src/lib/sync/files.ts')>()
  return {
    ...m,
    planToFiles: (...a: Parameters<typeof m.planToFiles>) => (calls.planToFiles++, m.planToFiles(...a)),
    shoppingToText: (...a: Parameters<typeof m.shoppingToText>) => (calls.shoppingToText++, m.shoppingToText(...a)),
  }
})

const COLL = { id: 'familie', name: 'Familie', icon: '🏠', categories: [] }
const images = { read: async () => undefined, store: async () => 'k', remove: async () => {} }

let repo: FakeRepo
let data: CollectionData
let meta: SyncMeta

async function sync() {
  const res = await syncCollection({ backend: repo, collection: COLL, data, meta, images })
  data = res.data
  meta = res.meta
  return res
}
const reset = () => {
  for (const k of Object.keys(calls) as (keyof typeof calls)[]) calls[k] = 0
}

describe('Abgleich merkt sich erzeugte Texte', () => {
  beforeEach(async () => {
    repo = new FakeRepo()
    meta = emptyMeta()
    data = {
      recipes: fixture.recipes.map(convertLegacy),
      plan: { '2026-11-30': [{ id: 'p-1', meal: 'Abendessen', text: 'Reste' }] },
      shopping: [{ id: 's-1', name: 'Milch', done: false }],
    }
    await sync()
  })

  it('ohne Änderungen: kein Rezept wird neu geschrieben, Plan und Liste nur einmal', async () => {
    reset()
    expect((await sync()).committed).toBe(false)
    expect(calls.toMarkdown).toBe(0)
    // Plan und Liste sind nach dem Abgleich neue Objekte: einmal umwandeln, danach gemerkt
    expect(calls.planToFiles).toBe(1)
    expect(calls.shoppingToText).toBe(1)
    reset()
    await sync()
    expect(calls).toEqual({ toMarkdown: 0, fromMarkdown: 0, planToFiles: 0, shoppingToText: 0 })
  })

  it('ein Rezept geändert: nur dieses wird umgewandelt, unveränderte aus dem Repo nicht gelesen', async () => {
    await sync()
    data = { ...data, recipes: data.recipes.map((r, i) => (i === 0 ? { ...r, time_min: 99 } : r)) }
    reset()
    const res = await sync()
    expect(res.committed).toBe(true)
    expect(calls.toMarkdown).toBe(1)
    expect(calls.fromMarkdown).toBe(0)
    expect(repo.text(`recipes/${data.recipes[0].slug}/recipe.md`)).toContain('time_min: 99')
  })

  it('ein anderes Gerät hat committet: nur dessen Rezept wird gelesen, danach gilt es nicht als geändert', async () => {
    const changed = data.recipes[1]
    const other = await syncCollection({
      backend: repo, collection: COLL, meta, images,
      data: { ...data, recipes: data.recipes.map((r) => (r === changed ? { ...r, time_min: 77 } : r)) },
    })
    expect(other.committed).toBe(true)
    reset()
    expect((await sync()).committed).toBe(false)
    expect(calls.fromMarkdown).toBe(1)
    expect(data.recipes.find((r) => r.id === changed.id)?.time_min).toBe(77)
    reset()
    expect((await sync()).committed).toBe(false)
    expect(calls.toMarkdown).toBe(0)
    expect(calls.fromMarkdown).toBe(0)
  })
})
