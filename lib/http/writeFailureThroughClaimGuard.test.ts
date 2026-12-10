import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

/*
 * HOUSE-1 (DESIGN-FIX-1, 9 Dec 2026): a failed write is said once (V-397), by
 * the field that says it in place (saysWriteFailure, lib/http/writeSaid) or
 * else by the shared toast a task later (tellWriteFailure, lib/http/
 * writeFailure), which waits for that claim. The Offline Store's response
 * interceptor (lib/offline/http) toasted a refused task change itself, at
 * once: the claim came after it, and a production page said a refused
 * description twice, "Not saved · Retry" under it and a toast over it. jsdom
 * never saw it, since no test opened the store; the claim registry itself was
 * one instance all along (one module id in the build).
 *
 * So: a file that puts an interceptor on an HTTP client says a failed request
 * only through the arbiters (tellWriteFailure, tellReadFailure), never with a
 * toast of its own.
 */

const INTERCEPTS = /\binterceptors\.(request|response)\.use\(/
const TOASTS = /\btoast\(|from\s+["']@\/hooks\/use-toast["']/

describe("an interceptor says a failed request through the arbiters", () => {
  const files = sourceFiles(["app", "components", "context", "hooks", "lib", "services", "store"], /\.(ts|tsx)$/).filter((f) =>
    INTERCEPTS.test(readFileSync(f, "utf8")),
  )

  it("finds the client's interceptors, the app's and the Offline Store's", () => {
    expect(files).toEqual(expect.arrayContaining(["lib/axiosInstance.ts", "lib/offline/http.ts"]))
  })

  it("never toasts from a file that intercepts", () => {
    const offenders = files.filter((f) => TOASTS.test(readFileSync(f, "utf8")))
    expect(offenders, "say a failed write with tellWriteFailure (lib/http/writeFailure), which waits for the field's claim").toEqual([])
  })
})
