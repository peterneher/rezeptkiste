// Simulierte GitHub-REST-API für UI-Tests (nur die Endpunkte, die die App nutzt)
import { createHash, randomBytes } from 'node:crypto'
import type { Page, Route } from '@playwright/test'

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, POST, PATCH, PUT, OPTIONS',
}

export class MockGitHub {
  readonly repo = 'familie/rezepte'
  readonly token = 'github_pat_test_write'
  readonly readToken = 'github_pat_test_read'
  blobs = new Map<string, Buffer>()
  trees = new Map<string, Map<string, string>>()
  commits = new Map<string, { tree: string; parent: string | null }>()
  head: string | null = null
  log: string[] = []

  private id = () => randomBytes(20).toString('hex')
  private blobSha = (b: Buffer) => createHash('sha1').update(`blob ${b.length}\0`).update(b).digest('hex')

  private putBlob(b: Buffer) {
    const sha = this.blobSha(b)
    this.blobs.set(sha, b)
    return sha
  }

  private files(commit = this.head) {
    return commit ? this.trees.get(this.commits.get(commit)!.tree)! : new Map<string, string>()
  }

  private newCommit(files: Map<string, string>, parent: string | null) {
    const tree = this.id()
    this.trees.set(tree, files)
    const sha = this.id()
    this.commits.set(sha, { tree, parent })
    return sha
  }

  /** Dateien direkt ins Repo schreiben (wie ein anderes Gerät oder eine KI) */
  write(files: Record<string, string | null>) {
    const next = new Map(this.files())
    for (const [p, v] of Object.entries(files)) {
      if (v === null) next.delete(p)
      else next.set(p, this.putBlob(Buffer.from(v, 'utf8')))
    }
    this.head = this.newCommit(next, this.head)
  }

  text(path: string) {
    const sha = this.files().get(path)
    return sha ? this.blobs.get(sha)!.toString('utf8') : undefined
  }

  paths() {
    return [...this.files().keys()].sort()
  }

  async install(page: Page) {
    await page.route('https://api.github.com/**', (route) => this.handle(route))
  }

  private async handle(route: Route) {
    const req = route.request()
    const method = req.method()
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const url = new URL(req.url())
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(body) })

    const auth = (await req.headerValue('authorization')) ?? ''
    const token = auth.replace(/^Bearer /, '')
    if (token !== this.token && token !== this.readToken) return json(401, { message: 'Bad credentials' })
    const prefix = `/repos/${this.repo}`
    if (!url.pathname.startsWith(prefix)) return json(404, { message: 'Not Found' })
    const path = url.pathname.slice(prefix.length)
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined
    this.log.push(`${method} ${path}`)
    if (method !== 'GET' && token === this.readToken) return json(403, { message: 'Resource not accessible by personal access token' })

    if (method === 'GET' && path === '') return json(200, { full_name: this.repo, default_branch: 'main', private: true })
    if (method === 'GET' && path === '/git/ref/heads/main') {
      return this.head ? json(200, { object: { sha: this.head } }) : json(409, { message: 'Git Repository is empty.' })
    }
    let m = path.match(/^\/git\/trees\/(\w+)$/)
    if (method === 'GET' && m) {
      const files = this.files(m[1])
      return json(200, { tree: [...files].map(([p, sha]) => ({ path: p, type: 'blob', sha })), truncated: false })
    }
    m = path.match(/^\/git\/blobs\/(\w+)$/)
    if (method === 'GET' && m) {
      const b = this.blobs.get(m[1])
      return b ? json(200, { content: b.toString('base64'), encoding: 'base64' }) : json(404, { message: 'Not Found' })
    }
    m = path.match(/^\/git\/commits\/(\w+)$/)
    if (method === 'GET' && m) return json(200, { sha: m[1], tree: { sha: this.commits.get(m[1])!.tree } })
    if (method === 'POST' && path === '/git/blobs') return json(201, { sha: this.putBlob(Buffer.from(body.content, 'base64')) })
    if (method === 'POST' && path === '/git/trees') {
      const files = new Map(this.trees.get(body.base_tree) ?? [])
      for (const e of body.tree as { path: string; sha?: string | null; content?: string }[]) {
        if (e.sha === null) files.delete(e.path)
        else files.set(e.path, e.content !== undefined ? this.putBlob(Buffer.from(e.content, 'utf8')) : e.sha!)
      }
      const tree = this.id()
      this.trees.set(tree, files)
      return json(201, { sha: tree })
    }
    if (method === 'POST' && path === '/git/commits') {
      const sha = this.id()
      this.commits.set(sha, { tree: body.tree, parent: body.parents[0] ?? null })
      return json(201, { sha })
    }
    if (method === 'PATCH' && path === '/git/refs/heads/main') {
      if (this.commits.get(body.sha)?.parent !== this.head) return json(422, { message: 'Update is not a fast forward' })
      this.head = body.sha
      return json(200, { object: { sha: body.sha } })
    }
    m = path.match(/^\/contents\/(.+)$/)
    if (method === 'PUT' && m) {
      const next = new Map(this.files())
      next.set(decodeURIComponent(m[1]), this.putBlob(Buffer.from(body.content, 'base64')))
      this.head = this.newCommit(next, this.head)
      return json(201, { commit: { sha: this.head } })
    }
    return json(404, { message: `Mock: ${method} ${path} nicht unterstützt` })
  }
}
