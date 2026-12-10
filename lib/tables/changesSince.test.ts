import { describe, expect, it, vi } from "vitest"

const { get } = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (...a: unknown[]) => get(...a) } }))

import { MARK_ROWS, changeMarksCss, changedBy, markLabel, readMarks, type ChangeMark } from "@/lib/tables/changesSince"
import { whoDid } from "@/lib/tables/history"
import { pinTestClock } from "@/lib/testing/testClock"

const row = "6f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b"
const row2 = "7f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b"
const field = "11111111-2222-4333-8444-555555555555"
const now = new Date("2026-12-06T12:00:00Z")
// The marks are read against `now`; the clock is pinned to it too, so nothing here meets the real today.
pinTestClock(now)
const mark = (over: Partial<ChangeMark> = {}): ChangeMark => ({ row_id: row, field, actor_kind: "agent", actor_name: "Asha", at: "2026-12-06T11:58:00Z", ...over })

// What changed since you looked (claude-sheets-02): who, in words, and the marks' stylesheet.
describe("changes since you looked", () => {
  it("says who changed a cell and how long ago, never by colour alone", () => {
    expect(markLabel(mark(), now)).toBe("Changed by an agent for Asha · 2m ago")
    expect(markLabel(mark({ actor_kind: "import" }), now)).toBe("Changed by Asha's import · 2m ago")
    expect(markLabel(mark({ actor_kind: "automation", actor_name: undefined }), now)).toBe("Changed by AI · 2m ago")
    expect(changedBy({ actor_kind: "agent" })).toBe("an agent")
    // A row's history says the agent for the person who set it up the same way.
    expect(whoDid({ actor_kind: "agent", actor_name: "Asha" })).toBe("An agent for Asha")
  })

  it("marks a changed cell with a tint and a dot, its words on hover or focus, and the row on the phone's list", () => {
    const css = changeMarksCss([mark()], now)
    const cell = `tr[data-row="${row}"]>td[data-field="${field}"]`
    expect(css).toContain(`:is(${cell}){background-image:linear-gradient(var(--changed),var(--changed))}`)
    expect(css).toContain(`:is(${cell})::before{content:""`)
    expect(css).toContain(`${cell}:hover::before,${cell}:focus-within::before{content:"Changed by an agent for Asha · 2m ago"`)
    expect(css).toContain(`li[data-row="${row}"]{--changed:`)
    // The list's row holds its dot: a row is positioned only when it has a colour (CR846 FIX 1).
    expect(css).toMatch(new RegExp(`li\\[data-row="${row}"\\]\\{[^}]*position:relative`))
    expect(css).toContain("var(--camp-dusk)")
  })

  // The rows' ids go in the GET's URL, which may be no longer than 16 KB (V-647; CR846 FIX 2).
  it("asks about the first MARK_ROWS rows in a URL under the 15,000 characters tableService keeps to", async () => {
    get.mockResolvedValue({ data: { data: [] } })
    const ids = Array.from({ length: 500 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`)
    await readMarks(row, ids)
    const url = String(get.mock.calls[0][0])
    expect(url.length).toBeLessThan(15_000)
    expect(url.split("rows=")[1].split(",")).toEqual(ids.slice(0, MARK_ROWS))
  })

  it("marks a whole row's cells for a row made, and shares one rule among cells that read alike", () => {
    const css = changeMarksCss([mark({ field: undefined }), mark({ row_id: row2 })], now)
    expect(css).toContain(`tr[data-row="${row}"]>td[data-field]`)
    // One label, both cells: one rule.
    expect(css.match(/content:"Changed by an agent for Asha/g)).toHaveLength(1)
    expect(css).toContain(`li[data-row="${row}"],li[data-row="${row2}"]{`)
  })

  it("names no cell for what isn't an id, and draws nothing without marks", () => {
    expect(changeMarksCss([], now)).toBe("")
    expect(changeMarksCss([mark({ row_id: '"]{}*{color:red}' }), mark({ field: "x" })], now)).toBe("")
    // A name can't close the label's string.
    expect(changeMarksCss([mark({ actor_name: 'A"}*{x' })], now)).toContain('content:"Changed by an agent for A\\"}*{x')
  })
})
