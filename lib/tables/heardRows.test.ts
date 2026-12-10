import { describe, expect, it } from "vitest"
import { dropEchoes, heardIn, nameCells, ownWrite, type HeardSets, type Named } from "@/lib/tables/heardRows"
import type { TableRow } from "@/services/tableService"

const answer = (id: string, change_set?: string | null) => ({ id, table_id: "t", values: "{}", change_set }) as unknown as TableRow

// notion-db-16: a page's own write, whose answer it put, isn't read back by
// its live message; every other message is read as before.
describe("a burst's echoes of the page's own writes", () => {
  it("drops a row every message named in a write the page put, and keeps the rest", () => {
    const own = new Set<string>()
    ownWrite(own, answer("r1", "cs1"))
    ownWrite(own, answer("r2", "cs2"))
    const rows = new Map<string, Named>()
    const sets: HeardSets = new Map()
    for (const [id, set] of [["r1", "cs1"], ["r2", "cs2"], ["r2", "cs-theirs"], ["r3", "cs1"]] as const) {
      nameCells(rows, id, ["item"])
      heardIn(sets, id, set)
    }
    // A message that names no change set (a server before), or more than cells (a comment's count): read.
    nameCells(rows, "r4", null)
    heardIn(sets, "r4", undefined)
    ownWrite(own, answer("r5", "cs5"))
    nameCells(rows, "r5", ["item"])
    heardIn(sets, "r5", "cs5")
    heardIn(sets, "r5", null)
    dropEchoes(rows, sets, own)
    expect([...rows.keys()]).toEqual(["r2", "r3", "r4", "r5"])
  })

  it("keeps no write whose answer named no change set, and only the newest 256", () => {
    const own = new Set<string>()
    ownWrite(own, answer("r1", null))
    ownWrite(own, answer("r1"))
    expect(own.size).toBe(0)
    for (let i = 0; i < 300; i++) ownWrite(own, answer(`r${i}`, `cs${i}`))
    expect(own.size).toBe(256)
    expect(own.has("cs0 r0")).toBe(false)
    expect(own.has("cs299 r299")).toBe(true)
  })
})
