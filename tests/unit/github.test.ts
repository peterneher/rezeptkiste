import { afterEach, describe, expect, it, vi } from 'vitest'
import { GitHubBackend } from '../../src/lib/sync/github.ts'

const respond = (status: number, body: unknown) =>
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('GitHubBackend.headCommit', () => {
  it('liefert den Commit des Branches', async () => {
    respond(200, { object: { sha: 'abc123' } })
    expect(await new GitHubBackend('a/b', 'tok', 'main').headCommit()).toBe('abc123')
  })

  it('leeres Repo (409) -> null', async () => {
    respond(409, { message: 'Git Repository is empty.' })
    expect(await new GitHubBackend('a/b', 'tok', 'main').headCommit()).toBeNull()
  })

  it('fehlender Branch (404) ist ein Fehler, kein leeres Repo', async () => {
    // sonst hielte der Abgleich alle Rezepte auf dem Gerät für im Repo gelöscht
    respond(404, { message: 'Not Found' })
    await expect(new GitHubBackend('a/b', 'tok', 'master').headCommit()).rejects.toMatchObject({ kind: 'notfound' })
  })
})
