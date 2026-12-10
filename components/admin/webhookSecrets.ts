/**
 * What looks like a credential in a webhook's log, hidden (Admin › Webhooks):
 * the delivery sheet's request and answer, and every error line, the card's
 * and the waiting and failed list's. The server hides them first, once, for
 * every reader (business/Hooks MaskSecrets: JSON at any depth, URLs, headers,
 * multipart, PEM, the signing secret's encodings), after cutting a log's
 * bodies to what the reader may read (business/Webhook/reach.go shownTo);
 * this is a second layer over what it answers. Pure, and a module of its
 * own, so the card and the list's chunk share it without the list's calls
 * (webhookDeliveries.ts).
 */

/** What a hidden value reads as. */
export const MASK = "••••••••"

/**
 * A key whose value is a credential: a secret, a token, a password, an API or
 * access key, a signature, a cookie or session, an authorization. Read with
 * its separators gone, so api_key, X-Api-Key and apiKey are one key; author
 * and token_count are not credentials (a count is a number, which stays).
 */
const SECRET_KEY = /(secret|token|passw(or)?d|pwd|apikey|accesskey|privatekey|authorization|signature|cookie|session(id)?$|credential|bearer)/

export const isSecretKey = (key: string) => SECRET_KEY.test(key.toLowerCase().replace(/[^a-z0-9]/g, ""))

/** Every string under a credential's key, hidden; numbers and the rest stay. */
function maskValue(v: unknown, under: boolean): unknown {
  if (typeof v === "string") return under && v !== "" ? MASK : v
  if (Array.isArray(v)) return v.map((x) => maskValue(x, under))
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, x] of Object.entries(v)) out[k] = maskValue(x, under || isSecretKey(k))
    return out
  }
  return v
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * A logged body to show: pretty JSON when it is JSON, with every value that
 * looks like a credential hidden, and how many were. A body that isn't JSON
 * (an HTML error page, a cut-off answer: the server keeps 2 KB of one) is
 * read as text: `"key": "value"`, `key=value` and `Key: value` under a
 * credential's key, and a Bearer token, are hidden. Any of `known` (the
 * webhook's own signing secret, if the far end echoes it) is hidden wherever
 * it appears. Copy copies what this answers, never what it hid. hidden counts
 * every value shown hidden, the server's among them. Pure.
 */
export function maskSecrets(raw: string | undefined, known: Array<string | undefined> = []): { text: string; hidden: number } {
  if (!raw) return { text: "", hidden: 0 }
  let text: string
  try {
    text = JSON.stringify(maskValue(JSON.parse(raw), false), null, 2)
  } catch {
    // The value after a credential's key, hidden: `before` is all up to it,
    // `after` what closes it (a JSON string's quote).
    const keyed = (whole: string, k: string, before: string, after = "") => (isSecretKey(k) ? `${before}${MASK}${after}` : whole)
    text = raw
      .replace(/("([^"\\]{1,64})"\s*:\s*")(?:[^"\\]|\\.)+"/g, (whole, before: string, k: string) => keyed(whole, k, before, '"'))
      .replace(/((?:^|[?&\s;,])([A-Za-z0-9_.-]{1,64})\s*=\s*)[^&\s;,"?]+/g, (whole, before: string, k: string) => keyed(whole, k, before))
      .replace(/((?:^|\n)([A-Za-z0-9-]{1,64}):[ \t]*)[^\n]+/g, (whole, before: string, k: string) => keyed(whole, k, before))
      .replace(/\bBearer\s+(?!•)[A-Za-z0-9._~+/-]+=*/g, `Bearer ${MASK}`)
  }
  for (const k of known) {
    if (!k || k.length < 6) continue
    const re = new RegExp(escapeRe(k), "g")
    text = text.replace(re, MASK)
  }
  return { text, hidden: text.split(MASK).length - 1 }
}
