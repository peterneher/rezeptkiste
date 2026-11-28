import { describe, expect, it, vi } from 'vitest'
import { BringError, type BringLink } from '../../src/lib/bring.ts'
import { bringDirect, mergeShopping, shopIngredients, shopMessage, wasSentToBring, type NewShoppingItem } from '../../src/lib/shop.ts'

const LINK: BringLink = { url: 'https://rezeptkiste-bring.beispiel.workers.dev', token: 't', list: 'list-1', listName: 'Zuhause' }
const ITEMS: NewShoppingItem[] = [
  { name: 'Mehl', amount: 600, unit: 'g', recipes: ['broetchen'] },
  { name: 'Salz', recipes: ['broetchen'] },
]

describe('bringDirect', () => {
  it('nur mit Option und gewählter Liste', () => {
    expect(bringDirect(null)).toBe(false)
    expect(bringDirect(undefined)).toBe(false)
    expect(bringDirect(LINK)).toBe(false)
    expect(bringDirect({ ...LINK, direct: true })).toBe(true)
    expect(bringDirect({ ...LINK, list: undefined, direct: true })).toBe(false)
  })
})

describe('shopIngredients', () => {
  it('ohne Option: auf die eigene Einkaufsliste', async () => {
    const addToList = vi.fn()
    const send = vi.fn()
    const r = await shopIngredients(ITEMS, { bring: LINK, canList: true, addToList, send })
    expect(r).toEqual({ to: 'list' })
    expect(addToList).toHaveBeenCalledWith(ITEMS)
    expect(send).not.toHaveBeenCalled()
  })

  it('mit Option: direkt an Bring, nicht auf die Liste', async () => {
    const addToList = vi.fn()
    const send = vi.fn(async () => 2)
    const r = await shopIngredients(ITEMS, { bring: { ...LINK, direct: true }, canList: true, addToList, send })
    expect(r).toEqual({ to: 'bring', listName: 'Zuhause' })
    expect(addToList).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ list: 'list-1' }), [
      { name: 'Mehl', spec: '600 g' },
      { name: 'Salz', spec: '' },
    ])
    expect(wasSentToBring('broetchen', 'mehl')).toBe(true)
    expect(wasSentToBring('anderes', 'Mehl')).toBe(false)
  })

  it('Bring nicht erreichbar: landet auf der eigenen Liste', async () => {
    const addToList = vi.fn()
    const send = vi.fn(async () => { throw new BringError('offline') })
    const r = await shopIngredients(ITEMS, { bring: { ...LINK, direct: true }, canList: true, addToList, send })
    expect(r).toEqual({ to: 'list', bringError: 'offline' })
    expect(addToList).toHaveBeenCalledWith(ITEMS)
  })

  it('Nur-Ansehen-Sammlung: an Bring geht, die Liste nicht', async () => {
    const addToList = vi.fn()
    expect(await shopIngredients(ITEMS, { bring: { ...LINK, direct: true }, canList: false, addToList, send: vi.fn(async () => 2) }))
      .toEqual({ to: 'bring', listName: 'Zuhause' })
    expect(await shopIngredients(ITEMS, { bring: { ...LINK, direct: true }, canList: false, addToList, send: vi.fn(async () => { throw new Error('x') }) }))
      .toEqual({ to: 'none', error: 'Senden an Bring! fehlgeschlagen' })
    expect((await shopIngredients(ITEMS, { bring: LINK, canList: false, addToList })).to).toBe('none')
    expect(addToList).not.toHaveBeenCalled()
  })
})

describe('mergeShopping', () => {
  it('fasst gleiche Zutaten mit gleicher Einheit zusammen, kg -> g', () => {
    const out = mergeShopping<NewShoppingItem>([], [
      { name: 'Mehl', amount: 100, unit: 'g', recipes: ['a'] },
      { name: 'mehl ', amount: 0.5, unit: 'kg', recipes: ['b'] },
      { name: 'Milch', amount: 250, unit: 'ml' },
    ], (it) => it)
    expect(out).toEqual([
      { name: 'Mehl', amount: 600, unit: 'g', recipes: ['a', 'b'] },
      { name: 'Milch', amount: 250, unit: 'ml' },
    ])
  })

  it('abgehakte Einträge bleiben unberührt', () => {
    const list = [{ id: 's1', name: 'Mehl', amount: 100, unit: 'g', done: true }]
    const out = mergeShopping(list, [{ name: 'Mehl', amount: 200, unit: 'g' }], (it) => ({ ...it, id: 's2', done: false }))
    expect(out).toHaveLength(2)
    expect(out[0]).toBe(list[0])
  })

  it('an Bring geht eine zusammengefasste Liste', async () => {
    const send = vi.fn(async () => 1)
    await shopIngredients(
      [{ name: 'Mehl', amount: 100, unit: 'g' }, { name: 'Mehl', amount: 500, unit: 'g' }],
      { bring: { ...LINK, direct: true }, canList: true, addToList: vi.fn(), send },
    )
    expect(send).toHaveBeenCalledWith(expect.anything(), [{ name: 'Mehl', spec: '600 g' }])
  })
})

describe('shopMessage', () => {
  it('passende Meldungen', () => {
    expect(shopMessage({ to: 'bring', listName: 'Zuhause' }, '5 Zutaten')).toBe('5 Zutaten an „Zuhause“ gesendet')
    expect(shopMessage({ to: 'list' }, 'Mehl')).toBe('Mehl auf der Einkaufsliste')
    expect(shopMessage({ to: 'list', bringError: 'x' }, 'Mehl')).toBe('Bring! nicht erreichbar – Mehl auf der Einkaufsliste')
    expect(shopMessage({ to: 'none', error: 'nö' }, 'Mehl')).toBe('nö')
  })
})
