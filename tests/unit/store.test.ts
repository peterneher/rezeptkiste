// App-Zustand ohne Browser: IndexedDB als Map, Abgleich und GitHub gemockt
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Recipe } from '../../src/lib/model.ts'
import type { SyncInput, SyncResult } from '../../src/lib/sync/engine.ts'

const { db, writes, sync } = vi.hoisted(() => ({
  db: new Map<string, unknown>(),
  /** Schlüssel jedes set()-Aufrufs */
  writes: [] as string[],
  sync: { run: undefined as undefined | ((input: SyncInput) => SyncResult) },
}))

vi.mock('idb-keyval', () => ({
  get: vi.fn(async (k: string) => db.get(k)),
  set: vi.fn(async (k: string, v: unknown) => {
    writes.push(k)
    db.set(k, v)
  }),
  del: vi.fn(async (k: string) => void db.delete(k)),
  delMany: vi.fn(async (ks: string[]) => ks.forEach((k) => db.delete(k))),
  clear: vi.fn(async () => db.clear()),
}))

vi.mock('../../src/lib/sync/github.ts', () => ({
  GitHubBackend: class {
    async info() {
      return { fullName: 'familie/rezepte', branch: 'main' }
    }
  },
}))

vi.mock('../../src/lib/sync/engine.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/sync/engine.ts')>()),
  syncCollection: vi.fn(async (input: SyncInput) => sync.run!(input)),
}))

// was store.ts und theme.ts beim Laden vom Browser brauchen
vi.stubGlobal('addEventListener', vi.fn())
vi.stubGlobal('requestAnimationFrame', vi.fn())
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn() }))
vi.stubGlobal('document', {
  addEventListener: vi.fn(),
  visibilityState: 'visible',
  documentElement: { dataset: {} },
  querySelector: () => null,
  querySelectorAll: () => [],
})

const idb = await import('idb-keyval')
const S = await import('../../src/lib/store.ts')

const recipe = (id: string, images: string[] = []): Recipe => ({
  id, slug: id, name: id, servings: { amount: 2, unit: 'Portionen' }, tags: [], diet: [], allergens: [],
  created: '2026-12-01', updated: '2026-12-01', ingredients: [], steps: [], images,
})

/** Abgleich ohne Änderungen: gleiche Daten zurück, Sammlungs-Infos als neue (gleiche) Werte */
const noChange = (input: SyncInput): SyncResult => ({
  data: input.data,
  meta: { ...input.meta, lastSync: '2026-12-10T12:00:00.000Z' },
  collection: { name: input.collection.name, icon: input.collection.icon, categories: [...input.collection.categories] },
  pulled: 0, pushed: 0, conflicts: [], errors: [], committed: false,
})

let urlCount = 0
const createUrl = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-${++urlCount}`)
const revokeUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})

beforeEach(() => {
  writes.length = 0
  createUrl.mockClear()
  revokeUrl.mockClear()
  vi.mocked(idb.get).mockClear()
  vi.mocked(idb.delMany).mockClear()
  sync.run = noChange
})

describe('Rezepte und Filter', () => {
  it('recipeById findet Rezepte der geöffneten Sammlung', () => {
    const r = recipe('r-eins')
    S.addRecipes([r])
    expect(S.recipeById(S.getState(), 'r-eins')).toBe(r)
    expect(S.recipeById(S.getState(), 'r-fehlt')).toBeUndefined()
  })

  it('toggleFavorite schaltet um', () => {
    S.addRecipes([recipe('r-fav')])
    S.toggleFavorite('r-fav')
    expect(S.recipeById(S.getState(), 'r-fav')?.favorite).toBe(true)
    S.toggleFavorite('r-fav')
    expect(S.recipeById(S.getState(), 'r-fav')?.favorite).toBeUndefined()
  })

  it('toggleFilter und removeFilter', () => {
    S.toggleFilter('tags', 'Schnell')
    S.toggleFilter('diet', 'vegan')
    S.toggleFilter('maxTime', 30)
    S.toggleFilter('category', 'Backen')
    expect(S.getState().filters).toEqual({ tags: ['Schnell'], diet: ['vegan'], without: [], maxTime: 30, category: 'Backen' })
    S.toggleFilter('tags', 'Schnell')
    S.toggleFilter('maxTime', 30)
    S.removeFilter('category')
    expect(S.getState().filters).toEqual({ tags: [], diet: ['vegan'], without: [], maxTime: undefined, category: undefined })
    S.clearFilters()
    expect(S.filterCount(S.getState().filters)).toBe(0)
  })
})

describe('Wochenplan', () => {
  it('anlegen, ändern, entfernen – ein leerer Tag verschwindet', () => {
    S.addPlanEntry('2026-12-07', { meal: 'Abendessen', recipe: 'r-eins', servings: 2 })
    const [entry] = S.activeData(S.getState()).plan['2026-12-07']
    expect(entry).toEqual({ id: expect.stringMatching(/^p-/), meal: 'Abendessen', recipe: 'r-eins', servings: 2 })
    S.updatePlanEntry('2026-12-07', entry.id, { servings: 4 })
    expect(S.activeData(S.getState()).plan['2026-12-07'][0].servings).toBe(4)
    S.removePlanEntry('2026-12-07', entry.id)
    expect('2026-12-07' in S.activeData(S.getState()).plan).toBe(false)
  })
})

describe('Bilder', () => {
  it('gleichzeitige Aufrufe lesen ein Bild nur einmal; danach sofort per peekImageUrl', async () => {
    db.set('img:k1', new Blob(['jpg']))
    expect(S.peekImageUrl('k1')).toBeUndefined()
    const [a, b] = await Promise.all([S.imageUrl('k1'), S.imageUrl('k1')])
    expect(a).toBe(b)
    expect(await S.imageUrl('k1')).toBe(a)
    expect(createUrl).toHaveBeenCalledTimes(1)
    expect(vi.mocked(idb.get).mock.calls.filter(([k]) => k === 'img:k1')).toHaveLength(1)
    expect(S.peekImageUrl('k1')).toBe(a)
  })

  it('ein (noch) fehlendes Bild wird beim nächsten Mal neu gesucht', async () => {
    expect(await S.imageUrl('k2')).toBeUndefined()
    db.set('img:k2', new Blob(['jpg']))
    expect(await S.imageUrl('k2')).toMatch(/^blob:/)
  })

  it('nach einem Lesefehler wird beim nächsten Mal neu gelesen', async () => {
    db.set('img:k7', new Blob(['jpg']))
    vi.mocked(idb.get).mockRejectedValueOnce(new Error('kaputt'))
    await expect(S.imageUrl('k7')).rejects.toThrow('kaputt')
    expect(await S.imageUrl('k7')).toMatch(/^blob:/)
  })

  it('Löschen gibt die Adresse frei', async () => {
    db.set('img:k3', new Blob(['jpg']))
    const url = await S.imageUrl('k3')
    await S.deleteImage('k3')
    expect(revokeUrl).toHaveBeenCalledWith(url)
    expect(db.has('img:k3')).toBe(false)
    expect(S.peekImageUrl('k3')).toBeUndefined()
    expect(await S.imageUrl('k3')).toBeUndefined()
  })

  it('wird ein Bild gelöscht, während es noch geladen wird, entsteht keine Adresse mehr', async () => {
    db.set('img:k8', new Blob(['jpg']))
    let finish = () => {}
    vi.mocked(idb.get).mockImplementationOnce((k) => new Promise((done) => { finish = () => done(db.get(k as string)) }))
    const loading = S.imageUrl('k8')
    await S.deleteImage('k8')
    db.set('img:k8', new Blob(['jpg'])) // die laufende Abfrage findet das Bild noch
    finish()
    expect(await loading).toBeUndefined()
    expect(createUrl).not.toHaveBeenCalled()
    expect(S.peekImageUrl('k8')).toBeUndefined()
  })

  it('readImageBytes liefert die Bytes', async () => {
    db.set('img:k4', new Blob([new Uint8Array([1, 2, 3])]))
    expect(await S.readImageBytes('k4')).toEqual(new Uint8Array([1, 2, 3]))
    expect(await S.readImageBytes('k-fehlt')).toBeUndefined()
  })
})

describe('Rezept in andere Sammlung kopieren', () => {
  // Bilder neu kodieren ohne Browser: jedes lesbare Bild wird zu „neu“; `gate` hält das Kodieren bei Bedarf an
  let gate: Promise<void> = Promise.resolve()
  const doc = document as unknown as { createElement?: () => unknown }
  beforeAll(() => {
    vi.stubGlobal('createImageBitmap', async () => {
      await gate
      return { width: 10, height: 10, close: () => {} }
    })
    doc.createElement = () => ({
      getContext: () => ({ drawImage: () => {} }),
      toBlob: (done: (b: Blob) => void) => done(new Blob(['neu'], { type: 'image/jpeg' })),
    })
  })
  // nicht in die folgenden Tests durchschlagen lassen
  afterAll(() => {
    delete (globalThis as { createImageBitmap?: unknown }).createImageBitmap
    delete doc.createElement
  })
  const imageKeys = () => [...db.keys()].filter((k) => k.startsWith('img:'))

  const credit = { author: 'Anna', license: 'CC BY 4.0', url: 'https://example.org/bild' }

  it('mit eigenen Kopien der Bilder und Bildnachweis; das Original bleibt unverändert', async () => {
    const target = S.addCollection('Ziel', '🎄')
    db.set('img:c1', new Blob(['a']))
    db.set('img:c2', new Blob(['b']))
    const original = { ...recipe('r-kopie', ['c1', 'c2']), image_credit: credit, lastCooked: '2026-12-01T10:00:00.000Z', favorite: true }
    S.addRecipes([original])
    const res = await S.copyRecipeTo('r-kopie', target)
    expect(res).toEqual({ id: expect.stringMatching(/^r-/), imagesFailed: false })
    const copy = S.getState().data[target].recipes.find((r) => r.id === res!.id)!
    expect(copy.name).toBe('r-kopie')
    expect(copy.images).toHaveLength(2)
    expect(copy.images.some((k) => ['c1', 'c2'].includes(k))).toBe(false)
    for (const k of copy.images) expect(db.get(`img:${k}`)).toBeInstanceOf(Blob)
    expect(copy.image_credit).toEqual(credit)
    expect(copy.image_credit).not.toBe(original.image_credit)
    expect(copy.lastCooked).toBeUndefined()
    expect(copy.favorite).toBeUndefined()
    expect(S.recipeById(S.getState(), 'r-kopie')).toBe(original)
  })

  it('fehlt das Hauptbild (noch nicht abgeglichen), entfallen es und der Bildnachweis – der Rest kommt mit', async () => {
    const target = S.addCollection('Ziel 2', '🎄')
    db.set('img:c4', new Blob(['b']))
    S.addRecipes([{ ...recipe('r-ohne-bild', ['c3-fehlt', 'c4']), image_credit: credit }])
    const res = await S.copyRecipeTo('r-ohne-bild', target)
    expect(res?.imagesFailed).toBe(true)
    const copy = S.getState().data[target].recipes.find((r) => r.id === res!.id)!
    expect(copy.images).toHaveLength(1)
    expect(copy.images[0]).not.toBe('c4')
    expect(copy.image_credit).toBeUndefined()
  })

  it('unbekannte Sammlung oder unbekanntes Rezept: nichts passiert', async () => {
    S.addRecipes([recipe('r-gesperrt')])
    expect(await S.copyRecipeTo('r-gesperrt', 'c-gibt-es-nicht')).toBeUndefined()
    expect(await S.copyRecipeTo('r-fehlt', S.getState().defaultCollection)).toBeUndefined()
  })

  it('Favoriten gehen auch in einer Nur-Ansehen-Sammlung', async () => {
    const active = S.getState().active
    sync.run = (input) => ({ ...noChange(input), data: { ...input.data, recipes: [recipe('r-nur-lesen')] } })
    const target = await S.connectCollection({ repo: 'familie/rezepte', token: 'tok', mode: 'read', name: 'Nur ansehen' })
    S.setActiveCollection(target)
    S.toggleFavorite('r-nur-lesen')
    expect(S.recipeById(S.getState(), 'r-nur-lesen')?.favorite).toBe(true)
    S.setActiveCollection(active)
    await S.removeCollection(target) // die Abgleich-Tests verbinden dasselbe Repo neu
  })

  it('nicht in eine Nur-Ansehen-Sammlung – es entstehen auch keine Bildkopien', async () => {
    const target = await S.connectCollection({ repo: 'familie/rezepte', token: 'tok', mode: 'read', name: 'Nur ansehen' })
    db.set('img:c5', new Blob(['a']))
    S.addRecipes([recipe('r-nur-ansehen', ['c5'])])
    const before = imageKeys()
    expect(await S.copyRecipeTo('r-nur-ansehen', target)).toBeUndefined()
    expect(S.getState().data[target].recipes).toEqual([])
    expect(imageKeys()).toEqual(before)
    await S.removeCollection(target) // die Abgleich-Tests verbinden dasselbe Repo neu
  })

  it('Sammlung wird während des Kopierens entfernt: keine Kopie, die Bildkopien werden weggeräumt', async () => {
    const target = S.addCollection('Gleich weg', '🗑️')
    db.set('img:c6', new Blob(['a']))
    S.addRecipes([recipe('r-weg', ['c6'])])
    const before = imageKeys()
    let open = () => {}
    gate = new Promise((done) => { open = done })
    const copying = S.copyRecipeTo('r-weg', target)
    await S.removeCollection(target)
    open()
    gate = Promise.resolve()
    expect(await copying).toBeUndefined()
    await vi.waitFor(() => expect(imageKeys()).toEqual(before))
  })
})

describe('Sammlung löschen', () => {
  it('entfernt Bilder, Zugang und Abgleich-Stand in einem Rutsch', async () => {
    const id = S.addCollection('Zweite', '📚')
    S.addRecipes([recipe('r-zwei', ['k5', 'k6'])], id)
    db.set('img:k5', new Blob(['a']))
    db.set('img:k6', new Blob(['b']))
    db.set('img:k-andere', new Blob(['c']))
    db.set(`secret:${id}`, 'tok')
    db.set(`sync:${id}`, {})
    const url = await S.imageUrl('k5')
    await S.removeCollection(id)
    expect(idb.delMany).toHaveBeenCalledTimes(1)
    expect([...db.keys()].filter((k) => k.includes('k5') || k.includes('k6') || k.endsWith(id))).toEqual([])
    expect(db.has('img:k-andere')).toBe(true)
    expect(revokeUrl).toHaveBeenCalledWith(url)
    expect(S.peekImageUrl('k5')).toBeUndefined()
    expect(S.collectionById(S.getState(), id)).toBeUndefined()
    expect(S.getState().data[id]).toBeUndefined()
  })
})

describe('Abgleich', () => {
  let id = ''

  // jeder Test hier lässt sich auch einzeln ausführen
  beforeAll(async () => {
    sync.run = noChange
    id = await S.connectCollection({ repo: 'familie/rezepte', token: 'tok', mode: 'write', name: 'Familie', icon: '👪' })
  })

  it('verbinden', () => {
    expect(S.collectionById(S.getState(), id)?.repo).toBe('familie/rezepte')
    expect(S.getState().sync[id]?.state).toBe('ok')
  })

  it('ohne Änderungen bleiben Sammlungen und Daten dieselben Objekte, gespeichert wird nur der Abgleich-Stand', async () => {
    const before = S.getState()
    await S.syncNow(id)
    const after = S.getState()
    expect(after.collections).toBe(before.collections)
    expect(after.data).toBe(before.data)
    expect(writes).toEqual([`sync:${id}`])
    expect(after.sync[id]).toMatchObject({ state: 'ok', lastSync: '2026-12-10T12:00:00.000Z' })
  })

  it('geänderte Sammlungs-Infos werden übernommen und gespeichert', async () => {
    sync.run = (input) => ({ ...noChange(input), collection: { ...noChange(input).collection, name: 'Familie Müller' } })
    const before = S.getState()
    await S.syncNow(id)
    const after = S.getState()
    expect(S.collectionById(after, id)?.name).toBe('Familie Müller')
    expect(S.collectionById(after, id)?.repo).toBe('familie/rezepte')
    expect(after.data).toBe(before.data)
    expect(writes).toEqual(['rezeptkiste-state', `sync:${id}`])
  })

  it('geholte Rezepte landen in den Daten und werden vor dem Abgleich-Stand gespeichert', async () => {
    const pulled = recipe('r-aus-dem-repo')
    sync.run = (input) => ({ ...noChange(input), data: { ...input.data, recipes: [pulled] }, pulled: 1 })
    const before = S.getState()
    await S.syncNow(id)
    expect(S.getState().collections).toBe(before.collections)
    expect(S.getState().data[id].recipes).toEqual([pulled])
    expect(writes).toEqual(['rezeptkiste-state', `sync:${id}`])
    expect((db.get('rezeptkiste-state') as { data: Record<string, { recipes: Recipe[] }> }).data[id].recipes).toEqual([pulled])
  })
})
