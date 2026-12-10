import { describe, expect, it } from "vitest"
import { formatCardValue, rowDetails } from "./DataTableBoard"
import { brief } from "./TableRowList"
import { groupLabel } from "@/lib/tables/groups"
import { numberString } from "@/lib/tables/cellFormat"
import type { TableField } from "@/services/tableService"

describe("a board card's values", () => {
  it("read as the grid's do", () => {
    expect(formatCardValue("2026-10-07", "date")).toMatch(/^7 Oct( 2026)?$/)
    expect(formatCardValue(1580, "number")).toBe((1580).toLocaleString(undefined, { maximumFractionDigits: 6 }))
    expect(formatCardValue(["a", "b"], "multi_select")).toBe("a, b")
  })
})

// TAB-BUG-5: a linked item the reader can't open reads as one phrase, never by its id.
describe("a board card's links", () => {
  it("names what the reader may open and counts the rest", () => {
    expect(formatCardValue([{ id: "d1", type: "doc", label: "Plan" }, { id: "x1", type: "doc", hidden: true }, { id: "x2", type: "doc", hidden: true }], "relation")).toBe("Plan, 2 things you can't open")
    expect(formatCardValue([{ id: "x1", type: "doc", hidden: true }], "relation")).toBe("Something you can't open")
  })
})

// UX review A28c: a board card and a phone's day list said a currency field's ₹1,580 as "1,580" and a percent's 42% as
// "42"; a list row and a group's name said them right. One numberString says them for all four.
describe("a number in its field's format, wherever a row is shown", () => {
  const field = (id: string, format: object): TableField => ({ id, table_id: "t", name: id, type: "number", config: JSON.stringify({ format }), position: 0 })
  const budget = field("Budget", { currency: "INR" })
  const done = field("Done", { percent: true })
  const values = { Budget: 1580, Done: 42 }

  it("reads with its currency sign and its percent on a board card and a phone's day list", () => {
    expect(rowDetails([budget, done], values, [], 2).map((d) => `${d.f.name} ${d.text}`)).toEqual([`Budget ₹${(1580).toLocaleString()}`, "Done 42%"])
  })

  it("reads the same in a list row and a group's name as on a card", () => {
    for (const [f, v] of [
      [budget, 1580],
      [done, 42],
    ] as const) {
      const fmt = JSON.parse(f.config as string).format
      const said = numberString(v, fmt)
      expect(said).toBeTruthy()
      expect(brief(f, v, false)).toBe(said)
      expect(groupLabel(f, String(v))).toBe(said)
      expect(formatCardValue(v, "number", fmt)).toBe(said)
    }
    expect(numberString("not a number")).toBeNull()
    expect(numberString(-3)).toBe("−3")
  })
})
