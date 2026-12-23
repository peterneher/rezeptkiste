import { beforeEach, describe, expect, it } from 'vitest'
import fixture from '../fixtures/legacy-export.json'
import { convertLegacy } from '../../src/lib/legacyImport.ts'
import { recipeToMarkdown } from '../../src/lib/format.ts'
import { FakeRepo } from '../../src/lib/sync/fake.ts'
import { SyncError } from '../../src/lib/sync/backend.ts'
import { emptyMeta, rebase, syncCollection, type CollectionData, type ImageStore, type SyncMeta } from '../../src/lib/sync/engine.ts'
import type { Collection, Recipe } from '../../src/lib/model.ts'

const COLL: Collection = { id: 'familie', name: 'Familie', icon: '🏠', categories: ['Kochen & Braten'] }

/** Ein Gerät mit eigenem Speicher */
class Device {
  data: CollectionData = { recipes: [], plan: {}, shopping: [] }
  meta: SyncMeta = emptyMeta()
  blobs = new Map<string, Uint8Array>()
  last!: Awaited<ReturnType<typeof syncCollection>>
  private n = 0
  images: ImageStore = {
    read: async (k) => this.blobs.get(k),
    store: async (b) => {
      const k = `img-${++this.n}`
      this.blobs.set(k, b)
      return k
    },
    remove: async (k) => void this.blobs.delete(k),
    // Stellvertreter fürs Verkleinern: PNG (0x89…), WebP (0x52…) und alles über 8 Bytes wird "umgewandelt"
    normalize: async (b) => (b[0] === 0x89 || b[0] === 0x52 || b.length > 8 ? new Uint8Array([0xff, 0xd8, 0xff, b.length]) : undefined),
  }
  constructor(readonly repo: FakeRepo, readonly readOnly = false) {}

  async sync() {
    this.last = await syncCollection({ backend: this.repo, collection: COLL, data: this.data, meta: this.meta, readOnly: this.readOnly, images: this.images })
    this.data = this.last.data
    this.meta = this.last.meta
    return this.last
  }
  recipe(name: string) {
    return this.data.recipes.find((r) => r.name === name)
  }
  edit(name: string, fn: (r: Recipe) => Recipe) {
    this.data = { ...this.data, recipes: this.data.recipes.map((r) => (r.name === name ? fn(r) : r)) }
  }
}

const fresh = () => fixture.recipes.map(convertLegacy)
let repo: FakeRepo
let a: Device
let b: Device

beforeEach(() => {
  repo = new FakeRepo()
  a = new Device(repo)
  b = new Device(repo)
})

describe('Erster Abgleich', () => {
  it('lädt lokale Rezepte in ein leeres Repo hoch', async () => {
    a.data.recipes = fresh()
    const r = await a.sync()
    expect(r.committed).toBe(true)
    expect(repo.paths()).toEqual([
      'collection.yaml',
      'recipes/linsencurry/recipe.md',
      'recipes/schnelles-pesto/recipe.md',
      'recipes/sonntagsbraten/recipe.md',
      'recipes/testbroetchen/recipe.md',
    ])
    expect(repo.text('recipes/linsencurry/recipe.md')).toBe(recipeToMarkdown(a.recipe('Linsencurry')!))
  })

  it('zweites Gerät bekommt alle Rezepte', async () => {
    a.data.recipes = fresh()
    await a.sync()
    const r = await b.sync()
    expect(r.committed).toBe(false)
    expect(b.data.recipes.map((x) => x.name).sort()).toEqual(['Linsencurry', 'Schnelles Pesto', 'Sonntagsbraten', 'Testbrötchen'])
    expect(b.recipe('Testbrötchen')).toEqual({ ...a.recipe('Testbrötchen'), images: [], lastCooked: undefined })
  })

  it('verbindet eine Sammlung mit Inhalt mit einem Repo mit Inhalt', async () => {
    const all = fresh()
    a.data.recipes = all.slice(0, 2)
    await a.sync()
    b.data.recipes = all.slice(2)
    await b.sync()
    expect(b.data.recipes).toHaveLength(4)
    await a.sync()
    expect(a.data.recipes).toHaveLength(4)
  })
})

describe('Laufender Abgleich', () => {
  beforeEach(async () => {
    a.data.recipes = fresh()
    await a.sync()
    await b.sync()
  })

  it('ohne Änderungen: genau eine Anfrage, kein Commit', async () => {
    repo.calls = []
    const r = await a.sync()
    expect(repo.calls).toEqual(['head'])
    expect(r.committed).toBe(false)
  })

  it('Änderung auf Gerät A kommt auf Gerät B an', async () => {
    a.edit('Linsencurry', (r) => ({ ...r, time_min: 35 }))
    await a.sync()
    repo.calls = []
    await b.sync()
    expect(b.recipe('Linsencurry')!.time_min).toBe(35)
    // nur die geänderte Datei wird heruntergeladen
    expect(repo.calls.filter((c) => c === 'blob')).toHaveLength(1)
  })

  it('verschiedene Felder gleichzeitig geändert: beides bleibt erhalten', async () => {
    a.edit('Linsencurry', (r) => ({ ...r, time_min: 35 }))
    b.edit('Linsencurry', (r) => ({ ...r, tags: [...r.tags, 'Familienliebling'] }))
    await a.sync()
    const r = await b.sync()
    expect(r.conflicts).toEqual([])
    expect(b.recipe('Linsencurry')).toMatchObject({ time_min: 35, tags: ['Indisch', 'Curry', 'Schnell', 'Familienliebling'] })
    await a.sync()
    expect(a.recipe('Linsencurry')).toMatchObject({ time_min: 35, tags: ['Indisch', 'Curry', 'Schnell', 'Familienliebling'] })
  })

  it('dasselbe Feld gleichzeitig geändert: Gerät gewinnt, Konflikt wird gemeldet', async () => {
    a.edit('Linsencurry', (r) => ({ ...r, time_min: 35 }))
    b.edit('Linsencurry', (r) => ({ ...r, time_min: 40 }))
    await a.sync()
    const r = await b.sync()
    expect(r.conflicts[0]).toMatch(/Linsencurry.*time_min/)
    expect(b.recipe('Linsencurry')!.time_min).toBe(40)
    await a.sync()
    expect(a.recipe('Linsencurry')!.time_min).toBe(40)
  })

  it('Löschen auf Gerät A löscht auf Gerät B', async () => {
    a.data = { ...a.data, recipes: a.data.recipes.filter((r) => r.name !== 'Schnelles Pesto') }
    await a.sync()
    expect(repo.paths()).not.toContain('recipes/schnelles-pesto/recipe.md')
    await b.sync()
    expect(b.recipe('Schnelles Pesto')).toBeUndefined()
  })

  it('gelöscht auf A, gleichzeitig geändert auf B: das Rezept bleibt', async () => {
    a.data = { ...a.data, recipes: a.data.recipes.filter((r) => r.name !== 'Schnelles Pesto') }
    b.edit('Schnelles Pesto', (r) => ({ ...r, time_min: 20 }))
    await a.sync()
    await b.sync()
    expect(repo.text('recipes/schnelles-pesto/recipe.md')).toContain('time_min: 20')
    await a.sync()
    expect(a.recipe('Schnelles Pesto')!.time_min).toBe(20)
  })

  it('wiederholt den Abgleich, wenn währenddessen jemand anderes schreibt', async () => {
    a.edit('Linsencurry', (r) => ({ ...r, time_min: 35 }))
    repo.beforeNextCommit = () => repo.write({ 'recipes/neu/recipe.md': recipeToMarkdown({ ...fresh()[0], id: 'r-zwischen', name: 'Zwischendurch', slug: 'neu' }) })
    await a.sync()
    expect(a.recipe('Zwischendurch')).toBeDefined()
    expect(repo.text('recipes/linsencurry/recipe.md')).toContain('time_min: 35')
  })
})

describe('Änderungen direkt im Repo (z.B. durch eine KI)', () => {
  beforeEach(async () => {
    a.data.recipes = fresh()
    await a.sync()
  })

  it('neue Datei wird übernommen', async () => {
    await repo.write({
      'recipes/pfannkuchen/recipe.md': `---\nid: r-ki000001\nname: Pfannkuchen\nservings: { amount: 2, unit: Portionen }\ncreated: 2026-11-28\ningredients:\n  - { amount: 250, unit: g, name: Mehl }\n---\n\n1. Verrühren.\n2. Ausbacken.\n`,
    })
    const r = await a.sync()
    expect(r.pulled).toBe(1)
    expect(a.recipe('Pfannkuchen')!.steps[0].steps).toEqual(['Verrühren.', 'Ausbacken.'])
    expect(r.committed).toBe(false)
  })

  it('umbenannter Ordner führt nicht zu Duplikaten', async () => {
    const text = repo.text('recipes/linsencurry/recipe.md')!
    await repo.write({ 'recipes/linsencurry/recipe.md': null, 'recipes/rotes-linsencurry/recipe.md': text })
    await a.sync()
    expect(a.data.recipes.filter((r) => r.name === 'Linsencurry')).toHaveLength(1)
    expect(a.recipe('Linsencurry')!.slug).toBe('rotes-linsencurry')
    // ein weiterer Abgleich schreibt nichts
    expect((await a.sync()).committed).toBe(false)
  })

  it('kaputte Datei wird gemeldet, aber nichts gelöscht oder überschrieben', async () => {
    await repo.write({ 'recipes/schnelles-pesto/recipe.md': 'kein Rezept mehr' })
    const r = await a.sync()
    expect(r.errors[0]).toMatch(/schnelles-pesto.*Kopfdaten/)
    expect(a.recipe('Schnelles Pesto')).toBeDefined()
    expect(repo.text('recipes/schnelles-pesto/recipe.md')).toBe('kein Rezept mehr')
  })
})

describe('Wochenplan & Einkaufsliste', () => {
  beforeEach(async () => {
    a.data.recipes = fresh()
    await a.sync()
    await b.sync()
  })

  it('Einträge werden pro Woche gespeichert und übertragen', async () => {
    const id = a.recipe('Linsencurry')!.id
    a.data = { ...a.data, plan: { '2026-11-30': [{ id: 'p-1', meal: 'Abendessen', recipe: id, servings: 4 }] } }
    await a.sync()
    expect(repo.paths()).toContain('plans/2026-W49.yaml')
    await b.sync()
    expect(b.data.plan['2026-11-30']).toEqual([{ id: 'p-1', meal: 'Abendessen', recipe: id, servings: 4 }])
  })

  it('zwei Personen planen gleichzeitig verschiedene Tage', async () => {
    a.data = { ...a.data, plan: { '2026-11-30': [{ id: 'p-a', meal: 'Abendessen', text: 'Reste' }] } }
    b.data = { ...b.data, plan: { '2026-12-01': [{ id: 'p-b', meal: 'Abendessen', text: 'Pizza' }] } }
    await a.sync()
    await b.sync()
    await a.sync()
    expect(Object.keys(a.data.plan).sort()).toEqual(['2026-11-30', '2026-12-01'])
    expect(b.data.plan).toEqual(a.data.plan)
  })

  it('Einkaufsliste: gleichzeitig verschiedene Dinge abhaken und ergänzen', async () => {
    a.data = { ...a.data, shopping: [{ id: 's-1', name: 'Milch', done: false }, { id: 's-2', name: 'Brot', done: false }] }
    await a.sync()
    await b.sync()
    a.data = { ...a.data, shopping: a.data.shopping.map((i) => (i.id === 's-1' ? { ...i, done: true } : i)) }
    b.data = { ...b.data, shopping: [...b.data.shopping.map((i) => (i.id === 's-2' ? { ...i, done: true } : i)), { id: 's-3', name: 'Eier', done: false }] }
    await a.sync()
    await b.sync()
    await a.sync()
    const state = (d: Device) => d.data.shopping.map((i) => `${i.name}:${i.done}`)
    expect(state(a)).toEqual(['Milch:true', 'Brot:true', 'Eier:false'])
    expect(state(b)).toEqual(state(a))
  })
})

describe('Fotos', () => {
  beforeEach(async () => {
    a.data.recipes = fresh()
    await a.sync()
    await b.sync()
  })

  it('Foto von Gerät A erscheint auf Gerät B', async () => {
    const key = await a.images.store(new Uint8Array([1, 2, 3]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [key] }))
    await a.sync()
    expect(repo.paths()).toContain('recipes/linsencurry/image.jpg')
    await b.sync()
    const bk = b.recipe('Linsencurry')!.images[0]
    expect(b.blobs.get(bk)).toEqual(new Uint8Array([1, 2, 3]))
    // stabil: weitere Abgleiche ändern nichts
    expect((await a.sync()).committed).toBe(false)
    expect((await b.sync()).committed).toBe(false)
  })

  it('Foto entfernen wird übertragen', async () => {
    const key = await a.images.store(new Uint8Array([9]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [key] }))
    await a.sync()
    await b.sync()
    b.edit('Linsencurry', (r) => ({ ...r, images: [] }))
    await b.sync()
    expect(repo.paths()).not.toContain('recipes/linsencurry/image.jpg')
    await a.sync()
    expect(a.recipe('Linsencurry')!.images).toEqual([])
    expect(a.blobs.has(key)).toBe(false)
  })

  it('Fotos ziehen bei Umbenennung im Repo mit, ohne Duplikate', async () => {
    const key = await a.images.store(new Uint8Array([5, 5]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [key] }))
    await a.sync()
    const md = repo.text('recipes/linsencurry/recipe.md')!
    await repo.write({
      'recipes/linsencurry/recipe.md': null, 'recipes/linsencurry/image.jpg': null,
      'recipes/dal/recipe.md': md, 'recipes/dal/image.jpg': new Uint8Array([5, 5]),
    })
    await a.sync()
    expect(a.recipe('Linsencurry')!.images).toEqual([key])
    expect(repo.paths().filter((p) => p.includes('image'))).toEqual(['recipes/dal/image.jpg'])
  })

  it('neues Hauptbild wird image.jpg, das bisherige rückt nach – auch auf anderen Geräten', async () => {
    const old = await a.images.store(new Uint8Array([1, 1]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [old] }))
    await a.sync()
    await b.sync()

    const neu = await a.images.store(new Uint8Array([2, 2]))
    const credit = { author: 'Anna', license: 'CC BY 4.0' }
    a.edit('Linsencurry', (r) => ({ ...r, images: [neu, ...r.images], image_credit: credit }))
    await a.sync()
    expect(repo.binary('recipes/linsencurry/image.jpg')).toEqual(new Uint8Array([2, 2]))
    expect(repo.binary('recipes/linsencurry/image-2.jpg')).toEqual(new Uint8Array([1, 1]))
    expect(a.recipe('Linsencurry')!.images).toEqual([neu, old])

    await b.sync()
    const bImgs = b.recipe('Linsencurry')!.images.map((k) => [...b.blobs.get(k)!])
    expect(bImgs).toEqual([[2, 2], [1, 1]])
    expect(b.recipe('Linsencurry')!.image_credit).toEqual(credit)
    expect((await a.sync()).committed).toBe(false)
    expect((await b.sync()).committed).toBe(false)
  })

  it('Hauptbild ersetzen: neues Bild landet als image.jpg', async () => {
    const old = await a.images.store(new Uint8Array([1, 1]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [old] }))
    await a.sync()
    await b.sync()

    const neu = await a.images.store(new Uint8Array([3, 3]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [neu] }))
    await a.sync()
    expect(repo.paths().filter((p) => p.includes('image'))).toEqual(['recipes/linsencurry/image.jpg'])
    expect(repo.binary('recipes/linsencurry/image.jpg')).toEqual(new Uint8Array([3, 3]))

    await b.sync()
    expect(b.recipe('Linsencurry')!.images.map((k) => [...b.blobs.get(k)!])).toEqual([[3, 3]])
    expect((await a.sync()).committed).toBe(false)
    expect((await b.sync()).committed).toBe(false)
  })

  it('PNG im Repo wird als verkleinertes JPEG übernommen und ersetzt', async () => {
    await repo.write({ 'recipes/linsencurry/image.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })
    await a.sync()
    expect(repo.paths().filter((p) => p.includes('image'))).toEqual(['recipes/linsencurry/image.jpg'])
    const ak = a.recipe('Linsencurry')!.images[0]
    expect(a.blobs.get(ak)).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 4]))
    await b.sync()
    expect(b.blobs.get(b.recipe('Linsencurry')!.images[0])).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 4]))
    expect((await a.sync()).committed).toBe(false)
    expect((await b.sync()).committed).toBe(false)
  })

  it('ein umgewandeltes „image-0“ landet nie auf dem Platz des Hauptbilds', async () => {
    await repo.write({
      'recipes/linsencurry/image-0.jpg': new Uint8Array([0xff, 0xd8, 0xff, 1]),
      'recipes/linsencurry/image-0.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    })
    await a.sync()
    expect(repo.paths().filter((p) => p.includes('image')).sort()).toEqual([
      'recipes/linsencurry/image-0.jpg', 'recipes/linsencurry/image-1.jpg',
    ])
  })

  it('zu großes JPEG wird an gleicher Stelle verkleinert, vorhandenes Hauptbild bleibt', async () => {
    const key = await a.images.store(new Uint8Array([0xff, 0xd8, 0xff, 1]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [key] }))
    await a.sync()
    await repo.write({
      'recipes/linsencurry/image-2.jpg': new Uint8Array(20).fill(0xff),
      'recipes/linsencurry/image.webp': new Uint8Array([0x52, 0x49]),
    })
    await b.sync()
    expect(repo.paths().filter((p) => p.includes('image')).sort()).toEqual([
      'recipes/linsencurry/image-2.jpg', 'recipes/linsencurry/image-3.jpg', 'recipes/linsencurry/image.jpg',
    ])
    expect(repo.binary('recipes/linsencurry/image-2.jpg')).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 20]))
    await a.sync()
    expect(a.recipe('Linsencurry')!.images).toHaveLength(3)
    expect((await a.sync()).committed).toBe(false)
  })
})

describe('Nur ansehen', () => {
  it('lädt nie etwas hoch und übernimmt immer den Stand im Repo', async () => {
    a.data.recipes = fresh()
    await a.sync()
    const viewer = new Device(repo, true)
    await viewer.sync()
    viewer.edit('Linsencurry', (r) => ({ ...r, time_min: 99 }))
    viewer.data = { ...viewer.data, shopping: [{ id: 's-x', name: 'Heimlich', done: false }] }
    repo.calls = []
    await viewer.sync()
    expect(repo.calls).not.toContain('commit')
    a.edit('Linsencurry', (r) => ({ ...r, time_min: 31 }))
    await a.sync()
    repo.calls = []
    await viewer.sync()
    expect(viewer.recipe('Linsencurry')!.time_min).toBe(31)
    expect(repo.calls).not.toContain('commit')
  })
})

describe('Fehlschläge und Sonderfälle', () => {
  const failNextCommit = () => {
    repo.beforeNextCommit = async () => {
      throw new SyncError('offline', 'offline')
    }
  }

  beforeEach(async () => {
    a.data.recipes = fresh()
    await a.sync()
    await b.sync()
  })

  it('gescheiterter Commit löscht keine Bilder auf dem Gerät', async () => {
    const key = await a.images.store(new Uint8Array([7, 7]))
    a.edit('Linsencurry', (r) => ({ ...r, images: [key] }))
    await a.sync()
    await b.sync()
    const bKey = b.recipe('Linsencurry')!.images[0]
    // A entfernt das Foto, B ändert gleichzeitig etwas anderes und kann dann nicht hochladen
    a.edit('Linsencurry', (r) => ({ ...r, images: [] }))
    await a.sync()
    b.edit('Schnelles Pesto', (r) => ({ ...r, time_min: 12 }))
    failNextCommit()
    await expect(b.sync()).rejects.toThrow('offline')
    expect(b.blobs.has(bKey)).toBe(true) // B verweist noch darauf
    // beim nächsten Mal klappt es und das Foto verschwindet ordentlich
    await b.sync()
    expect(b.recipe('Linsencurry')!.images).toEqual([])
    expect(b.blobs.has(bKey)).toBe(false)
  })

  it('gescheiterter Commit räumt schon heruntergeladene Bilder wieder weg', async () => {
    await repo.write({ 'recipes/linsencurry/image.jpg': new Uint8Array([1, 2]) })
    b.edit('Schnelles Pesto', (r) => ({ ...r, time_min: 12 }))
    const before = b.blobs.size
    failNextCommit()
    await expect(b.sync()).rejects.toThrow('offline')
    expect(b.blobs.size).toBe(before)
  })

  it('Repo plötzlich leer: lokale Rezepte werden neu hochgeladen statt gelöscht', async () => {
    const count = a.data.recipes.length
    const empty = new FakeRepo()
    const c = new Device(empty)
    c.data = a.data
    c.meta = a.meta // Stand des alten Repos, das neue ist leer
    await c.sync()
    expect(c.data.recipes).toHaveLength(count)
    expect(empty.paths()).toContain('recipes/linsencurry/recipe.md')
  })

  it('verändert die Rezept-Objekte des App-Zustands nicht', async () => {
    const r = { ...fresh()[0], id: 'r-neu00001', name: 'Ganz neu', slug: '' }
    a.data = { ...a.data, recipes: [...a.data.recipes, r] }
    await a.sync()
    expect(r.slug).toBe('')
    expect(a.recipe('Ganz neu')!.slug).toBe('ganz-neu')
  })

  it('Verweise auf Bilder, die es auf dem Gerät nicht mehr gibt, werden entfernt', async () => {
    a.edit('Linsencurry', (r) => ({ ...r, images: ['img-weg'] }))
    await a.sync()
    expect(a.recipe('Linsencurry')!.images).toEqual([])
    repo.calls = []
    await a.sync()
    expect(repo.calls).toEqual(['head']) // gilt nicht mehr als lokal geändert
  })
})

describe('rebase', () => {
  it('behält Änderungen, die während des Abgleichs gemacht wurden', () => {
    const [r1, r2] = fresh()
    const plan = {}
    const snapshot: CollectionData = { recipes: [r1, r2], plan, shopping: [] }
    const synced: CollectionData = { recipes: [{ ...r1, time_min: 1 }, { ...r2, time_min: 2 }], plan: { '2026-11-30': [] }, shopping: [] }
    const editedDuring = { ...r2, name: 'Neu' }
    const current: CollectionData = { recipes: [r1, editedDuring], plan, shopping: [] }
    const out = rebase(snapshot, synced, current)
    expect(out.recipes[0].time_min).toBe(1)
    expect(out.recipes[1]).toBe(editedDuring)
    expect(out.plan).toBe(synced.plan)
  })

  it('während des Abgleichs gesetzter Favorit bleibt, Änderungen aus dem Repo kommen trotzdem an', () => {
    const [r] = fresh()
    const snapshot: CollectionData = { recipes: [r], plan: {}, shopping: [] }
    const synced = { ...snapshot, recipes: [{ ...r, time_min: 1 }] }
    const out = rebase(snapshot, synced, { ...snapshot, recipes: [{ ...r, favorite: true }] })
    expect(out.recipes[0]).toMatchObject({ time_min: 1, favorite: true })
  })
})

describe('Immer im Haus (pantry.yaml)', () => {
  it('nie bearbeitet: keine Datei im Repo, es bleibt bei der Standardliste', async () => {
    a.data.recipes = fresh()
    await a.sync()
    expect(repo.paths()).not.toContain('pantry.yaml')
    expect(a.data.pantry).toBeUndefined()
  })

  it('wird geteilt und gleichzeitige Änderungen werden zusammengeführt', async () => {
    a.data = { ...a.data, pantry: ['Wasser', 'Salz', 'Pfeffer'] }
    const r = await a.sync()
    expect(repo.text('pantry.yaml')).toBe('pantry:\n  - Wasser\n  - Salz\n  - Pfeffer\n')
    expect(repo.commits.get(repo.head!)!.message).toContain('Vorrat')
    expect(r.committed).toBe(true)
    await b.sync()
    expect(b.data.pantry).toEqual(['Wasser', 'Salz', 'Pfeffer'])

    a.data = { ...a.data, pantry: ['Wasser', 'Salz', 'Pfeffer', 'Olivenöl'] }
    b.data = { ...b.data, pantry: ['Wasser', 'Pfeffer'] }
    await a.sync()
    await b.sync()
    await a.sync()
    expect(b.data.pantry).toEqual(['Wasser', 'Pfeffer', 'Olivenöl'])
    expect(a.data.pantry).toEqual(b.data.pantry)
  })

  it('eine bewusst geleerte Liste bleibt leer', async () => {
    a.data = { ...a.data, pantry: [] }
    await a.sync()
    expect(repo.text('pantry.yaml')).toBe('pantry: []\n')
    await b.sync()
    expect(b.data.pantry).toEqual([])
  })

  it('Nur ansehen: übernimmt die Liste, lädt eigene Änderungen nie hoch', async () => {
    a.data = { ...a.data, pantry: ['Salz'] }
    await a.sync()
    const viewer = new Device(repo, true)
    await viewer.sync()
    expect(viewer.data.pantry).toEqual(['Salz'])
    viewer.data = { ...viewer.data, pantry: ['Heimlich'] }
    repo.calls = []
    await viewer.sync()
    expect(repo.calls).not.toContain('commit')
    expect(repo.text('pantry.yaml')).toBe('pantry:\n  - Salz\n')
  })

  it('im Repo gelöscht: zurück zur Standardliste', async () => {
    a.data = { ...a.data, pantry: ['Salz', 'Pfeffer'] }
    await a.sync()
    await repo.write({ 'pantry.yaml': null })
    await a.sync()
    expect(a.data.pantry).toBeUndefined()
    expect(repo.paths()).not.toContain('pantry.yaml')
  })

  it('im Repo gelöscht, lokal gleichzeitig bearbeitet: die Bearbeitung gewinnt', async () => {
    a.data = { ...a.data, pantry: ['Salz', 'Pfeffer'] }
    await a.sync()
    await repo.write({ 'pantry.yaml': null })
    a.data = { ...a.data, pantry: ['Salz', 'Pfeffer', 'Zucker'] }
    await a.sync()
    expect(a.data.pantry).toEqual(['Salz', 'Pfeffer', 'Zucker'])
    expect(repo.text('pantry.yaml')).toBe('pantry:\n  - Salz\n  - Pfeffer\n  - Zucker\n')
  })

  it('kaputte Datei im Repo: bisherige Liste bleibt, Datei wird nicht überschrieben', async () => {
    a.data = { ...a.data, pantry: ['Salz', 'Pfeffer'] }
    await a.sync()
    const broken = 'pantry: [Salz\n'
    await repo.write({ 'pantry.yaml': broken })
    a.data = { ...a.data, pantry: ['Salz', 'Pfeffer', 'Zucker'] }
    const r = await a.sync()
    expect(r.errors.some((e) => e.startsWith('pantry.yaml'))).toBe(true)
    expect(repo.text('pantry.yaml')).toBe(broken)
    expect(a.data.pantry).toEqual(['Salz', 'Pfeffer', 'Zucker'])
    // repariert: die lokale Änderung wird nachgeholt
    await repo.write({ 'pantry.yaml': 'pantry:\n  - Salz\n  - Pfeffer\n' })
    await a.sync()
    expect(repo.text('pantry.yaml')).toBe('pantry:\n  - Salz\n  - Pfeffer\n  - Zucker\n')
  })

  it('kaputte Einkaufsliste im Repo: lokale Liste bleibt erhalten', async () => {
    a.data = { ...a.data, shopping: [{ id: 's-1', name: 'Milch', done: false }] }
    await a.sync()
    await repo.write({ 'shopping-list.yaml': 'items: [ { name: Milch\n' })
    await a.sync()
    expect(a.data.shopping.map((i) => i.name)).toEqual(['Milch'])
    expect(repo.text('shopping-list.yaml')).toBe('items: [ { name: Milch\n')
  })

  it('rebase: während des Abgleichs geänderte Liste bleibt erhalten', () => {
    const snapshot: CollectionData = { recipes: [], plan: {}, shopping: [], pantry: ['Salz'] }
    const synced: CollectionData = { ...snapshot, pantry: ['Salz', 'Essig'] }
    expect(rebase(snapshot, synced, { ...snapshot }).pantry).toEqual(['Salz', 'Essig'])
    expect(rebase(snapshot, synced, { ...snapshot, pantry: ['Öl'] }).pantry).toEqual(['Öl'])
  })
})
