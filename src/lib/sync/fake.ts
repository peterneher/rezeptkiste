// Git-Repo im Speicher – für Tests (Unit und UI). Verhält sich wie GitHub:
// Commits zeigen auf Bäume, ein Commit auf einen veralteten Stand wirft ConflictError.
import { ConflictError, fromUtf8, gitBlobSha, SyncError, utf8, type Change, type RepoBackend, type RepoInfo, type TreeEntry } from './backend.ts'

interface Commit {
  parent: string | null
  files: Map<string, string> // path -> blob sha
  message: string
}

export class FakeRepo implements RepoBackend {
  blobs = new Map<string, Uint8Array>()
  commits = new Map<string, Commit>()
  head: string | null = null
  calls: string[] = []
  private counter = 0
  /** simuliert einen Zwischen-Commit von jemand anderem genau vor dem nächsten commit() */
  beforeNextCommit?: () => Promise<void>

  readonly fullName: string
  readonly branch: string

  constructor(fullName = 'familie/rezepte', branch = 'main') {
    this.fullName = fullName
    this.branch = branch
  }

  async info(): Promise<RepoInfo> {
    this.calls.push('info')
    return { fullName: this.fullName, branch: this.branch, private: true }
  }

  async headCommit() {
    this.calls.push('head')
    return this.head
  }

  async tree(commit: string): Promise<TreeEntry[]> {
    this.calls.push('tree')
    const c = this.commits.get(commit)
    if (!c) throw new SyncError('Commit unbekannt', 'notfound')
    return [...c.files].map(([path, sha]) => ({ path, sha }))
  }

  async readText(sha: string) {
    this.calls.push('blob')
    return fromUtf8(this.blob(sha))
  }

  async readBinary(sha: string) {
    this.calls.push('blob')
    return this.blob(sha)
  }

  async commit(base: string | null, changes: Change[], message: string) {
    if (this.beforeNextCommit) {
      const f = this.beforeNextCommit
      this.beforeNextCommit = undefined
      await f()
    }
    this.calls.push('commit')
    if (base !== this.head) throw new ConflictError()
    const files = new Map(base ? this.commits.get(base)!.files : [])
    for (const ch of changes) {
      if ('delete' in ch) files.delete(ch.path)
      else {
        const bytes = 'text' in ch ? utf8(ch.text) : ch.binary
        const sha = await gitBlobSha(bytes)
        this.blobs.set(sha, bytes)
        files.set(ch.path, sha)
      }
    }
    const id = `c${++this.counter}`
    this.commits.set(id, { parent: base, files, message })
    this.head = id
    return id
  }

  // ---------- Hilfen für Tests: so tun, als hätte jemand direkt im Repo gearbeitet ----------

  /** Dateien direkt schreiben (wie eine KI oder ein anderer Rechner) */
  async write(files: Record<string, string | Uint8Array | null>, message = 'extern') {
    const changes: Change[] = Object.entries(files).map(([path, v]) =>
      v === null ? { path, delete: true } : typeof v === 'string' ? { path, text: v } : { path, binary: v },
    )
    const calls = this.calls.length
    await this.commit(this.head, changes, message)
    this.calls.length = calls // nicht mitzählen
  }

  /** aktueller Inhalt einer Datei */
  text(path: string) {
    const sha = this.head ? this.commits.get(this.head)!.files.get(path) : undefined
    return sha ? fromUtf8(this.blob(sha)) : undefined
  }

  /** aktueller Inhalt einer Binärdatei */
  binary(path: string) {
    const sha = this.head ? this.commits.get(this.head)!.files.get(path) : undefined
    return sha ? this.blob(sha) : undefined
  }

  paths() {
    return this.head ? [...this.commits.get(this.head)!.files.keys()].sort() : []
  }

  private blob(sha: string) {
    const b = this.blobs.get(sha)
    if (!b) throw new SyncError('Blob unbekannt', 'notfound')
    return b
  }
}
