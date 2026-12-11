// Schnittstelle zu einem Git-Repo. Umsetzungen: GitHub (github.ts), Test-Repo im Speicher (fake.ts),
// später z.B. Forgejo/Gitea auf dem Raspberry Pi.

export interface TreeEntry {
  path: string
  /** Git-Blob-SHA */
  sha: string
}

export type Change =
  | { path: string; text: string }
  | { path: string; binary: Uint8Array }
  | { path: string; delete: true }

export interface RepoInfo {
  fullName: string
  branch: string
  private: boolean
}

export interface RepoBackend {
  /** prüft Zugang und liefert Repo-Infos */
  info(): Promise<RepoInfo>
  /** aktueller Commit des Branches, null bei leerem Repo */
  headCommit(): Promise<string | null>
  /** alle Dateien eines Commits */
  tree(commit: string): Promise<TreeEntry[]>
  readText(sha: string): Promise<string>
  readBinary(sha: string): Promise<Uint8Array>
  /** schreibt Änderungen als einen Commit auf `base`; ConflictError, wenn der Branch inzwischen weiter ist */
  commit(base: string | null, changes: Change[], message: string): Promise<string>
}

export type SyncErrorKind = 'auth' | 'forbidden' | 'notfound' | 'offline' | 'ratelimit' | 'conflict' | 'other'

export class SyncError extends Error {
  readonly kind: SyncErrorKind
  constructor(message: string, kind: SyncErrorKind) {
    super(message)
    this.kind = kind
  }
}

export class ConflictError extends SyncError {
  constructor() {
    super('Das Repo wurde inzwischen geändert', 'conflict')
  }
}

// ---------- Hilfsfunktionen ----------

const enc = new TextEncoder()
const dec = new TextDecoder()

export const utf8 = (s: string) => enc.encode(s)
export const fromUtf8 = (b: Uint8Array) => dec.decode(b)

export function toBase64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

export function fromBase64(b64: string) {
  const s = atob(b64.replace(/\s/g, ''))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Objekt als Code zum Weitergeben (Einladung, Bring-Verbindung): Präfix + JSON als Base64url ohne „=“ */
export function encodeCode(prefix: string, obj: unknown): string {
  return prefix + toBase64(utf8(JSON.stringify(obj))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Gegenstück: findet den Code auch in einem ganzen Link; null, wenn keiner da ist oder er nicht lesbar ist */
export function decodeCode(prefix: string, input: string): unknown {
  const m = input.trim().match(new RegExp(prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([A-Za-z0-9_-]+)'))
  if (!m) return null
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(fromUtf8(fromBase64(b64 + '='.repeat((4 - (b64.length % 4)) % 4))))
  } catch {
    return null
  }
}

/** Git-Blob-SHA wie `git hash-object`: sha1("blob <länge>\0" + inhalt) */
export async function gitBlobSha(content: Uint8Array | string) {
  const bytes = typeof content === 'string' ? utf8(content) : content
  const header = utf8(`blob ${bytes.length}\0`)
  const buf = new Uint8Array(header.length + bytes.length)
  buf.set(header)
  buf.set(bytes, header.length)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-1', buf))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
}
