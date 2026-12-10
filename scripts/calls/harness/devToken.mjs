// The one signer for LiveKit's --dev server (zoom-10): the join harness
// (livekit.mjs, join.mjs) and the recording-layout e2e spec both sign with it.
// Playwright loads it through its own transform into CommonJS, as it loads
// scripts/fluidity's fakes, so it holds plain imports and exports only: no
// import.meta. A transformed file that still holds import.meta is loaded as an
// ES module and fails ("exports is not defined"), and with it every spec.
import { createHmac } from "node:crypto"

/** The keys a --dev server takes, which it prints for anyone: no secret of ours. */
const DEV_KEY = "devkey"
const DEV_SECRET = "secret"

/**
 * A LiveKit access token signed with the --dev server's key.
 * @param {string} identity
 * @param {Record<string, unknown>} video the token's video grant
 * @param {{ name?: string, attributes?: Record<string, string>, key?: string, secret?: string, ttlS?: number }} [options]
 * @returns {string}
 */
export function devToken(identity, video, { name, attributes, key = DEV_KEY, secret = DEV_SECRET, ttlS = 600 } = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
  const now = Math.floor(Date.now() / 1000)
  const body = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: key, sub: identity, name, attributes, nbf: now - 5, exp: now + ttlS, video })}`
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`
}
