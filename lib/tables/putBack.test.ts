import { afterEach, describe, expect, it, vi } from "vitest"

const post = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => post(...a) } }))

import { OWN_ERRORS } from "@/lib/http/ownErrors"
import { putBackRow, putBackTable, type PutBackResult } from "@/lib/tables/putBack"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// Putting a row, some of its cells, or a whole table back from the Row Ledger:
// each asks the server once and says why it was refused itself (OWN_ERRORS).

const answer: PutBackResult = { change_set: "p1", rows: 1, rows_back: 0, rows_removed: 0, cells: 2, skipped: 0 }

afterEach(() => post.mockReset())

describe("putting back from the row ledger", () => {
  it("puts a row back to a change set of its history", async () => {
    post.mockResolvedValue({ data: { data: answer } })
    await expect(putBackRow("t", "r1", "c1")).resolves.toEqual(answer)
    expect(post).toHaveBeenCalledWith("/tables/t/rows/r1/restore", { change_set: "c1" }, OWN_ERRORS)
  })

  it("puts back only the cells named", async () => {
    post.mockResolvedValue({ data: { data: answer } })
    await putBackRow("t", "r1", "c1", ["status"])
    expect(post).toHaveBeenCalledWith("/tables/t/rows/r1/restore", { change_set: "c1", fields: ["status"] }, OWN_ERRORS)
  })

  it("puts a table back to a time, or only says what would change", async () => {
    post.mockResolvedValue({ data: { data: { ...answer, preview: true } } })
    const at = new Date("2026-11-20T09:00:00Z")
    await putBackTable("t", at, true)
    expect(post).toHaveBeenLastCalledWith("/tables/t/rows/restore-to", { at: "2026-11-20T09:00:00.000Z", preview: true }, OWN_ERRORS)
    await putBackTable("t", at)
    expect(post).toHaveBeenLastCalledWith("/tables/t/rows/restore-to", { at: "2026-11-20T09:00:00.000Z" }, OWN_ERRORS)
  })

  it("puts a table back to a named version's time as the server gave it, microseconds and all", async () => {
    // A Date keeps milliseconds only: 09:00:00.123 is before a version named at 09:00:00.123456.
    post.mockResolvedValue({ data: { data: { ...answer, preview: true } } })
    await putBackTable("t", "2026-11-20T09:00:00.123456Z", true)
    expect(post).toHaveBeenLastCalledWith("/tables/t/rows/restore-to", { at: "2026-11-20T09:00:00.123456Z", preview: true }, OWN_ERRORS)
    await putBackTable("t", "2026-11-20T09:00:00.123456Z")
    expect(post).toHaveBeenLastCalledWith("/tables/t/rows/restore-to", { at: "2026-11-20T09:00:00.123456Z" }, OWN_ERRORS)
  })
})
