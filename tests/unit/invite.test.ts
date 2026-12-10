import { describe, expect, it } from 'vitest'
import { encode } from 'uqr'
import jsQR from 'jsqr'
import { decodeInvite, encodeInvite, inviteLink, normalizeRepo, type Invite } from '../../src/lib/sync/invite.ts'
import { decodeCode, encodeCode, toBase64, utf8 } from '../../src/lib/sync/backend.ts'

const INV: Invite = { repo: 'beispiel/meine-rezepte', token: 'github_pat_ABC_123', mode: 'write', name: 'Familie', icon: '🏠' }

describe('Einladungscode', () => {
  it('Hin und zurück, inkl. Umlauten und Emoji', () => {
    const inv = { ...INV, name: 'Großeltern 👵' }
    expect(decodeInvite(encodeInvite(inv))).toEqual(inv)
    expect(decodeInvite(encodeInvite({ ...INV, mode: 'read' }))?.mode).toBe('read')
  })

  it('ist URL-sicher', () => {
    expect(encodeInvite(INV)).toMatch(/^rk1\.[A-Za-z0-9_-]+$/)
  })

  it('akzeptiert den ganzen Link, auch mit Leerzeichen drumherum', () => {
    const link = inviteLink(INV, 'https://peterneher.github.io/rezeptkiste/')
    expect(link).toMatch(/^https:\/\/peterneher\.github\.io\/rezeptkiste\/#\/einladen\/rk1\./)
    expect(decodeInvite(`  ${link}\n`)).toEqual(INV)
  })

  it('lehnt Unsinn ab', () => {
    expect(decodeInvite('')).toBeNull()
    expect(decodeInvite('rk1.kaputt!!!')).toBeNull()
    expect(decodeInvite('https://example.org')).toBeNull()
  })

  it('QR-Code enthält genau den Link', () => {
    const link = inviteLink(INV, 'https://peterneher.github.io/rezeptkiste/')
    const { data } = encode(link, { border: 2, ecc: 'M' })
    const scale = 4
    const n = data.length * scale
    const px = new Uint8ClampedArray(n * n * 4)
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = data[Math.floor(y / scale)][Math.floor(x / scale)] ? 0 : 255
        px.set([v, v, v, 255], (y * n + x) * 4)
      }
    }
    expect(jsQR(px, n, n)?.data).toBe(link)
  })
})

describe('encodeCode / decodeCode', () => {
  it('Hin und zurück, URL-sicher und ohne „=“ – bei jeder Länge', () => {
    for (const s of ['', 'a', 'ab', 'abc', 'Größe 👵', '?>?>?>']) {
      const code = encodeCode('xy1.', { s })
      expect(code).toMatch(/^xy1\.[A-Za-z0-9_-]+$/)
      expect(decodeCode('xy1.', code)).toEqual({ s })
    }
    // "?>?>" ergibt in normalem Base64 "/" und "+"
    expect(toBase64(utf8(JSON.stringify({ s: '?>?>?>' })))).toMatch(/[+/]/)
  })

  it('findet den Code auch in einem Link, nur mit dem eigenen Präfix', () => {
    const code = encodeCode('rk1.', { a: 1 })
    expect(decodeCode('rk1.', `  https://x.example/#/einladen/${code}\n`)).toEqual({ a: 1 })
    expect(decodeCode('rkb1.', code)).toBeNull()
    // der Punkt im Präfix ist kein Platzhalter
    expect(decodeCode('rk1.', code.replace('rk1.', 'rk1x'))).toBeNull()
  })

  it('Unsinn: null', () => {
    expect(decodeCode('rk1.', '')).toBeNull()
    expect(decodeCode('rk1.', 'rk1.kaputt')).toBeNull()
    // gültiges JSON, aber keine Einladung
    expect(decodeInvite(encodeCode('rk1.', null))).toBeNull()
    expect(decodeInvite(encodeCode('rk1.', [1, 2]))).toBeNull()
  })
})

describe('normalizeRepo', () => {
  it.each([
    ['beispiel/meine-rezepte', 'beispiel/meine-rezepte'],
    ['https://github.com/beispiel/meine-rezepte', 'beispiel/meine-rezepte'],
    ['https://github.com/beispiel/meine-rezepte.git', 'beispiel/meine-rezepte'],
    ['git@github.com:beispiel/meine-rezepte.git', 'beispiel/meine-rezepte'],
    [' beispiel/meine-rezepte/ ', 'beispiel/meine-rezepte'],
  ])('%s', (input, out) => expect(normalizeRepo(input)).toBe(out))

  it('lehnt unvollständige Angaben ab', () => {
    expect(normalizeRepo('meine-rezepte')).toBeNull()
  })

  it('lehnt Pfad-Teile wie ".." ab (Name landet in der API-Adresse)', () => {
    expect(normalizeRepo('../user')).toBeNull()
    expect(normalizeRepo('beispiel/..')).toBeNull()
    expect(normalizeRepo('beispiel/.rezepte')).toBe('beispiel/.rezepte')
    expect(decodeInvite(encodeInvite({ ...INV, repo: '../..' }))).toBeNull()
  })
})
