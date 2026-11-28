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
// Secrets:   BRING_EMAIL, BRING_PASSWORD, APP_TOKEN
// Variable:  ALLOWED_ORIGINS  (Komma-getrennt, z.B. "https://peterneher.github.io"; "*" = alle)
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
      const changes = items
        .filter((i) => i && typeof i.name === 'string' && i.name.trim())
        .slice(0, MAX_ITEMS)
        .map((i) => ({
          itemId: i.name.trim().slice(0, 100),
          spec: typeof i.spec === 'string' ? i.spec.trim().slice(0, 100) : '',
          uuid: crypto.randomUUID(),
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
      return json({ added: changes.length })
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
}
