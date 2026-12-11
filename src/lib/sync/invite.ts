// Einladungen: Repo + Zugangsschlüssel + Modus als Code, Link oder QR-Code.
// Der Code steht im #-Teil des Links und wird daher nie an einen Server übertragen.
import { decodeCode, encodeCode } from './backend.ts'
import { packBring, unpackBring, type BringLink } from '../bring.ts'

export interface Invite {
  repo: string
  token: string
  mode: 'write' | 'read'
  name?: string
  icon?: string
  branch?: string
  /** optional: Bring-Verbindung des Haushalts gleich mitgeben */
  bring?: BringLink
}

const PREFIX = 'rk1.'

export function encodeInvite(inv: Invite): string {
  return encodeCode(PREFIX, { r: inv.repo, t: inv.token, m: inv.mode === 'read' ? 'r' : 'w', n: inv.name, i: inv.icon, b: inv.branch, g: inv.bring && packBring(inv.bring) })
}

/** akzeptiert den Code selbst oder einen ganzen Einladungslink */
export function decodeInvite(input: string): Invite | null {
  const o = decodeCode(PREFIX, input) as Record<string, unknown> | null
  if (!o || typeof o.r !== 'string' || !validRepo(o.r) || typeof o.t !== 'string' || !o.t) return null
  const bring = unpackBring(o.g)
  return {
    repo: o.r, token: o.t, mode: o.m === 'r' ? 'read' : 'write',
    ...(typeof o.n === 'string' ? { name: o.n } : {}),
    ...(typeof o.i === 'string' ? { icon: o.i } : {}),
    ...(typeof o.b === 'string' ? { branch: o.b } : {}),
    ...(bring ? { bring } : {}),
  }
}

export function inviteLink(inv: Invite, base = location.origin + location.pathname) {
  return `${base}#/einladen/${encodeInvite(inv)}`
}

/**
 * "owner/name" – nur Zeichen, die GitHub erlaubt, und keine Pfad-Teile wie "." oder "..":
 * der Name landet in der API-Adresse (/repos/owner/name/...).
 */
export function validRepo(repo: string): boolean {
  const m = repo.match(/^([\w.-]+)\/([\w.-]+)$/)
  return !!m && ![m[1], m[2]].some((part) => /^\.+$/.test(part))
}

/** "https://github.com/a/b(.git)" oder "a/b" -> "a/b" */
export function normalizeRepo(input: string): string | null {
  const s = input.trim().replace(/\.git$/, '').replace(/\/+$/, '')
  const m = s.match(/(?:github\.com[/:])?([\w.-]+)\/([\w.-]+)$/)
  const repo = m ? `${m[1]}/${m[2]}` : null
  return repo && validRepo(repo) ? repo : null
}
