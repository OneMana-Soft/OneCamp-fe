// The collaboration service, stubbed for a board's canvas in an e2e (DESIGN-REVIEWER-8's, from its RECBOARD spec):
// Hocuspocus 3's framing (document name, message type, payload). It signs the socket in with a scope, then answers
// the sync with a document; or refuses the sign-in (deny), or never answers anything (silent).
import type { Page } from "@playwright/test"
import * as Y from "yjs"

const varUint = (out: number[], n: number) => {
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80)
    n = Math.floor(n / 128)
  }
  out.push(n)
}
const varString = (out: number[], s: string) => {
  const b = Buffer.from(s, "utf8")
  varUint(out, b.length)
  for (const x of b) out.push(x)
}
class Reader {
  p = 0
  constructor(private b: Uint8Array) {}
  uint() {
    let n = 0
    let mult = 1
    for (;;) {
      const r = this.b[this.p++]
      n += (r & 0x7f) * mult
      mult *= 128
      if (r < 0x80) return n
    }
  }
  bytes() {
    const len = this.uint()
    const s = this.b.subarray(this.p, this.p + len)
    this.p += len
    return s
  }
  str() {
    return Buffer.from(this.bytes()).toString("utf8")
  }
}
/** Answers the collaboration socket: signs it in with `scope`, then syncs `doc` (after `delay` ms). */
export async function collabStub(page: Page, doc: Y.Doc, { scope = "readonly", delay = 0, mode = "ok" as "ok" | "deny" | "silent" } = {}) {
  const seen = { auth: 0, synced: 0 }
  await page.routeWebSocket(/onecamp-collab/, (ws) => {
    ws.onMessage(async (m) => {
      const r = new Reader(new Uint8Array(typeof m === "string" ? Buffer.from(m) : m))
      const name = r.str()
      const type = r.uint()
      if (mode === "silent") return
      if (type === 2 && mode === "deny") {
        seen.auth++
        const out: number[] = []
        varString(out, name)
        varUint(out, 2)
        varUint(out, 1)
        varString(out, "permission-denied")
        ws.send(Buffer.from(out))
      } else if (mode === "deny") {
        return
      } else if (type === 2) {
        seen.auth++
        const out: number[] = []
        varString(out, name)
        varUint(out, 2)
        varUint(out, 2)
        varString(out, scope)
        ws.send(Buffer.from(out))
      } else if (type === 0 && r.uint() === 0) {
        const sv = r.bytes()
        if (delay) await new Promise((res) => setTimeout(res, delay))
        const update = Y.encodeStateAsUpdate(doc, sv)
        const out: number[] = []
        varString(out, name)
        varUint(out, 0)
        varUint(out, 1)
        varUint(out, update.length)
        for (const x of update) out.push(x)
        ws.send(Buffer.from(out))
        seen.synced++
      }
    })
  })
  return seen
}
