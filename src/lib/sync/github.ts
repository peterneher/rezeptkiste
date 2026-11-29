// GitHub-REST-API direkt aus dem Browser (CORS wird von api.github.com unterstützt)
import { ConflictError, fromBase64, fromUtf8, SyncError, toBase64, type Change, type RepoBackend, type RepoInfo, type TreeEntry } from './backend.ts'
import { t } from '../i18n.ts'

const API = 'https://api.github.com'

export class GitHubBackend implements RepoBackend {
  readonly repo: string
  private readonly token: string
  private branch?: string

  /** repo: "owner/name" */
  constructor(repo: string, token: string, branch?: string) {
    this.repo = repo
    this.token = token
    this.branch = branch
  }

  private async req<T>(method: string, path: string, body?: unknown, okStatus: number[] = []): Promise<{ status: number; data: T }> {
    let res: Response
    try {
      res = await fetch(`${API}/repos/${this.repo}${path}`, {
        method,
        cache: 'no-store', // sonst liefert der Browser bis zu 60 s alte Stände
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new SyncError(t().errors.offline, 'offline')
    }
    if (res.ok || okStatus.includes(res.status)) {
      const text = await res.text()
      return { status: res.status, data: (text ? JSON.parse(text) : null) as T }
    }
    const msg = await res.json().then((j: { message?: string }) => j.message ?? '').catch(() => '')
    if (res.status === 401) throw new SyncError(t().errors.auth, 'auth')
    if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
      throw new SyncError(t().errors.rateLimit, 'ratelimit')
    }
    if (res.status === 403) throw new SyncError(t().errors.forbidden, 'forbidden')
    if (res.status === 404) throw new SyncError(t().errors.repoNotFound(this.repo), 'notfound')
    if (res.status === 422 && /fast forward/i.test(msg)) throw new ConflictError()
    throw new SyncError(t().errors.github(res.status, msg), 'other')
  }

  async info(): Promise<RepoInfo> {
    const { data } = await this.req<{ full_name: string; default_branch: string; private: boolean }>('GET', '')
    this.branch ??= data.default_branch
    return { fullName: data.full_name, branch: this.branch, private: data.private }
  }

  private async getBranch() {
    if (!this.branch) await this.info()
    return this.branch!
  }

  async headCommit() {
    const branch = await this.getBranch()
    // leeres Repo: 409. Branch fehlt (404) ist dagegen ein Fehler – als „leer“ gewertet,
    // würde der Abgleich die Rezepte auf dem Gerät für im Repo gelöscht halten.
    const { status, data } = await this.req<{ object: { sha: string } }>('GET', `/git/ref/heads/${encodeURIComponent(branch)}`, undefined, [409, 404])
    if (status === 404) throw new SyncError(t().errors.branchNotFound(branch), 'notfound')
    return status === 200 ? data.object.sha : null
  }

  async tree(commit: string): Promise<TreeEntry[]> {
    const { data } = await this.req<{ tree: { path: string; type: string; sha: string }[]; truncated: boolean }>('GET', `/git/trees/${commit}?recursive=1`)
    if (data.truncated) throw new SyncError(t().errors.repoTooLarge, 'other')
    return data.tree.filter((e) => e.type === 'blob').map((e) => ({ path: e.path, sha: e.sha }))
  }

  async readBinary(sha: string) {
    const { data } = await this.req<{ content: string; encoding: string }>('GET', `/git/blobs/${sha}`)
    return fromBase64(data.content)
  }

  async readText(sha: string) {
    return fromUtf8(await this.readBinary(sha))
  }

  async commit(base: string | null, changes: Change[], message: string): Promise<string> {
    const branch = await this.getBranch()
    if (!base) {
      // Git-Daten-API funktioniert in leeren Repos nicht: erste Datei über die Contents-API anlegen
      const first = changes.find((c): c is { path: string; text: string } => 'text' in c)
      if (!first) throw new SyncError(t().errors.emptyRepo, 'other')
      await this.req('PUT', `/contents/${first.path.split('/').map(encodeURIComponent).join('/')}`, {
        message: 'Rezeptkiste: Sammlung angelegt', content: toBase64(new TextEncoder().encode(first.text)), branch,
      })
      const head = await this.headCommit()
      const rest = changes.filter((c) => c !== first)
      return rest.length ? this.commit(head, rest, message) : head!
    }
    const { data: baseCommit } = await this.req<{ tree: { sha: string } }>('GET', `/git/commits/${base}`)
    const entries = []
    for (const c of changes) {
      if ('delete' in c) entries.push({ path: c.path, mode: '100644', type: 'blob', sha: null })
      else if ('text' in c) entries.push({ path: c.path, mode: '100644', type: 'blob', content: c.text })
      else {
        const { data: blob } = await this.req<{ sha: string }>('POST', '/git/blobs', { content: toBase64(c.binary), encoding: 'base64' })
        entries.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha })
      }
    }
    const { data: tree } = await this.req<{ sha: string }>('POST', '/git/trees', { base_tree: baseCommit.tree.sha, tree: entries })
    const { data: commit } = await this.req<{ sha: string }>('POST', '/git/commits', { message, tree: tree.sha, parents: [base] })
    // nur vorspulen, nie überschreiben – sonst ConflictError und neuer Versuch
    await this.req('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: false })
    return commit.sha
  }
}
