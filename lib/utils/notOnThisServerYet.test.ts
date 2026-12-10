import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import { apiErrorStatus } from "./apiError"
import { notOnThisServerYet } from "./notOnThisServerYet"

const fail = (status: number, data?: unknown) => ({ response: { status, data } })
// As every caller reads it: the status by the caller's own apiErrorStatus, then the words.
const said = (error: unknown, what: string) => notOnThisServerYet(apiErrorStatus(error), error, what)

describe("notOnThisServerYet", () => {
  it("reads a bare 404 or 405 as a calm line naming the feature", () => {
    expect(said(fail(404, "404 page not found"), "Write this up")).toBe("Write this up isn't available on this server yet.")
    expect(said(fail(405), "Previewing a version")).toBe("Previewing a version isn't available on this server yet.")
    expect(said(fail(405, ""), "Previewing a version")).toBe("Previewing a version isn't available on this server yet.")
  })

  it("keeps the server's own reason for a 404 that gives one", () => {
    expect(said(fail(404, { msg: "That version belongs to another board." }), "Previewing a version")).toBeUndefined()
  })

  it("leaves every other answer, and no answer, to the caller", () => {
    expect(said(fail(403, { msg: "Only editors can do that." }), "Write this up")).toBeUndefined()
    expect(said(fail(503), "Write this up")).toBeUndefined()
    expect(said(new Error("Network Error"), "Write this up")).toBeUndefined()
    expect(notOnThisServerYet(0, null, "Write this up")).toBeUndefined()
  })

  it("takes the status from its caller and reaches no lib/http, so a lazy panel off the shared core can import it", () => {
    const source = readFileSync("lib/utils/notOnThisServerYet.ts", "utf8")
    expect(source.match(/^import .* from "[^"]+"/gm)).toEqual(['import { saysWhy } from "./errorToast"'])
  })
})
