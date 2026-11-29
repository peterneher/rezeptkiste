import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveFile, shareText } from '../../src/lib/share.ts'

const abort = () => Object.assign(new Error('abgebrochen'), { name: 'AbortError' })

let clicks: string[]
let copied: string[]

/** Gerät nachstellen: Touch oder Desktop, mit oder ohne Teilen-Menü */
function device({ touch, share, canShare }: { touch: boolean; share?: (d: ShareData) => Promise<void>; canShare?: boolean }) {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: touch && q === '(pointer: coarse)' }))
  vi.stubGlobal('navigator', {
    share,
    canShare: canShare == null ? undefined : () => canShare,
    clipboard: { writeText: async (t: string) => { copied.push(t) } },
  })
}

beforeEach(() => {
  clicks = []
  copied = []
  vi.stubGlobal('document', {
    body: { append: () => {} },
    createElement: () => {
      const a = { href: '', download: '', hidden: false, click: () => clicks.push(a.download), remove: () => {} }
      return a
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

const file = () => new File(['x'], 'familie.zip', { type: 'application/zip' })

describe('saveFile', () => {
  it('Handy mit Datei-Teilen: Teilen-Menü statt Download', async () => {
    const share = vi.fn(async () => {})
    device({ touch: true, share, canShare: true })
    expect(await saveFile(file())).toBe('shared')
    expect(share).toHaveBeenCalledOnce()
    expect(clicks).toEqual([])
  })

  it('Abbrechen im Teilen-Menü lädt nichts herunter', async () => {
    device({ touch: true, share: async () => { throw abort() }, canShare: true })
    expect(await saveFile(file())).toBe('cancelled')
    expect(clicks).toEqual([])
  })

  it('andere Fehler beim Teilen: Download als Rückfall', async () => {
    device({ touch: true, share: async () => { throw new Error('NotAllowedError') }, canShare: true })
    expect(await saveFile(file())).toBe('saved')
    expect(clicks).toEqual(['familie.zip'])
  })

  it('Dateityp nicht teilbar (z. B. ZIP unter Android): Download', async () => {
    const share = vi.fn(async () => {})
    device({ touch: true, share, canShare: false })
    expect(await saveFile(file())).toBe('saved')
    expect(share).not.toHaveBeenCalled()
    expect(clicks).toEqual(['familie.zip'])
  })

  it('Desktop: immer Download, auch wenn Teilen ginge', async () => {
    const share = vi.fn(async () => {})
    device({ touch: false, share, canShare: true })
    expect(await saveFile(file())).toBe('saved')
    expect(share).not.toHaveBeenCalled()
  })
})

describe('shareText', () => {
  it('Handy: Teilen-Menü', async () => {
    const share = vi.fn(async () => {})
    device({ touch: true, share })
    expect(await shareText('Pesto', 'Text')).toBe('shared')
    expect(share).toHaveBeenCalledWith({ title: 'Pesto', text: 'Text' })
    expect(copied).toEqual([])
  })

  it('Abbrechen kopiert nichts', async () => {
    device({ touch: true, share: async () => { throw abort() } })
    expect(await shareText('Pesto', 'Text')).toBe('cancelled')
    expect(copied).toEqual([])
  })

  it('ohne Teilen-Menü, bei Fehler oder am Desktop: Zwischenablage', async () => {
    device({ touch: true })
    expect(await shareText('Pesto', 'A')).toBe('copied')
    device({ touch: true, share: async () => { throw new Error('kaputt') } })
    expect(await shareText('Pesto', 'B')).toBe('copied')
    const share = vi.fn(async () => {})
    device({ touch: false, share })
    expect(await shareText('Pesto', 'C')).toBe('copied')
    expect(share).not.toHaveBeenCalled()
    expect(copied).toEqual(['A', 'B', 'C'])
  })
})
