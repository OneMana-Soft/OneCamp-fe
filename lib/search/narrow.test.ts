import { describe, expect, it } from "vitest"
import { narrowHits, searchWords } from "@/lib/search/narrow"

// fluid-13: while the answer for what's typed is on its way, the answer for
// what was typed before it shows the hits that still hold every word.

const title = (h: { name: string }) => h.name
const hits = [{ name: "Draft launch email (1)" }, { name: "Launch emacs config (2)" }, { name: "Review launch-email copy (3)" }]

describe("narrowing a landed answer", () => {
  it("reads words as the server's index does (compile.go: standard analyzer, last word a prefix): split at non-letters, lower-cased", () => {
    expect(searchWords("Review launch-email copy (3)")).toEqual(["review", "launch", "email", "copy", "3"])
    expect(searchWords("  ÉTÉ  Été ")).toEqual(["été", "été"])
  })

  it("keeps the hits that hold every typed word when the text goes on from the answered one", () => {
    expect(narrowHits(hits, "launch ema", "launch email", title)?.map((h) => h.name)).toEqual(["Draft launch email (1)", "Review launch-email copy (3)"])
    expect(narrowHits(hits, "launch", "Launch  EM", title)).toHaveLength(3)
  })

  it("narrows nothing when the text doesn't go on from the answered one (a deletion or an edit)", () => {
    expect(narrowHits(hits, "launch email", "launch ema", title)).toBeNull()
    expect(narrowHits(hits, "launch ema", "lunch email", title)).toBeNull()
    expect(narrowHits(hits, "", "launch", title)).toBeNull()
  })

  it("never shows a hit the server didn't return", () => {
    const out = narrowHits(hits, "la", "launch email", title) ?? []
    for (const h of out) expect(hits).toContain(h)
  })

  it("hands back the same list while each key keeps the same hits, so the rows draw once (fluid-13)", () => {
    expect(narrowHits(hits, "launch", "launch e", title)).toBe(hits)
    const a = narrowHits(hits, "launch", "launch emai", title)
    expect(a).toHaveLength(2)
    expect(narrowHits(hits, "launch", "launch email", title)).toBe(a)
    // A key that keeps other hits is a new list, and then that one stays.
    const c = narrowHits(hits, "launch", "launch emac", title)
    expect(c).toHaveLength(1)
    expect(narrowHits(hits, "launch", "launch emacs", title)).toBe(c)
  })
})
