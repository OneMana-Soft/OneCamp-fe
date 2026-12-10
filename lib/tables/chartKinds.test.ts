import { describe, expect, it } from "vitest"
import { rulesToSpec } from "@/lib/tables/query"
import { groupLabel } from "@/lib/tables/groups"
import { chartBars, chartNumber, chartPoints, chartSpec, chartStacks, readChartLook, SCATTER_DOTS } from "@/lib/tables/chartLook"
import type { TableField, TableRow } from "@/services/tableService"

// gsheets-views-03 item 2: stacked, combo, scatter and single-number charts on a table's chart view, each asked of the
// grid's own query (POST /tables/{id}/query) with the view's filter, so each counts only what its reader may read.
const USING = { rulesToSpec, groupLabel }
const f = (id: string, type: TableField["type"], position: number, config = "{}"): TableField => ({ id, table_id: "t", name: id[0].toUpperCase() + id.slice(1), type, config, position })
const ITEM = f("item", "text", 0)
const AMOUNT = f("amount", "number", 1)
const COST = f("cost", "number", 2)
const STAGE = f("stage", "select", 3, JSON.stringify({ options: [{ id: "o1", label: "Q3" }, { id: "o2", label: "Q4" }] }))
const OWNER = f("owner", "status", 4, JSON.stringify({ options: [{ id: "s1", label: "Ann" }, { id: "s2", label: "Bo" }] }))
const fields = [ITEM, AMOUNT, COST, STAGE, OWNER]
const ANSWERS = { indexed: true, sorts_text: true }
const NONE = { sort: [], filters: [], match: "all" as const }
const Q4 = { sort: [], filters: [{ field: "stage", op: "is" as const, value: "Q4" }], match: "all" as const }
const Q4_FILTER = { op: "and", filters: [{ field: "field:stage", operator: "is", values: [{ text: "Q4" }] }] }

describe("a chart's new kinds, as its view keeps them", () => {
  it("reads an old view's look exactly as before, and fills the new choices from the table's fields", () => {
    const old = { type: "line", groupBy: "stage", op: "sum", valueField: "amount" }
    expect(readChartLook(old, fields)).toEqual({ ...old, stackBy: "owner", op2: "count", valueField2: "cost", xField: "amount", yField: "cost" })
    expect(readChartLook({ type: "stacked", stackBy: "stage", groupBy: "stage" }, fields).stackBy).toBe("owner")
    expect(readChartLook({ type: "scatter", xField: "cost", yField: "amount" }, fields)).toMatchObject({ type: "scatter", xField: "cost", yField: "amount" })
    expect(readChartLook({ type: "scatter", xField: "stage" }, fields).xField).toBe("amount")
    expect(readChartLook({ type: "nope" }, fields).type).toBe("bar")
  })

  it("stacked: asks the rows grouped by the bar's field and then by the stack's, and makes one series per stack", () => {
    const look = readChartLook({ type: "stacked", groupBy: "stage", stackBy: "owner" }, fields)
    expect(chartSpec(USING, Q4, look, fields, ANSWERS)).toEqual({ filter: Q4_FILTER, groups: [{ field: "field:stage" }, { field: "field:owner" }] })
    const groups = [
      { key: ["Q3"], count: 3 }, { key: ["Q3", "Ann"], count: 1 }, { key: ["Q3", "Bo"], count: 2 },
      { key: ["Q4"], count: 4 }, { key: ["Q4", "Ann"], count: 4 },
    ]
    expect(chartStacks(USING, groups, look, fields)).toEqual({ labels: ["Q3", "Q4"], series: [{ name: "Ann", values: [1, 4] }, { name: "Bo", values: [2, 0] }], others: 0 })
  })

  it("stacked: past seven stacks the rest of a count is one Other", () => {
    const look = readChartLook({ type: "stacked", groupBy: "stage", stackBy: "owner" }, fields)
    const groups = [{ key: ["Q3"], count: 45 }, ...Array.from({ length: 9 }, (_, i) => ({ key: ["Q3", `p${i}`], count: i + 1 }))]
    const out = chartStacks(USING, groups, look, fields)
    expect(out.series.map((s) => s.name)).toEqual(["p8", "p7", "p6", "p5", "p4", "p3", "p2", "Other"])
    expect(out.series.at(-1)?.values).toEqual([3])
  })

  it("combo: asks both measures of each group in one query, and reads the line's beside the bars'", () => {
    const look = readChartLook({ type: "combo", groupBy: "stage", op: "sum", valueField: "amount", op2: "avg", valueField2: "amount" }, fields)
    expect(chartSpec(USING, NONE, look, fields, ANSWERS)).toEqual({ groups: [{ field: "field:stage" }], summaries: [{ field: "field:amount", fns: ["sum", "average"] }] })
    const counted = readChartLook({ type: "combo", groupBy: "stage", op: "sum", valueField: "amount", op2: "count" }, fields)
    expect(chartSpec(USING, NONE, counted, fields, ANSWERS)?.summaries).toEqual([{ field: "field:amount", fns: ["sum"] }])
    const groups = [{ key: ["Q3"], count: 2, summaries: { "field:amount": { sum: 30, average: 15 } } }]
    expect(chartBars(USING, groups, look, fields)).toEqual({ labels: ["Q3"], values: [30], line: [15], others: 0 })
    // Past fifty groups the line keeps to the bars' groups, and its count joins their Other.
    const many = Array.from({ length: 52 }, (_, i) => ({ key: [`g${i}`], count: 1, summaries: { "field:amount": { sum: i } } }))
    const lined = chartBars(USING, many, { ...counted, op2: "count" }, fields)
    expect([lined.labels.length, lined.line?.length, lined.line?.at(-1), lined.values.at(-1)]).toEqual([51, 51, 2, 1])
  })

  it("single number: asks the view's rows with no group, and reads the count or the measure over all of them", () => {
    const sum = readChartLook({ type: "number", op: "sum", valueField: "amount" }, fields)
    expect(chartSpec(USING, Q4, sum, fields, ANSWERS)).toEqual({ filter: Q4_FILTER, summaries: [{ field: "field:amount", fns: ["sum"] }] })
    expect(chartNumber({ total: 7, summaries: { "field:amount": { sum: 1234.5 } } }, sum)).toBe(1234.5)
    expect(chartNumber({ total: 7 }, { ...sum, op: "count" })).toBe(7)
    expect(chartNumber({ total: 0, summaries: { "field:amount": { sum: null } } }, sum)).toBeNull()
  })

  it("scatter: asks the view's rows that have both numbers, in the view's order, and makes a dot of each", () => {
    const look = readChartLook({ type: "scatter", xField: "amount", yField: "cost" }, fields)
    const sorted = { ...Q4, sort: [{ field: "amount", dir: "desc" as const }] }
    expect(chartSpec(USING, sorted, look, fields, ANSWERS)).toEqual({
      filter: { op: "and", filters: [Q4_FILTER, { field: "field:amount", operator: "not_empty" }, { field: "field:cost", operator: "not_empty" }] },
      sorts: [{ field: "field:amount", desc: true }],
    })
    const row = (id: string, values: Record<string, unknown>) => ({ id, table_id: "t", values: JSON.stringify(values), position: 0 }) as unknown as TableRow
    const rows = [row("r1", { item: "Booth", amount: 10, cost: "4" }), row("r2", { item: "", amount: 3, cost: null })]
    expect(chartPoints(rows, look, fields)).toEqual([{ id: "r1", x: 10, y: 4, label: "Booth" }])
    expect(SCATTER_DOTS).toBe(500)
  })
})
