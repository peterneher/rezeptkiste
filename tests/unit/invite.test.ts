import { describe, expect, it } from 'vitest'
import { encode } from 'uqr'
import jsQR from 'jsqr'
import { decodeInvite, encodeInvite, inviteLink, normalizeRepo, type Invite } from '../../src/lib/sync/invite.ts'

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
