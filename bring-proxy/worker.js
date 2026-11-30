// Rezeptkiste → Bring!  Kleiner Vermittler (Cloudflare Worker).
//
// Die Bring-Server erlauben keine Anfragen direkt aus dem Browser. Dieser Worker meldet sich
// mit EINEM Bring-Konto an (Zugangsdaten als Cloudflare-Secrets) und trägt Einträge in eine
// Liste dieses Kontos ein. Die Rezeptkiste kennt nur die Adresse des Workers und APP_TOKEN.
//
// Endpunkte (alle mit "Authorization: Bearer <APP_TOKEN>"):
//   GET  /lists   -> { lists: [{ uuid, name }], defaultList }
//   POST /items   <- { list, items: [{ name, spec? }] }   -> { added }
//   GET  /recipe?url=<Rezeptseite>  -> { url, recipes: [schema.org/Recipe], meta: { title, image, siteName } }
//   GET  /image?url=<Bild>          -> das Bild selbst
//   POST /ai/ocr     <- { image: "data:image/jpeg;base64,…" }  -> { text }
//   POST /ai/recipe  <- { text }                               -> { recipe: { name, ingredients, steps, … } }
//   POST /ai/details <- { name, servings, ingredients: [{ line, candidates: [[id, name]] }], steps, categories }
//                    -> { details: { difficulty, time_min, category, tags, diet, allergens, ingredients: [{ i, food, grams }] } }
//   POST /ai/create  <- { wish, recipe? }  (recipe: Rezepttext zum Anpassen) -> { recipe: { name, ingredients, steps, changes, … } }
//
// Beim Eintragen werden die Namen dem öffentlichen Bring-Artikelkatalog zugeordnet (dann mit Bild)
// und Mengen mit denen zusammengeführt, die schon auf der Bring-Liste stehen.
//
// /recipe und /image dienen dem Rezept-Import: Auch Rezeptseiten wie Chefkoch erlauben keine
// Anfragen aus dem Browser. Der Worker holt die Seite und gibt nur die eingebetteten Rezeptdaten
// (JSON-LD nach schema.org) zurück. Die Endpunkte selbst brauchen nur APP_TOKEN; zum Verbinden
// fragt die App aber /lists ab, deshalb sind die Bring-Zugangsdaten derzeit trotzdem nötig.
// Fehler kommen als { error, code, status? } – code übersetzt die App (src/lib/recipeImport.ts).
//
// /ai/* (Rezept aus Foto oder Text, fehlende Angaben, Rezept mit KI erstellen/anpassen) nutzen Cloudflare Workers AI. Dafür braucht der Worker eine
// Workers-AI-Bindung mit dem Namen AI (Dashboard: Einstellungen → Bindungen; wrangler.toml: [ai]).
// Ohne Bindung antworten sie mit code "ai_missing". Es gibt ein tägliches Gratis-Kontingent;
// ist es aufgebraucht, antworten sie mit code "ai_quota" bis zum nächsten Tag (00:00 UTC).
//
// Secrets:   APP_TOKEN, BRING_EMAIL, BRING_PASSWORD (die Bring-Daten nur für /lists und /items)
// Variable:  ALLOWED_ORIGINS  (Komma-getrennt, z.B. "https://peterneher.github.io"; "*" = alle)
//            BRING_LOCALE     (optional, Sprache des Artikelkatalogs, Standard "de-DE"; z.B. "de-CH", "de-AT")
//            AI_MODEL         (optional, Workers-AI-Modell für /ai/*, Standard siehe AI_MODEL unten)
// Bindung:   AI               (optional, Workers AI – nur für /ai/*)
//
// Hinweis: Bring hat keine offizielle öffentliche Schnittstelle. Die Endpunkte unten sind die,
// die auch die Bring-Web-App nutzt (dokumentiert von Community-Bibliotheken). Ändert Bring
// etwas, muss dieser Worker angepasst werden – die Rezeptkiste selbst funktioniert weiter.

const BRING = 'https://api.getbring.com/rest'
const BRING_HEADERS = {
  'X-BRING-API-KEY': 'cof4Nc6D8saplXjE3h3HXqHH8m7VU2i1Gs0g85Sp', // fester Schlüssel der Bring-Web-App
  'X-BRING-CLIENT': 'webApp',
  'X-BRING-CLIENT-SOURCE': 'webApp',
  'X-BRING-COUNTRY': 'DE',
}
const MAX_ITEMS = 200

/** Anmeldung bleibt zwischen Anfragen im Speicher (solange Cloudflare die Instanz behält) */
let session = null

export default {
  fetch: (request, env) => handle(request, env),
}

/** fetchImpl nur für Tests austauschbar */
export async function handle(request, env, fetchImpl = fetch) {
  const cors = corsHeaders(request, env)
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (!env.APP_TOKEN) return json({ error: 'Worker nicht fertig eingerichtet: Secret APP_TOKEN fehlt' }, 500)
  if (!sameSecret(request.headers.get('Authorization') ?? '', `Bearer ${env.APP_TOKEN}`)) {
    return json({ error: 'App-Schlüssel falsch' }, 401)
  }

  const reqUrl = new URL(request.url)
  const path = reqUrl.pathname.replace(/\/+$/, '')
  if (request.method === 'GET' && path === '/recipe') return recipeEndpoint(reqUrl.searchParams.get('url'), json, fetchImpl)
  if (request.method === 'GET' && path === '/image') return imageEndpoint(reqUrl.searchParams.get('url'), cors, json, fetchImpl)
  if (request.method === 'POST' && path === '/ai/ocr') return aiOcrEndpoint(request, env, json)
  if (request.method === 'POST' && path === '/ai/recipe') return aiRecipeEndpoint(request, env, json)
  if (request.method === 'POST' && path === '/ai/details') return aiDetailsEndpoint(request, env, json)
  if (request.method === 'POST' && path === '/ai/create') return aiCreateEndpoint(request, env, json)

  if (!env.BRING_EMAIL || !env.BRING_PASSWORD) {
    return json({ error: 'Worker nicht fertig eingerichtet: Secrets BRING_EMAIL, BRING_PASSWORD fehlen' }, 500)
  }
  try {
    if (request.method === 'GET' && path === '/lists') {
      const s = await login(env, fetchImpl)
      const data = await bring(env, fetchImpl, 'GET', `/bringusers/${s.uuid}/lists`)
      return json({
        lists: (data.lists ?? []).map((l) => ({ uuid: l.listUuid, name: l.name })),
        defaultList: s.defaultList,
      })
    }

    if (request.method === 'POST' && path === '/items') {
      const body = await request.json().catch(() => null)
      const list = typeof body?.list === 'string' ? body.list : ''
      const items = Array.isArray(body?.items) ? body.items : null
      if (!/^[\w-]{8,64}$/.test(list) || !items) return json({ error: 'Ungültige Anfrage' }, 400)
      const wanted = items
        .filter((i) => i && typeof i.name === 'string' && i.name.trim())
        .slice(0, MAX_ITEMS)
        .map((i) => ({ name: i.name.trim().slice(0, 100), spec: typeof i.spec === 'string' ? i.spec.trim().slice(0, 100) : '' }))

      // Bring ersetzt die Beschreibung eines Artikels, der schon auf der Liste steht –
      // deshalb die vorhandene Menge lesen und mit der neuen zusammenführen
      const onList = new Map()
      let catalog = EMPTY_CATALOG
      if (wanted.length) {
        catalog = await loadCatalog(env, fetchImpl)
        const current = await bring(env, fetchImpl, 'GET', `/v2/bringlists/${list}`)
        for (const it of purchaseItems(current)) {
          // steht ein Artikel schon doppelt da, den ersten mit ID nehmen
          const key = it.name.toLowerCase()
          if (!onList.get(key)?.uuid) onList.set(key, it)
        }
      }
      const merged = new Map()
      for (const w of wanted) {
        // Namen einem Bring-Artikel zuordnen (dann mit Bild); abgetrennte Zusätze wandern in die Beschreibung
        const { itemId, note } = matchArticle(w.name, catalog)
        const spec = [note, w.spec].filter(Boolean).join(' · ')
        const key = itemId.toLowerCase()
        const prev = merged.get(key) ?? onList.get(key)
        merged.set(key, { name: prev?.name ?? itemId, uuid: prev?.uuid, spec: mergeSpec(prev?.spec ?? '', spec) })
      }
      // Nur eine bekannte ID mitschicken: Eine neue, zufällige ID legt bei Bring einen zweiten Eintrag an,
      // falls der Artikel doch schon auf der Liste steht (z. B. in der Bring-App eingetragen und in der
      // gelesenen Liste ohne ID). Ohne ID ordnet Bring den Eintrag selbst über den Namen zu.
      const changes = [...merged.values()].map((m) => ({
        itemId: m.name,
        spec: m.spec.slice(0, 100),
        uuid: m.uuid ?? null,
        operation: 'TO_PURCHASE',
        accuracy: '0.0',
        altitude: '0.0',
        latitude: '0.0',
        longitude: '0.0',
      }))
      if (changes.length) {
        // alle Einträge in einer Anfrage (Cloudflare erlaubt nur wenige Unteranfragen pro Aufruf)
        await bring(env, fetchImpl, 'PUT', `/v2/bringlists/${list}/items`, { changes, sender: '' })
      }
      return json({ added: wanted.length })
    }

    return json({ error: 'Unbekannter Pfad' }, 404)
  } catch (e) {
    const status = e instanceof BringError ? e.status : 502
    return json({ error: e instanceof BringError ? e.message : 'Bring nicht erreichbar' }, status)
  }
}

class BringError extends Error {
  constructor(message, status = 502) {
    super(message)
    this.status = status
  }
}

async function login(env, fetchImpl, force = false) {
  if (session && !force && session.expires > Date.now()) return session
  const res = await fetchImpl(`${BRING}/v2/bringauth`, {
    method: 'POST',
    headers: { ...BRING_HEADERS, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: env.BRING_EMAIL, password: env.BRING_PASSWORD }),
  })
  if (res.status === 401 || res.status === 404) throw new BringError('Bring-Anmeldung fehlgeschlagen – E-Mail/Passwort im Worker prüfen', 502)
  if (!res.ok) throw new BringError(`Bring-Anmeldung: Fehler ${res.status}`, 502)
  const d = await res.json()
  session = {
    uuid: d.uuid,
    publicUuid: d.publicUuid,
    token: d.access_token,
    defaultList: d.bringListUUID,
    // etwas früher erneuern als nötig
    expires: Date.now() + Math.max(60, (d.expires_in ?? 3600) - 300) * 1000,
  }
  return session
}

async function bring(env, fetchImpl, method, path, body, retried = false) {
  const s = await login(env, fetchImpl)
  const res = await fetchImpl(BRING + path, {
    method,
    headers: {
      ...BRING_HEADERS,
      Authorization: `Bearer ${s.token}`,
      'X-BRING-USER-UUID': s.uuid,
      ...(s.publicUuid ? { 'X-BRING-PUBLIC-USER-UUID': s.publicUuid } : {}),
      ...(body ? { 'Content-Type': 'application/json; charset=UTF-8' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (res.status === 401 && !retried) {
    // Anmeldung abgelaufen: einmal neu anmelden
    session = null
    return bring(env, fetchImpl, method, path, body, true)
  }
  if (res.status === 404) throw new BringError('Bring-Liste nicht gefunden', 404)
  if (!res.ok) throw new BringError(`Bring-Fehler ${res.status}`, 502)
  const text = await res.text()
  return text ? JSON.parse(text) : {}
}

// ---------- Bring-Artikelkatalog ----------
// Bring zeigt Bild und Kategorie nur, wenn der Name genau einem Katalogartikel entspricht.
// Der Katalog ist öffentlich: Schlüssel = interne Artikel-ID, Wert = Anzeigename (z.B. "Peperoni" -> "Paprika").

const EMPTY_CATALOG = { byName: new Map(), names: [] }
let catalogCache = null

async function loadCatalog(env, fetchImpl) {
  if (catalogCache && catalogCache.expires > Date.now()) return catalogCache.catalog
  const locale = env.BRING_LOCALE || 'de-DE'
  let catalog = EMPTY_CATALOG
  let ttl = 5 * 60_000 // Fehler: bald erneut versuchen
  try {
    const res = await fetchImpl(`https://web.getbring.com/locale/articles.${locale}.json`)
    if (res.ok) {
      catalog = buildCatalog(await res.json())
      ttl = 24 * 3600_000
    }
  } catch {
    // ohne Katalog werden die Namen unverändert gesendet
  }
  catalogCache = { catalog, expires: Date.now() + ttl }
  return catalog
}

/** { artikelId: anzeigename } -> Suchindex */
export function buildCatalog(articles) {
  const byName = new Map()
  for (const [id, label] of Object.entries(articles ?? {})) {
    if (typeof label !== 'string') continue
    byName.set(id.toLowerCase(), id)
    byName.set(label.toLowerCase(), id) // Anzeigename hat Vorrang
  }
  // Kandidaten für zusammengesetzte Wörter: einzelne Wörter, keine Kategorien wie "Obst & Gemüse"
  const names = [...byName.keys()].filter((n) => !/[\s&]/.test(n) && n.length >= 2).sort((a, b) => b.length - a.length)
  return { byName, names }
}

/** Einzahl/Mehrzahl-Varianten eines Wortes (Ei -> Eier, Zwiebel -> Zwiebeln, Apfel -> Äpfel) */
function variants(w) {
  // Reihenfolge zählt: "-s" zuletzt, sonst würde aus "Ei" das "Eis"
  const out = [w, w + 'n', w + 'en', w + 'e', w + 'er', w + 'r']
  for (const end of ['en', 'n', 'e', 'er', 's']) if (w.length > end.length + 2 && w.endsWith(end)) out.push(w.slice(0, -end.length))
  // Umlaut-Mehrzahl am letzten a/o/u: Apfel -> Äpfel
  const uml = w.replace(/([aou])(?!.*[aou])/, (v) => ({ a: 'ä', o: 'ö', u: 'ü' })[v])
  if (uml !== w) out.push(uml, uml + 'e', uml + 'n')
  out.push(w + 's')
  return out
}

const lookup = (catalog, phrase) => {
  for (const v of variants(phrase)) {
    const id = catalog.byName.get(v)
    if (id) return id
  }
  return null
}

/** Teile, die bei "Knoblauchzehen" & Co. das Grundwort nur näher beschreiben */
const PORTION_WORDS = /(zehen?|stangen?|stängel|stiele?|zweige?|blätter|blatt|scheiben?)$/

/**
 * Rezeptkiste-Name -> Bring-Artikel.
 * 1. gleicher Name (auch Einzahl/Mehrzahl)  2. Zusatz abtrennen ("Mehl Type 550", "rote Zwiebeln")
 * 3. zusammengesetzte Wörter ("Kirschtomaten" -> Tomaten, "Knoblauchzehen" -> Knoblauch)
 * Zusätze nach einem Komma ("Koriander, frisch") wandern in die Beschreibung.
 * Passt nichts, bleibt der Name unverändert (freier Eintrag).
 */
export function matchArticle(name, catalog) {
  const clean = name.trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  if (!catalog.names.length) return { itemId: clean, note: '' }

  const exact = lookup(catalog, lower)
  if (exact) return { itemId: exact, note: '' }

  const comma = clean.indexOf(',')
  if (comma > 0) {
    const head = matchArticle(clean.slice(0, comma), catalog)
    if (catalog.byName.has(head.itemId.toLowerCase())) {
      return { itemId: head.itemId, note: [head.note, clean.slice(comma + 1).trim()].filter(Boolean).join(', ') }
    }
  }

  // Wortfolgen von vorn oder hinten, längste zuerst
  const words = clean.split(' ')
  for (let len = words.length - 1; len >= 1; len--) {
    for (const [part, rest] of [[words.slice(0, len), words.slice(len)], [words.slice(-len), words.slice(0, -len)]]) {
      const id = lookup(catalog, part.join(' ').toLowerCase())
      if (id) return { itemId: id, note: rest.join(' ') }
    }
  }

  // zusammengesetzte Wörter: Grundwort steht hinten (Kirsch|tomaten), Portionswörter hinten weglassen
  for (const word of words) {
    const w = word.toLowerCase()
    const head = w.replace(PORTION_WORDS, '')
    if (head !== w && head.length >= 3) {
      const id = lookup(catalog, head)
      if (id) return { itemId: id, note: clean }
    }
    for (const v of variants(w)) {
      const hit = catalog.names.find((n) => v.length - n.length >= 3 && v.endsWith(n))
      if (hit) return { itemId: catalog.byName.get(hit), note: clean }
    }
  }
  return { itemId: clean, note: '' }
}

// ---------- Mengen zusammenführen ----------

/** offene Artikel einer Bring-Liste (v2: items.purchase mit itemId; ältere Form: purchase mit name) */
export function purchaseItems(data) {
  const raw = data?.items?.purchase ?? data?.purchase ?? []
  return (Array.isArray(raw) ? raw : [])
    .map((i) => ({ name: String(i?.itemId ?? i?.name ?? '').trim(), spec: String(i?.specification ?? '').trim(), uuid: typeof i?.uuid === 'string' && i.uuid ? i.uuid : undefined }))
    .filter((i) => i.name)
}

const FRACTIONS = { '¼': 0.25, '⅓': 1 / 3, '½': 0.5, '⅔': 2 / 3, '¾': 0.75 }

/** "1,5 kg" | "½ TL" | "1 ½ EL" | "3" -> { n, unit } in Grundeinheit (g, ml); sonst null */
export function parseSpec(s) {
  // Längenbegrenzung: der Ausdruck unten braucht bei langen Texten mit Zeilenumbruch kubische Zeit
  // (Angaben stammen auch aus der Bring-Liste selbst, nicht nur von der Rezeptkiste)
  if (s.length > 100) return null
  const m = s.trim().match(/^(?:(\d+(?:[.,]\d+)?)\s*([¼⅓½⅔¾])?|([¼⅓½⅔¾]))(?:\s+(.+?))?$/)
  if (!m) return null
  let n = (m[1] ? Number(m[1].replace(',', '.')) : 0) + (FRACTIONS[m[2] ?? m[3]] ?? 0)
  let unit = (m[4] ?? '').trim()
  const u = unit.toLowerCase()
  if (u === 'kg') { n *= 1000; unit = 'g' }
  else if (u === 'l') { n *= 1000; unit = 'ml' }
  else if (u === 'g' || u === 'ml') unit = u
  return { n, unit }
}

function formatSpec({ n, unit }) {
  let u = unit
  if (unit === 'g' && n >= 1000) { n /= 1000; u = 'kg' }
  else if (unit === 'ml' && n >= 1000) { n /= 1000; u = 'l' }
  const num = (Math.round(n * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 })
  return u ? `${num} ${u}` : num
}

/** "Kirschtomaten · 200 g" -> ["Kirschtomaten", "200 g"]; ohne Zusatz -> ["", "200 g"] */
function splitNote(s) {
  const i = s.lastIndexOf(' · ')
  return i < 0 ? ['', s] : [s.slice(0, i), s.slice(i + 3)]
}

function addSpecs(a, b) {
  const [noteA, amountA] = splitNote(a)
  const [noteB, amountB] = splitNote(b)
  if (noteA.toLowerCase() !== noteB.toLowerCase()) return null
  const x = parseSpec(amountA)
  const y = parseSpec(amountB)
  if (!x || !y || x.unit.toLowerCase() !== y.unit.toLowerCase()) return null
  const sum = formatSpec({ n: x.n + y.n, unit: x.unit })
  return noteA ? `${noteA} · ${sum}` : sum
}

/**
 * vorhandene + neue Mengenangabe:
 * gleiche Einheit wird addiert ("1 l" + "250 ml" = "1,25 l"), sonst angehängt ("1 Packung + 250 ml").
 * Eine leere neue Angabe lässt die vorhandene stehen.
 */
export function mergeSpec(prev, next) {
  if (!next) return prev
  if (!prev) return next
  const parts = prev.split(' + ')
  for (let i = 0; i < parts.length; i++) {
    const sum = addSpecs(parts[i], next)
    if (sum) {
      parts[i] = sum
      return parts.join(' + ')
    }
  }
  return `${prev} + ${next}`
}

// ---------- Rezept-Import ----------

const MAX_PAGE_BYTES = 5_000_000
const MAX_IMAGE_BYTES = 10_000_000
const MAX_REDIRECTS = 5
const MAX_LD_BLOCKS = 200
const MAX_RESOLVED = 5000
const FETCH_HEADERS = {
  // manche Seiten liefern ohne Browser-Kennung nichts oder nur eine Sperrseite
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
}

/**
 * Fehler beim Abruf. code wertet die App aus (übersetzte Meldung), message ist für Menschen,
 * siteStatus ist der HTTP-Status der Rezeptseite.
 */
class FetchError extends Error {
  constructor(message, status, code, siteStatus) {
    super(message)
    this.status = status
    this.code = code
    this.siteStatus = siteStatus
  }
}

/**
 * nur öffentliche http(s)-Adressen auf Standard-Ports – keine lokalen oder internen Ziele.
 * Auf Cloudflare kommt fetch ohnehin nicht an private Netze; die Prüfung schützt vor allem,
 * wenn der Worker woanders läuft (wrangler dev, eigener Server). DNS-Namen, die auf interne
 * Adressen zeigen, erkennt sie nicht.
 */
export function publicUrl(input) {
  let u
  try {
    u = new URL(String(input ?? ''))
  } catch {
    return null
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (u.username || u.password || u.port) return null
  const h = u.hostname.toLowerCase().replace(/\.+$/, '') // "localhost." = "localhost"
  if (h.startsWith('[')) return null // IPv6-Adressen direkt: für Rezeptseiten nicht nötig
  if (!h.includes('.') || /\.(local|internal|localhost|lan|home|box|intranet|corp|home\.arpa)$/.test(h)) return null
  const ip = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (ip) {
    const [a, b] = [Number(ip[1]), Number(ip[2])]
    const privat = a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0)
    if (privat) return null
  }
  return u
}

/** Weiterleitungen selbst folgen, damit auch deren Ziel geprüft wird */
async function fetchPublic(url, accept, fetchImpl) {
  let target = publicUrl(url)
  if (!target) throw new FetchError('Ungültige Adresse', 400, 'invalid_url')
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res
    try {
      res = await fetchImpl(target.href, { headers: { ...FETCH_HEADERS, Accept: accept }, redirect: 'manual' })
    } catch {
      throw new FetchError('Seite nicht erreichbar', 502, 'unreachable')
    }
    const location = res.headers.get('Location')
    if (res.status >= 300 && res.status < 400 && location) {
      target = publicUrl(new URL(location, target).href)
      if (!target) throw new FetchError('Ungültige Weiterleitung', 400, 'invalid_url')
      continue
    }
    if (!res.ok) throw new FetchError(`Seite antwortet mit Fehler ${res.status}`, 502, 'site_status', res.status)
    return { res, url: target.href }
  }
  throw new FetchError('Zu viele Weiterleitungen', 502, 'redirects')
}

/** Antwort lesen, höchstens max Bytes */
async function readLimited(res, max) {
  const tooLarge = () => new FetchError('Antwort zu groß', 413, 'too_large')
  if (Number(res.headers.get('Content-Length') ?? 0) > max) throw tooLarge()
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer())
    if (buf.byteLength > max) throw tooLarge()
    return buf
  }
  const reader = res.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      throw tooLarge()
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

/** Zeichensatz aus Content-Type oder <meta charset> (ältere deutsche Seiten: ISO-8859-1/windows-1252) */
export function decodeHtml(bytes, contentType = '') {
  const fromHeader = /charset\s*=\s*["']?([\w-]+)/i.exec(contentType)?.[1]
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 4096))
  const fromMeta = /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1]
  for (const label of [fromHeader, fromMeta, 'utf-8']) {
    if (!label) continue
    try {
      return new TextDecoder(label).decode(bytes)
    } catch {
      // unbekannter Zeichensatz: nächsten versuchen
    }
  }
  return new TextDecoder().decode(bytes)
}

/** Bildformat an den ersten Bytes erkennen (manche CDNs liefern "application/octet-stream") */
export function sniffImage(b) {
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x)
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  if (at(4, 0x66, 0x74, 0x79, 0x70) && (at(8, 0x61, 0x76, 0x69, 0x66) || at(8, 0x61, 0x76, 0x69, 0x73))) return 'image/avif'
  return null
}

const errorJson = (json, e, fallback) =>
  e instanceof FetchError
    ? json({ error: e.message, code: e.code, ...(e.siteStatus ? { status: e.siteStatus } : {}) }, e.status)
    : json({ error: fallback, code: 'unreadable' }, 502)

async function recipeEndpoint(url, json, fetchImpl) {
  try {
    const { res, url: finalUrl } = await fetchPublic(url, 'text/html,application/xhtml+xml', fetchImpl)
    const html = decodeHtml(await readLimited(res, MAX_PAGE_BYTES), res.headers.get('Content-Type') ?? '')
    const { recipes, meta } = extractRecipes(html)
    if (!recipes.length) return json({ error: 'Auf der Seite wurde kein Rezept gefunden', code: 'no_recipe', url: finalUrl, meta }, 422)
    return json({ url: finalUrl, recipes, meta })
  } catch (e) {
    return errorJson(json, e, 'Seite nicht lesbar')
  }
}

async function imageEndpoint(url, cors, json, fetchImpl) {
  try {
    const { res } = await fetchPublic(url, 'image/avif,image/webp,image/*', fetchImpl)
    const declared = (res.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase()
    // SVG könnte Skripte enthalten – Rezeptfotos sind ohnehin Rastergrafiken
    const generic = !declared || declared === 'application/octet-stream' || declared === 'binary/octet-stream'
    if (!generic && (!declared.startsWith('image/') || declared.includes('svg'))) throw new FetchError('Kein Bild', 415, 'not_image')
    const body = await readLimited(res, MAX_IMAGE_BYTES)
    const sniffed = sniffImage(body)
    if (!sniffed) throw new FetchError('Kein Bild', 415, 'not_image')
    return new Response(body, { headers: { ...cors, 'Content-Type': sniffed, 'Cache-Control': 'no-store' } })
  } catch (e) {
    return errorJson(json, e, 'Bild nicht lesbar')
  }
}

/** Felder, die für den Import nicht gebraucht werden (Kommentare, Bewertungen …) – hält die Antwort klein */
const DROP_KEYS = new Set(['comment', 'review', 'aggregateRating', 'interactionStatistic', 'video', 'publisher', 'mainEntityOfPage', 'potentialAction', 'breadcrumb'])
/** Felder, unter denen Seiten ein Rezept verschachteln (WebPage.mainEntity, ItemList > ListItem.item …) */
const NEST_KEYS = ['@graph', 'mainEntity', 'hasPart', 'itemListElement', 'item', 'about']

const ENTITIES = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
const decodeEntities = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt|nbsp);/gi, (m, e) => {
    const k = e.toLowerCase()
    if (k[0] !== '#') return ENTITIES[k]
    const n = k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)
    return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
  })

function metaContent(html, name) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase()
    if (key !== name) continue
    const c = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i)
    const v = (c?.[1] ?? c?.[2])?.trim()
    if (v) return decodeEntities(v)
  }
  return undefined
}

const isRecipe = (n) => {
  const t = n?.['@type']
  return (Array.isArray(t) ? t : [t]).some((x) => String(x ?? '').toLowerCase() === 'recipe')
}

/**
 * Inhalte aller <script type="application/ld+json">-Blöcke. Mit indexOf statt einem Ausdruck
 * über das ganze Dokument: Seiten ohne schließendes </script> kosten so nur linear Zeit.
 */
export function ldJsonBlocks(html) {
  const out = []
  const lower = html.toLowerCase()
  let from = 0
  while (out.length < MAX_LD_BLOCKS) {
    const open = lower.indexOf('<script', from)
    if (open < 0) break
    const tagEnd = lower.indexOf('>', open)
    if (tagEnd < 0) break
    const close = lower.indexOf('</script', tagEnd)
    if (close < 0) break
    if (/type\s*=\s*["']?application\/ld\+json/.test(lower.slice(open, tagEnd))) out.push(html.slice(tagEnd + 1, close))
    from = close + 8
  }
  return out
}

/** JSON.parse mit zweitem Versuch: rohe Zeilenumbrüche/Tabs in Texten (kommt auf WordPress-Seiten vor) */
function parseLd(text) {
  const s = text.trim().replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '')
  try {
    return JSON.parse(s)
  } catch {
    try {
      return JSON.parse(s.replace(/[\u0000-\u001f]+/g, ' '))
    } catch {
      return undefined
    }
  }
}

/**
 * Rezeptdaten aus dem HTML einer Seite: alle JSON-LD-Blöcke lesen, Recipe-Knoten finden
 * (auch in @graph, Listen und verschachtelt) und Verweise ({"@id": …}) auf andere Knoten
 * auflösen – Chefkoch z. B. verweist so auf Bild und Autor.
 */
export function extractRecipes(html) {
  const nodes = []
  for (const block of ldJsonBlocks(html)) {
    const data = parseLd(block)
    const walk = (d, depth) => {
      if (!d || typeof d !== 'object' || depth > 6 || nodes.length >= 2000) return
      if (Array.isArray(d)) return d.forEach((x) => walk(x, depth + 1))
      nodes.push(d)
      for (const k of NEST_KEYS) if (d[k] && typeof d[k] === 'object') walk(d[k], depth + 1)
    }
    walk(data, 0)
  }
  const byId = new Map(nodes.filter((n) => typeof n['@id'] === 'string').map((n) => [n['@id'], n]))
  // Obergrenze für kopierte Werte: verschachtelte Verweise könnten sich sonst vervielfachen
  let budget = MAX_RESOLVED
  const resolve = (v, depth, seen) => {
    if (--budget < 0) return undefined
    if (Array.isArray(v)) return v.map((x) => resolve(x, depth, seen))
    if (!v || typeof v !== 'object') return v
    const id = v['@id']
    if (typeof id === 'string' && Object.keys(v).length === 1 && byId.has(id)) {
      if (seen.has(id) || depth > 3) return {}
      return resolve(byId.get(id), depth + 1, new Set([...seen, id]))
    }
    const out = {}
    for (const [k, x] of Object.entries(v)) if (!DROP_KEYS.has(k)) out[k] = resolve(x, depth, seen)
    return out
  }
  const recipes = [...new Set(nodes.filter(isRecipe))].slice(0, 5).map((r) => resolve(r, 0, new Set([r['@id']])))
  const title = metaContent(html, 'og:title') ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim()
  return {
    recipes,
    meta: {
      title: title ? decodeEntities(title) : undefined,
      image: metaContent(html, 'og:image'),
      siteName: metaContent(html, 'og:site_name'),
    },
  }
}

// ---------- Rezept aus Foto oder Text (Workers AI) ----------

// Mistral Small 3.1: liest Bilder, kann gut Deutsch, Apache-Lizenz. (Die Llama-Bildmodelle
// schließen Nutzer in der EU per Lizenz aus.) Mit AI_MODEL lässt sich ein anderes Modell wählen.
const AI_MODEL = '@cf/mistralai/mistral-small-3.1-24b-instruct'
const MAX_AI_IMAGE_CHARS = 6_000_000 // Data-URL; die App schickt verkleinerte JPEGs (meist < 1 MB)
const MAX_AI_TEXT = 20_000

const OCR_PROMPT = `Du bist eine Texterkennung für Rezepte. Schreib den gesamten Text auf dem Bild wortgetreu ab – gedruckt oder handschriftlich.
- Behalte Zeilenumbrüche, Aufzählungen und die Reihenfolge bei. Bei mehreren Spalten erst die linke, dann die rechte.
- Nichts übersetzen, nichts zusammenfassen, nichts ergänzen und keine Erklärungen oder Kommentare.
- Unleserliche Stellen als [?] markieren.
- Ist auf dem Bild kein Text, antworte mit einer leeren Antwort.`

const RECIPE_PROMPT = `Du wandelst Rezepttexte in JSON um. Der Text kann aus einer Texterkennung stammen und Lesefehler, Seitenzahlen oder fremde Textteile enthalten.
Regeln:
- Übernimm nur, was im Text steht. Erfinde keine Zutaten, Mengen, Zeiten oder Schritte.
- Behalte die Sprache des Rezepts bei. Offensichtliche Lesefehler darfst du korrigieren (z. B. "2O0 g" → "200 g").
- name: der Titel des Rezepts. description: ein kurzer einleitender Satz, nur wenn im Text vorhanden.
- ingredients: Abschnitte mit Überschrift (z. B. "Teig", "Füllung"); ohne Abschnitte genau einer mit leerem title. Jede Zutat eine Zeile wie im Rezept: Menge, Einheit, Name, Zusatz – z. B. "200 g Mehl", "2 Eier", "1 Prise Salz", "Salz n. B.", "500 g Kartoffeln, mehligkochend".
- steps: Abschnitte wie bei den Zutaten; jeder Arbeitsschritt ein eigener Eintrag, ohne Nummerierung. Fließtext an sinnvollen Stellen in Schritte teilen.
- servings: Anzahl Portionen oder Stück als Zahl, servingsUnit z. B. "Portionen" oder "Stück" – nur wenn im Text angegeben.
- time_min: Gesamtzeit in Minuten – nur wenn im Text angegeben.
Antworte ausschließlich mit JSON.`

const SECTIONS = (key) => ({
  type: 'array',
  items: {
    type: 'object',
    properties: { title: { type: 'string' }, [key]: { type: 'array', items: { type: 'string' } } },
    required: ['title', key],
  },
})
const RECIPE_SCHEMA = {
  type: 'object',
  properties: {
    name: { type: 'string' },
    description: { type: 'string' },
    servings: { type: 'number' },
    servingsUnit: { type: 'string' },
    time_min: { type: 'number' },
    ingredients: SECTIONS('items'),
    steps: SECTIONS('steps'),
  },
  required: ['name', 'ingredients', 'steps'],
}

class AiError extends Error {
  constructor(message, code, status) {
    super(message)
    this.code = code
    this.status = status
  }
}

async function runAi(env, input) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new AiError('Worker nicht fertig eingerichtet: Workers-AI-Bindung „AI“ fehlt', 'ai_missing', 501)
  }
  try {
    return await env.AI.run(env.AI_MODEL || AI_MODEL, input)
  } catch (e) {
    const msg = String(e?.message ?? e)
    // Gratis-Kontingent aufgebraucht (Fehler 4006 von Workers AI)
    if (/4006|daily free allocation|neurons/i.test(msg)) throw new AiError('Tageskontingent der KI aufgebraucht', 'ai_quota', 429)
    throw new AiError(`KI-Fehler: ${msg.slice(0, 200)}`, 'ai_error', 502)
  }
}

const aiErrorJson = (json, e) =>
  e instanceof AiError ? json({ error: e.message, code: e.code }, e.status) : json({ error: 'KI nicht erreichbar', code: 'ai_error' }, 502)

/** Antwort des Modells: Text (bei JSON-Vorgabe manchmal schon ein Objekt) */
const responseOf = (out) => out?.response ?? out?.result?.response ?? ''

/** JSON aus der Modellantwort holen – auch mit ```json-Zaun oder Text drumherum */
export function parseModelJson(r) {
  if (r && typeof r === 'object') return r
  const s = String(r ?? '')
  const from = s.indexOf('{')
  const to = s.lastIndexOf('}')
  if (from < 0 || to <= from) return null
  try {
    const v = JSON.parse(s.slice(from, to + 1))
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

async function aiOcrEndpoint(request, env, json) {
  const body = await request.json().catch(() => null)
  const image = typeof body?.image === 'string' ? body.image : ''
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return json({ error: 'Kein Bild', code: 'not_image' }, 400)
  if (image.length > MAX_AI_IMAGE_CHARS) return json({ error: 'Bild zu groß', code: 'too_large' }, 413)
  try {
    const out = await runAi(env, {
      messages: [
        { role: 'system', content: OCR_PROMPT },
        { role: 'user', content: [{ type: 'text', text: 'Schreib den Text auf diesem Bild ab.' }, { type: 'image_url', image_url: { url: image } }] },
      ],
      max_tokens: 4096,
      temperature: 0,
    })
    const text = String(responseOf(out)).replace(/^```\w*\n?|\n?```$/g, '').trim()
    return json({ text })
  } catch (e) {
    return aiErrorJson(json, e)
  }
}

async function aiRecipeEndpoint(request, env, json) {
  const body = await request.json().catch(() => null)
  const text = typeof body?.text === 'string' ? body.text.trim() : ''
  if (!text) return json({ error: 'Kein Text', code: 'no_text' }, 400)
  if (text.length > MAX_AI_TEXT) return json({ error: 'Text zu lang', code: 'too_large' }, 413)
  try {
    const out = await runAi(env, {
      messages: [
        { role: 'system', content: RECIPE_PROMPT },
        { role: 'user', content: text },
      ],
      guided_json: RECIPE_SCHEMA,
      max_tokens: 4096,
      temperature: 0.1,
    })
    const recipe = parseModelJson(responseOf(out))
    if (!recipe) return json({ error: 'Antwort der KI nicht lesbar', code: 'ai_bad_output' }, 502)
    return json({ recipe })
  } catch (e) {
    return aiErrorJson(json, e)
  }
}

// ---------- Rezept mit KI erstellen oder anpassen ----------
// Ohne recipe: aus einem Wunsch („schnelles Curry für 4, ohne Kokos“) ein neues Rezept schreiben.
// Mit recipe (Rezepttext aus der App): dieses Rezept nach dem Wunsch umschreiben.

const MAX_WISH = 1000

const RECIPE_RULES = `- Metrische Einheiten (g, kg, ml, l), sonst EL, TL, Prise, Stück, Bund, Dose.
- name: kurzer Titel. description: ein einladender Satz.
- ingredients: Abschnitte mit Überschrift (z. B. "Teig", "Füllung"); ohne Abschnitte genau einer mit leerem title. Jede Zutat eine Zeile: Menge, Einheit, Name, Zusatz – z. B. "200 g Mehl", "2 Eier", "1 Prise Salz", "Salz n. B.", "500 g Kartoffeln, mehligkochend".
- steps: Abschnitte wie bei den Zutaten; jeder Arbeitsschritt ein eigener Eintrag ohne Nummerierung, mit Temperaturen und Garzeiten.
- servings: Anzahl Portionen oder Stück als Zahl, servingsUnit z. B. "Portionen" oder "Stück". time_min: Gesamtzeit in Minuten.
- changes: ein bis zwei kurze Sätze, was du gemacht bzw. geändert hast.
Antworte ausschließlich mit JSON.`

const CREATE_PROMPT = `Du bist eine erfahrene Köchin und schreibst Rezepte für den Familienalltag.
Schreib ein vollständiges, gut nachkochbares Rezept nach dem Wunsch. Halte dich an alle Vorgaben (Zutaten, Ernährungsform, Zeit, Portionen, Geräte).
Realistische Mengen und Garzeiten, gängige Zutaten aus dem Supermarkt. Ohne Angabe: 4 Portionen.
Regeln:
- Schreib in der Sprache des Wunsches (meist Deutsch).
${RECIPE_RULES}`

const ADAPT_PROMPT = `Du passt ein bestehendes Rezept an einen Wunsch an (z. B. vegetarisch, für 2 Personen, ohne Backofen, glutenfrei).
Gib das vollständige angepasste Rezept zurück.
- Ändere nur, was der Wunsch erfordert. Alle anderen Zutaten, Mengen, Abschnitte und Schritte übernimmst du wörtlich.
- Ersetzte Zutaten in passender Menge; Schritte, die sie betreffen, anpassen (Garzeiten, Reihenfolge).
- Bei anderer Portionszahl alle Mengen umrechnen und sinnvoll runden; servings anpassen.
- Den Titel nur ändern, wenn er sonst nicht mehr stimmt (z. B. "Vegetarische Lasagne").
Regeln:
- Behalte die Sprache des Rezepts bei, auch wenn der Wunsch in einer anderen Sprache ist.
${RECIPE_RULES}`

const CREATE_SCHEMA = {
  ...RECIPE_SCHEMA,
  properties: { ...RECIPE_SCHEMA.properties, changes: { type: 'string' } },
}

/** Anfrage der App -> Nachrichten fürs Modell; null bei ungültiger Anfrage */
export function createMessages(body) {
  const wish = typeof body?.wish === 'string' ? body.wish.trim() : ''
  if (!wish || wish.length > MAX_WISH) return null
  const recipe = typeof body?.recipe === 'string' ? body.recipe.trim() : ''
  if (recipe.length > MAX_AI_TEXT) return null
  return recipe
    ? [
        { role: 'system', content: ADAPT_PROMPT },
        { role: 'user', content: `Rezept:\n${recipe}\n\nWunsch: ${wish}` },
      ]
    : [
        { role: 'system', content: CREATE_PROMPT },
        { role: 'user', content: `Wunsch: ${wish}` },
      ]
}

async function aiCreateEndpoint(request, env, json) {
  const body = await request.json().catch(() => null)
  const messages = createMessages(body)
  if (!messages) {
    const tooLong = typeof body?.wish === 'string' && body.wish.length > MAX_WISH
      || typeof body?.recipe === 'string' && body.recipe.length > MAX_AI_TEXT
    return tooLong ? json({ error: 'Text zu lang', code: 'too_large' }, 413) : json({ error: 'Kein Wunsch', code: 'no_text' }, 400)
  }
  try {
    const out = await runAi(env, {
      messages,
      guided_json: CREATE_SCHEMA,
      max_tokens: 4096,
      // neu erfinden darf etwas freier sein, anpassen soll nah am Original bleiben
      temperature: typeof body.recipe === 'string' && body.recipe.trim() ? 0.2 : 0.6,
    })
    const recipe = parseModelJson(responseOf(out))
    if (!recipe) return json({ error: 'Antwort der KI nicht lesbar', code: 'ai_bad_output' }, 502)
    return json({ recipe })
  } catch (e) {
    return aiErrorJson(json, e)
  }
}

// ---------- Fehlende Angaben vorschlagen ----------
// Die App schickt das Rezept und pro Zutat eine Auswahl passender Lebensmittel aus der Schweizer
// Nährwertdatenbank. Die KI wählt pro Zutat eines davon und schätzt das Gewicht; die Nährwerte
// rechnet die App selbst aus der Tabelle. Dazu schätzt die KI Schwierigkeit, Zeit, Kategorie,
// Stichwörter, Ernährungsformen und Allergene.

const DIETS = ['vegan', 'vegetarian', 'pescetarian', 'gluten-free', 'lactose-free', 'sugar-free', 'low-carb']
const ALLERGENS = ['gluten', 'crustaceans', 'egg', 'fish', 'peanuts', 'soy', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs']
const MAX_DETAIL_INGREDIENTS = 80
const MAX_DETAIL_CANDIDATES = 10
const MAX_DETAIL_STEPS = 60

const DETAILS_PROMPT = `Du ergänzt Angaben zu einem Rezept. Antworte ausschließlich mit JSON.
- difficulty: 1 = sehr leicht, 2 = leicht, 3 = mittel, 4 = schwer – nach Arbeitsschritten, Techniken und Aufwand.
- time_min: geschätzte Gesamtzeit in Minuten (Vorbereitung und Garen/Backen laut Zubereitung).
- category: die passendste der vorhandenen Kategorien, sonst "".
- tags: bis zu 5 kurze deutsche Stichwörter (z. B. Küche, Anlass, Hauptzutat, Art des Gerichts), groß geschrieben.
- diet: nur sicher zutreffende aus ${DIETS.join(', ')}. Ein veganes Rezept bekommt vegan und vegetarian.
- allergens: alle der 14 Hauptallergene, die in einer Zutat stecken – auch versteckt (gluten in Mehl, Nudeln, Brot, Paniermehl; milk in Butter, Sahne, Käse, Joghurt; egg in Eiernudeln, Mayonnaise; celery in Brühe; sulphites in Wein, Trockenobst; mustard in Senf; soy in Sojasauce; nuts in Mandeln, Haselnüssen, Walnüssen). Im Zweifel aufnehmen. Codes: ${ALLERGENS.join(', ')}.
- ingredients: für jede Zutat (i = ihre Nummer) food = die ID aus IHRER Auswahl, die am besten passt (meist der Rohzustand, außer die Zutat ist ausdrücklich gekocht, aus der Dose oder getrocknet), 0 wenn keine passt; grams = Gewicht der angegebenen Menge in Gramm, essbarer Anteil (z. B. 1 Zwiebel ≈ 80, 1 Ei ≈ 55, 1 Knoblauchzehe ≈ 4, 1 EL Öl ≈ 10, 1 EL Mehl ≈ 10, 1 TL Zucker ≈ 5, 1 Prise ≈ 0.5, 1 Bund Petersilie ≈ 30, 1 Dose Tomaten ≈ 400, 1 Becher Sahne ≈ 200). Ohne Mengenangabe („n. B.“): übliche Menge für das ganze Rezept. Wasser: grams 0.`

const DETAILS_SCHEMA = {
  type: 'object',
  properties: {
    difficulty: { type: 'integer', minimum: 1, maximum: 4 },
    time_min: { type: 'number' },
    category: { type: 'string' },
    tags: { type: 'array', items: { type: 'string' } },
    diet: { type: 'array', items: { type: 'string', enum: DIETS } },
    allergens: { type: 'array', items: { type: 'string', enum: ALLERGENS } },
    ingredients: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, food: { type: 'integer' }, grams: { type: 'number' } },
        required: ['i', 'food', 'grams'],
      },
    },
  },
  required: ['difficulty', 'time_min', 'category', 'tags', 'diet', 'allergens', 'ingredients'],
}

const clip = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** Anfrage der App -> Text für das Modell; null bei ungültiger Anfrage */
export function detailsPrompt(body) {
  if (!body || typeof body !== 'object') return null
  const name = clip(body.name, 200)
  // Leere Zeilen nicht herausfiltern: Die App ordnet die Antwort über die Nummer zu
  const ingredients = (Array.isArray(body.ingredients) ? body.ingredients : []).slice(0, MAX_DETAIL_INGREDIENTS)
    .map((x) => ({
      line: clip(x?.line, 200) || '(leer)',
      candidates: (Array.isArray(x?.candidates) ? x.candidates : []).slice(0, MAX_DETAIL_CANDIDATES)
        .filter((c) => Array.isArray(c) && Number.isInteger(c[0]) && typeof c[1] === 'string')
        .map((c) => `${c[0]}: ${clip(c[1], 120)}`),
    }))
  const steps = (Array.isArray(body.steps) ? body.steps : []).slice(0, MAX_DETAIL_STEPS).map((s) => clip(s, 1000)).filter(Boolean)
  if (!name && !ingredients.some((x) => x.line !== '(leer)') && !steps.length) return null
  const categories = (Array.isArray(body.categories) ? body.categories : []).slice(0, 50).map((c) => clip(c, 60)).filter(Boolean)
  return [
    `Rezept: ${name || '(ohne Namen)'}`,
    body.servings ? `Menge: ${clip(body.servings, 60)}` : '',
    body.description ? `Beschreibung: ${clip(body.description, 1000)}` : '',
    `Vorhandene Kategorien: ${categories.length ? categories.join(', ') : '(keine)'}`,
    '',
    'Zutaten (Nummer. Zeile – Auswahl „ID: Lebensmittel“):',
    ...ingredients.map((x, i) => `${i + 1}. ${x.line}\n   ${x.candidates.length ? x.candidates.join('; ') : '(keine Auswahl)'}`),
    '',
    'Zubereitung:',
    ...steps.map((s, i) => `${i + 1}. ${s}`),
  ].filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n')
}

async function aiDetailsEndpoint(request, env, json) {
  const body = await request.json().catch(() => null)
  const prompt = detailsPrompt(body)
  if (!prompt) return json({ error: 'Kein Rezept', code: 'no_text' }, 400)
  if (prompt.length > MAX_AI_TEXT * 2) return json({ error: 'Rezept zu lang', code: 'too_large' }, 413)
  try {
    const out = await runAi(env, {
      messages: [
        { role: 'system', content: DETAILS_PROMPT },
        { role: 'user', content: prompt },
      ],
      guided_json: DETAILS_SCHEMA,
      max_tokens: 4096,
      temperature: 0.1,
    })
    const details = parseModelJson(responseOf(out))
    if (!details) return json({ error: 'Antwort der KI nicht lesbar', code: 'ai_bad_output' }, 502)
    return json({ details })
  } catch (e) {
    return aiErrorJson(json, e)
  }
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') ?? ''
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const ok = allowed.includes('*') || allowed.includes(origin)
  return {
    ...(ok && origin ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  }
}

/** Vergleich ohne früh abzubrechen (verrät nicht, wie viele Zeichen stimmen) */
function sameSecret(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

/** nur für Tests */
export function _resetSession() {
  session = null
  catalogCache = null
}
