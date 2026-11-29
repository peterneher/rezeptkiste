// Rezeptkiste → Bring!  Kleiner Vermittler (Cloudflare Worker).
//
// Die Bring-Server erlauben keine Anfragen direkt aus dem Browser. Dieser Worker meldet sich
// mit EINEM Bring-Konto an (Zugangsdaten als Cloudflare-Secrets) und trägt Einträge in eine
// Liste dieses Kontos ein. Die Rezeptkiste kennt nur die Adresse des Workers und APP_TOKEN.
//
// Endpunkte (alle mit "Authorization: Bearer <APP_TOKEN>"):
//   GET  /lists   -> { lists: [{ uuid, name }], defaultList }
//   POST /items   <- { list, items: [{ name, spec? }] }   -> { added }
//
// Beim Eintragen werden die Namen dem öffentlichen Bring-Artikelkatalog zugeordnet (dann mit Bild)
// und Mengen mit denen zusammengeführt, die schon auf der Bring-Liste stehen.
//
// Secrets:   BRING_EMAIL, BRING_PASSWORD, APP_TOKEN
// Variable:  ALLOWED_ORIGINS  (Komma-getrennt, z.B. "https://peterneher.github.io"; "*" = alle)
//            BRING_LOCALE     (optional, Sprache des Artikelkatalogs, Standard "de-DE"; z.B. "de-CH", "de-AT")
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
  if (!env.APP_TOKEN || !env.BRING_EMAIL || !env.BRING_PASSWORD) {
    return json({ error: 'Worker nicht fertig eingerichtet: Secrets APP_TOKEN, BRING_EMAIL, BRING_PASSWORD fehlen' }, 500)
  }
  if (!sameSecret(request.headers.get('Authorization') ?? '', `Bearer ${env.APP_TOKEN}`)) {
    return json({ error: 'App-Schlüssel falsch' }, 401)
  }

  const path = new URL(request.url).pathname.replace(/\/+$/, '')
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
        for (const it of purchaseItems(current)) onList.set(it.name.toLowerCase(), it)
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
      const changes = [...merged.values()].map((m) => ({
        itemId: m.name,
        spec: m.spec.slice(0, 100),
        uuid: m.uuid ?? crypto.randomUUID(),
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
 * Passt nichts, bleibt der Name unverändert (freier Eintrag).
 */
export function matchArticle(name, catalog) {
  const clean = name.trim().replace(/\s+/g, ' ')
  const lower = clean.toLowerCase()
  if (!catalog.names.length) return { itemId: clean, note: '' }

  const exact = lookup(catalog, lower)
  if (exact) return { itemId: exact, note: '' }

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
    .map((i) => ({ name: String(i?.itemId ?? i?.name ?? '').trim(), spec: String(i?.specification ?? '').trim(), uuid: i?.uuid }))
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
