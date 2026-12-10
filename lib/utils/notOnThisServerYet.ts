/**
 * An older server's bare 404 or 405, read once for every screen that meets it.
 *
 * Its own module, kept off apiError.ts: every route's first load reaches apiError (usePost reads
 * it), and only screens that load later ask this, so it costs no route's first load
 * (app/firstLoad.test.ts). It imports nothing from lib/http either, so a lazy panel that may not
 * reach the shared core (boardAIPanelChunk.test.ts) can import it too. The status comes from the
 * caller's own apiErrorStatus (imported, or handed in by the page), never read a second time here.
 */

import { saysWhy } from "./errorToast"

/**
 * An older server without this route answers a bare 404 or 405 (no words of its own): the feature
 * isn't on this server yet, which reads as one calm line, never an alert. A 404 that carries the
 * server's own reason (another board's version, a deleted item) keeps those words: undefined here.
 *
 * @param status the answer's status, as apiErrorStatus reads it (0 when nothing answered)
 * @param error the value from a catch block, for the server's own words
 * @param what the feature, as a sentence's subject ("Write this up", "Previewing a version")
 */
export function notOnThisServerYet(status: number, error: unknown, what: string): string | undefined {
  if (status !== 404 && status !== 405) return undefined
  // chi's own answer is text ("404 page not found") or nothing; a handler's is the JSON envelope.
  const data = (error as { response?: { data?: unknown } } | null | undefined)?.response?.data
  const msg = typeof data === "object" && data !== null ? (data as { msg?: unknown }).msg : undefined
  return typeof msg === "string" && saysWhy(msg, status) ? undefined : `${what} isn't available on this server yet.`
}
