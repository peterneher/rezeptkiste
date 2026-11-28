// Online-Bildsuche: frei lizenzierte Bilder aus Openverse und Wikimedia Commons.
// Beide Dienste brauchen keinen Schlüssel und erlauben Anfragen direkt aus dem Browser (CORS).
import type { ImageCredit } from './model.ts'
import { getLang, t } from './i18n.ts'

export const OPENVERSE_API = 'https://api.openverse.org/v1/images/'
export const COMMONS_API = 'https://commons.wikimedia.org/w/api.php'
export const PAGE_SIZE = 20

export interface WebImage {
  /** eindeutig über beide Quellen, z. B. "ov:<uuid>" oder "wm:<pageid>" */
  id: string
  provider: 'openverse' | 'wikimedia'
  title: string
  /** kleine Vorschau für das Raster */
  thumb: string
  credit: ImageCredit
}

export interface SearchResult {
  images: WebImage[]
  /** gibt es weitere Seiten? */
  more: boolean
  /** eine der Quellen war nicht erreichbar */
  partial: boolean
}

export class ImageSearchError extends Error {}

type Json = Record<string, unknown>
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

/** HTML aus Wikimedia-Metadaten (z. B. "<a href=…>Name</a>") in schlichten Text */
export function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "by-sa" + "2.0" -> "CC BY-SA 2.0", "cc0" -> "CC0 1.0", "pdm" -> "Public Domain" */
export function openverseLicense(license?: string, version?: string): string | undefined {
  if (!license) return undefined
  const l = license.toLowerCase()
  if (l === 'pdm') return 'Public Domain'
  if (l === 'cc0') return `CC0${version ? ' ' + version : ''}`
  return `CC ${l.toUpperCase()}${version ? ' ' + version : ''}`
}

const absUrl = (u?: string) => (u?.startsWith('//') ? 'https:' + u : u)

const clean = (c: ImageCredit): ImageCredit =>
  Object.fromEntries(Object.entries(c).filter(([, v]) => v != null && v !== '')) as ImageCredit

export function parseOpenverse(json: unknown): { images: WebImage[]; more: boolean } {
  const j = (json ?? {}) as Json
  const results = Array.isArray(j.results) ? (j.results as Json[]) : []
  const images: WebImage[] = []
  for (const r of results) {
    const id = s(r.id)
    const thumb = s(r.thumbnail) ?? s(r.url)
    if (!id || !thumb) continue
    images.push({
      id: 'ov:' + id,
      provider: 'openverse',
      title: s(r.title) ?? '',
      thumb,
      credit: clean({
        author: s(r.creator),
        license: openverseLicense(s(r.license), s(r.license_version)),
        url: s(r.foreign_landing_url) ?? s(r.url),
      }),
    })
  }
  const page = typeof j.page === 'number' ? j.page : 1
  const pages = typeof j.page_count === 'number' ? j.page_count : page
  return { images, more: page < pages }
}

export function parseWikimedia(json: unknown): { images: WebImage[]; more: boolean } {
  const j = (json ?? {}) as Json
  const query = (j.query ?? {}) as Json
  const pages = Array.isArray(query.pages) ? (query.pages as Json[]) : []
  const images = pages
    .slice()
    .sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))
    .flatMap((p): WebImage[] => {
      const info = (Array.isArray(p.imageinfo) ? p.imageinfo[0] : undefined) as Json | undefined
      const thumb = s(info?.thumburl) ?? s(info?.url)
      if (!info || !thumb || !String(info.mime ?? 'image/jpeg').match(/^image\/(jpeg|png|webp)$/)) return []
      const meta = (info.extmetadata ?? {}) as Record<string, { value?: unknown }>
      const author = s(meta.Artist?.value)
      return [{
        id: 'wm:' + String(p.pageid),
        provider: 'wikimedia',
        title: stripHtml(s(meta.ObjectName?.value) ?? String(p.title ?? '').replace(/^File:|\.[a-z]+$/gi, '')),
        thumb: absUrl(thumb)!,
        credit: clean({
          author: author ? stripHtml(author) : undefined,
          license: s(meta.LicenseShortName?.value),
          url: absUrl(s(info.descriptionurl)),
        }),
      }]
    })
  return { images, more: !!j.continue }
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal })
  if (!res.ok) throw new ImageSearchError(`HTTP ${res.status}`)
  return res.json()
}

export function openverseUrl(q: string, page: number) {
  const p = new URLSearchParams({ q, page: String(page), page_size: String(PAGE_SIZE), mature: 'false' })
  return `${OPENVERSE_API}?${p}`
}

export function wikimediaUrl(q: string, page: number) {
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    generator: 'search', gsrsearch: `filetype:bitmap ${q}`, gsrnamespace: '6',
    gsrlimit: String(PAGE_SIZE), gsroffset: String((page - 1) * PAGE_SIZE),
    prop: 'imageinfo', iiprop: 'url|extmetadata|mime', iiurlwidth: '400',
    iiextmetadatafilter: 'Artist|LicenseShortName|ObjectName', iiextmetadatalanguage: getLang(),
  })
  return `${COMMONS_API}?${p}`
}

/** abwechselnd aus beiden Listen, damit beide Quellen oben sichtbar sind */
function interleave<T>(a: T[], b: T[]): T[] {
  const out: T[] = []
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i])
    if (i < b.length) out.push(b[i])
  }
  return out
}

/** sucht in beiden Quellen gleichzeitig; scheitert nur, wenn beide nicht antworten */
export async function searchImages(query: string, page = 1, signal?: AbortSignal): Promise<SearchResult> {
  const q = query.trim()
  if (!q) return { images: [], more: false, partial: false }
  const [ov, wm] = await Promise.allSettled([
    getJson(openverseUrl(q, page), signal).then(parseOpenverse),
    getJson(wikimediaUrl(q, page), signal).then(parseWikimedia),
  ])
  if (signal?.aborted) throw new DOMException('abgebrochen', 'AbortError')
  if (ov.status === 'rejected' && wm.status === 'rejected') {
    throw new ImageSearchError(navigator.onLine === false ? t().imageSearch.offline : t().imageSearch.unreachable)
  }
  const a = ov.status === 'fulfilled' ? ov.value : { images: [], more: false }
  const b = wm.status === 'fulfilled' ? wm.value : { images: [], more: false }
  return { images: interleave(a.images, b.images), more: a.more || b.more, partial: ov.status === 'rejected' || wm.status === 'rejected' }
}

/** Adresse für das Bild in guter Auflösung (höchstens etwa 1600 px) */
async function fullUrl(img: WebImage): Promise<string> {
  const id = img.id.slice(3)
  if (img.provider === 'openverse') {
    // von Openverse ausgeliefert: immer mit CORS-Kopfzeilen, auch wenn der Ursprungsserver keine sendet
    return `${OPENVERSE_API}${encodeURIComponent(id)}/thumb/?full_size=true&compressed=true`
  }
  const p = new URLSearchParams({
    action: 'query', format: 'json', formatversion: '2', origin: '*',
    pageids: id, prop: 'imageinfo', iiprop: 'url', iiurlwidth: '1600',
  })
  const json = (await getJson(`${COMMONS_API}?${p}`)) as Json
  const page = ((json.query as Json | undefined)?.pages as Json[] | undefined)?.[0]
  const info = (page?.imageinfo as Json[] | undefined)?.[0]
  const url = absUrl(s(info?.thumburl) ?? s(info?.url))
  if (!url) throw new ImageSearchError(t().imageSearch.notFound)
  return url
}

/** lädt das gewählte Bild; die Vorschau dient als Rückfall, falls die große Fassung scheitert */
export async function downloadImage(img: WebImage): Promise<Blob> {
  const tryFetch = async (url: string) => {
    const res = await fetch(url)
    if (!res.ok) throw new ImageSearchError(`HTTP ${res.status}`)
    const blob = await res.blob()
    if (!blob.type.startsWith('image/') && blob.type !== '') throw new ImageSearchError(t().imageSearch.notImage)
    return blob
  }
  try {
    return await tryFetch(await fullUrl(img))
  } catch {
    try {
      return await tryFetch(img.thumb)
    } catch {
      throw new ImageSearchError(t().imageSearch.loadFailed)
    }
  }
}

/** "Foto: Name · CC BY 2.0" */
export function creditLabel(c: ImageCredit): string {
  return [t().imageSearch.photoBy(c.author ?? t().imageSearch.unknown), c.license].filter(Boolean).join(' · ')
}
