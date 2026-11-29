import { describe, expect, it } from 'vitest'
import { crc32, createZip } from '../../src/lib/zip.ts'

/** kleiner ZIP-Leser für den Test: Inhaltsverzeichnis am Ende lesen, Dateien über die lokalen Köpfe holen */
async function unzip(blob: Blob) {
  const buf = new Uint8Array(await blob.arrayBuffer())
  const v = new DataView(buf.buffer)
  const end = buf.length - 22
  expect(v.getUint32(end, true)).toBe(0x06054b50)
  const count = v.getUint16(end + 10, true)
  let p = v.getUint32(end + 16, true)
  const dec = new TextDecoder()
  const out: { path: string; data: Uint8Array; flags: number; date: number }[] = []
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50)
    const flags = v.getUint16(p + 8, true)
    const crc = v.getUint32(p + 16, true)
    const size = v.getUint32(p + 20, true)
    const nameLen = v.getUint16(p + 28, true)
    const offset = v.getUint32(p + 42, true)
    const path = dec.decode(buf.subarray(p + 46, p + 46 + nameLen))
    expect(v.getUint32(offset, true)).toBe(0x04034b50)
    const localNameLen = v.getUint16(offset + 26, true)
    const start = offset + 30 + localNameLen + v.getUint16(offset + 28, true)
    const data = buf.subarray(start, start + size)
    expect(crc32(data)).toBe(crc)
    out.push({ path, data, flags, date: v.getUint16(p + 14, true) })
    p += 46 + nameLen
  }
  return out
}

describe('crc32', () => {
  it('liefert die bekannten Prüfsummen', () => {
    expect(crc32(new TextEncoder().encode('hello'))).toBe(0x3610a686)
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
    expect(crc32(new Uint8Array())).toBe(0)
  })
})

describe('createZip', () => {
  it('schreibt Text- und Binärdateien, die sich wieder lesen lassen', async () => {
    const bin = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01, 0x02])
    const zip = createZip([
      { path: 'collection.yaml', data: 'name: Familie\n' },
      { path: 'recipes/käsespätzle/recipe.md', data: '---\nname: Käsespätzle\n---\n' },
      { path: 'recipes/käsespätzle/image.jpg', data: bin },
    ], new Date(2026, 10, 29, 12, 30))
    expect(zip.type).toBe('application/zip')
    const files = await unzip(zip)
    expect(files.map((f) => f.path)).toEqual(['collection.yaml', 'recipes/käsespätzle/recipe.md', 'recipes/käsespätzle/image.jpg'])
    expect(new TextDecoder().decode(files[1].data)).toBe('---\nname: Käsespätzle\n---\n')
    expect([...files[2].data]).toEqual([...bin])
    // Umlaute im Namen: UTF-8-Flag gesetzt
    expect(files.every((f) => f.flags & 0x0800)).toBe(true)
    // DOS-Datum 2026-11-29
    expect(files[0].date).toBe(((2026 - 1980) << 9) | (11 << 5) | 29)
  })

  it('leeres Archiv ist gültig', async () => {
    expect(await unzip(createZip([]))).toEqual([])
  })

  it('entfernt führende Schrägstriche', async () => {
    const files = await unzip(createZip([{ path: '/a/b.txt', data: 'x' }]))
    expect(files[0].path).toBe('a/b.txt')
  })
})
