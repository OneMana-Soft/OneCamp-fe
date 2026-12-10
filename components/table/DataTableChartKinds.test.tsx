import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen, waitFor } from "@testing-library/react"

const aggregate = vi.hoisted(() => vi.fn())
const query = vi.hoisted(() => vi.fn())
vi.mock("@/services/tableService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableService")>()),
  aggregateTable: (...a: unknown[]) => aggregate(...a),
  queryRows: (...a: unknown[]) => query(...a),
}))

import { rulesToSpec } from "@/lib/tables/query"
import { groupLabel } from "@/lib/tables/groups"
import { DataTableChart } from "./DataTableChart"

// gsheets-views-03 item 2: a table's chart view draws stacked bars, bars and a line, a scatter and a single number,
// each from the grid's own query with the view's filter: what its reader may read, as the grid does.
const USING = { rulesToSpec, groupLabel }
const f = (id: string, type: "text" | "number" | "select" | "status", position: number, config = "{}") => ({ id, table_id: "t", name: id[0].toUpperCase() + id.slice(1), type, config, position })
const fields = [f("item", "text", 0), f("amount", "number", 1), f("cost", "number", 2), f("stage", "select", 3, JSON.stringify({ options: [{ id: "o1", label: "Q3" }] })), f("owner", "status", 4)]
const INDEXED = { indexed: true, sorts_text: true }
const Q3 = { sort: [], filters: [{ field: "stage", op: "is" as const, value: "Q3" }], match: "all" as const }
const row = (id: string, amount: number, cost: number) => ({ id, table_id: "t", values: JSON.stringify({ item: id, amount, cost }), position: 0 })
const chart = (look: object, answers: typeof INDEXED | null = INDEXED) =>
  render(<DataTableChart using={USING} tableId="t" fields={fields} rules={Q3} answers={answers} look={look} onLook={vi.fn()} />)

describe("a table chart's kinds", () => {
  beforeEach(() => {
    aggregate.mockReset()
    query.mockReset()
  })
  afterEach(cleanup)

  it("scatter: reads one window of the view's rows with both numbers, and says when the view holds more", async () => {
    query.mockResolvedValue({ rows: [row("a", 1, 2), row("b", 3, 5)], total: 1200 })
    chart({ type: "scatter", xField: "amount", yField: "cost" })
    await waitFor(() => expect(document.querySelectorAll("[data-scatter-point]")).toHaveLength(2))
    expect(query.mock.calls[0][1]).toMatchObject({ n: 500, count: true })
    expect(screen.getByText(/The first 2 of 1,200 rows with both Amount and Cost, in the view's order/)).toBeTruthy()
    expect(screen.getByRole("combobox", { name: "Across" })).toBeTruthy()
    expect(screen.queryByRole("combobox", { name: "Group by" })).toBeNull()
  })

  it("single number: the view's measure over every row it keeps, large", async () => {
    query.mockResolvedValue({ rows: [], total: 3, summaries: { "field:amount": { sum: 4200 } } })
    chart({ type: "number", op: "sum", valueField: "amount" })
    await waitFor(() => expect(document.querySelector("[data-chart-number]")?.textContent).toBe("4,200"))
    expect(query.mock.calls[0][1].spec.groups).toBeUndefined()
    expect(screen.getByText("Sum of Amount")).toBeTruthy()
  })

  it("stacked: one column a group, a segment each of the second field's values", async () => {
    query.mockResolvedValue({ rows: [], total: 3, groups: [{ key: ["Q3"], count: 3 }, { key: ["Q3", "Ann"], count: 1 }, { key: ["Q3", "Bo"], count: 2 }] })
    chart({ type: "stacked", groupBy: "stage", stackBy: "owner" })
    await waitFor(() => expect(document.querySelectorAll("[data-bar]")).toHaveLength(2))
    expect(query.mock.calls[0][1].spec.groups).toEqual([{ field: "field:stage" }, { field: "field:owner" }])
    expect(screen.getByRole("img").getAttribute("aria-label")).toBe("Count of rows by Stage and Owner")
  })

  it("combo: the bars' measure and the line's, on its own axis", async () => {
    query.mockResolvedValue({ rows: [], total: 3, groups: [{ key: ["Q3"], count: 3, summaries: { "field:amount": { sum: 900 } } }] })
    chart({ type: "combo", groupBy: "stage", op: "sum", valueField: "amount", op2: "count" })
    await waitFor(() => expect(document.querySelector('[data-series-line="Count of rows"]')).toBeTruthy())
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(1)
    expect(document.querySelector('text[data-axis="right"]')).toBeTruthy()
  })

  it("says so, and never counts every row instead, when the server can't take the view's filter", async () => {
    chart({ type: "number" }, null)
    await waitFor(() => expect(screen.getByText(/This view's filter can't be counted on the server yet/)).toBeTruthy())
    expect(aggregate).not.toHaveBeenCalled()
    expect(query).not.toHaveBeenCalled()
  })

  it("says it couldn't be loaded, with Try again, when the read fails", async () => {
    query.mockRejectedValue(new Error("boom"))
    chart({ type: "scatter", xField: "amount", yField: "cost" })
    await waitFor(() => expect(screen.getByRole("button", { name: /try again/i })).toBeTruthy())
  })
})
