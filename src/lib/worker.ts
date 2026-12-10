// Anfragen an den eigenen Worker (bring-proxy/worker.js): Rezept-Import, KI und Bilder über workerFetch/workerJson,
// Bring! mit eigenen Fehlermeldungen in bring.ts. Gemeinsam ist der Transport: App-Schlüssel, nie aus dem Cache.
import type { BringLink } from './bring.ts'
import { t } from './i18n.ts'

/** Fehler beim Import oder bei der KI – mit verständlicher, übersetzter Meldung */
export class ImportError extends Error {}

/** Fehlerantwort des Workers */
export interface WorkerErrorData {
  error?: string
  code?: string
  /** Status der abgerufenen Seite (code: site_status) */
  status?: number
}

/** wie ein Aufrufer Fehler meldet: Worker nicht erreichbar bzw. Antwort mit Fehlerstatus */
export interface WorkerErrors {
  unreachable: () => Error
  failed: (httpStatus: number, data: WorkerErrorData) => Error
}

/** Antwort als JSON; unlesbar -> leeres Objekt (die Aufrufer prüfen jedes Feld selbst) */
export const readJson = async <T>(res: Response): Promise<T> => (await res.json().catch(() => ({}))) as T

/**
 * Anfrage an den Worker; mit body als POST mit JSON. Ein Abbruch über signal kommt unverändert durch,
 * alle anderen Fehler als die Fehler aus errors.
 */
export async function workerRequest(link: BringLink, path: string, errors: WorkerErrors, signal?: AbortSignal, body?: unknown): Promise<Response> {
  let res: Response
  try {
    res = await fetch(link.url + path, {
      cache: 'no-store',
      signal,
      ...(body === undefined
        ? { headers: { Authorization: `Bearer ${link.token}` } }
        : { method: 'POST', headers: { Authorization: `Bearer ${link.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (e) {
    if (signal?.aborted) throw e
    throw errors.unreachable()
  }
  if (res.ok) return res
  throw errors.failed(res.status, await readJson<WorkerErrorData>(res))
}

// ---------- Import und KI ----------

/** Fehler des Workers ({ error, code, status }) -> verständliche, übersetzte Meldung */
export function workerErrorMessage(httpStatus: number, data: WorkerErrorData): string {
  const m = t().importRecipe
  if (httpStatus === 401) return t().bring.wrongToken
  // ein Worker ohne Import-Endpunkte antwortet mit 404 „Unbekannter Pfad“
  if (httpStatus === 404 && !data.code) return m.workerOutdated
  switch (data.code) {
    case 'invalid_url': return m.invalidUrl
    case 'no_recipe': return m.noRecipe
    case 'unreachable': return m.siteUnreachable
    case 'site_status': return m.siteStatus(data.status ?? 0)
    case 'too_large': return m.tooLarge
    case 'not_image': return t().imageSearch.notImage
    case 'redirects': return m.tooManyRedirects
    case 'ai_missing': return t().aiImport.aiMissing
    case 'ai_quota': return t().aiImport.quota
    case 'ai_bad_output': return t().aiImport.badOutput
    case 'ai_error': return t().aiImport.aiError
  }
  if (httpStatus === 422) return m.noRecipe
  if (httpStatus === 400) return m.invalidUrl
  return data.error ? m.siteError(data.error) : t().bring.workerError(httpStatus)
}

const IMPORT_ERRORS: WorkerErrors = {
  unreachable: () => new ImportError(t().importRecipe.unreachable),
  failed: (httpStatus, data) => new ImportError(workerErrorMessage(httpStatus, data)),
}

/** Anfrage für Import und KI; mit body als POST mit JSON. Fehler kommen als ImportError mit verständlicher Meldung. */
export const workerFetch = (link: BringLink, path: string, signal?: AbortSignal, body?: unknown) =>
  workerRequest(link, path, IMPORT_ERRORS, signal, body)

/** wie workerFetch, liefert die Antwort als JSON */
export const workerJson = async <T>(link: BringLink, path: string, signal?: AbortSignal, body?: unknown) =>
  readJson<T>(await workerFetch(link, path, signal, body))

/** Fehlermeldung für die Oberfläche: die eines ImportError, sonst fallback mit dem Fehlertext */
export const workerErrorText = (e: unknown, fallback: (detail: string) => string) =>
  e instanceof ImportError ? e.message : fallback(String(e))
