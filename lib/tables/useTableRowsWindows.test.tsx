import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { RowsWindow, TableBundle, TableField, TableRow } from "@/services/tableService"
import type { RowSpec } from "@/lib/tables/query"
import type { SummaryFn } from "@/lib/tables/display"
import type { ViewRules } from "@/lib/tables/viewRules"

// A view's windows (tables T5c): a table of `count` rows on a fake server
// whose bundle carries the first 500 and whose query answers a spec's rows
// in windows: in the table's order, or the other way for a sort that says
// desc, keeping those whose item has a filter's text.
let count = 1200
let edited: Record<string, string> = {}
let extra: TableRow[] = []
let moreFields: TableField[] = []
// Every third row is Won, then Lost, then Open (a choice the grouped views group by).
const STAGES = ["Won", "Lost", "Open"]
// A row someone moved to another stage.
let staged: Record<string, string> = {}
const rowAt = (i: number): TableRow => ({
  id: `r${i}`,
  table_id: "t",
  position: i,
  created_at: "",
  updated_at: edited[`r${i}`] ?? staged[`r${i}`] ?? "",
  values: JSON.stringify({ item: edited[`r${i}`] ?? `Line ${i}`, stage: staged[`r${i}`] ?? STAGES[i % 3] }),
})
const stageOf = (r: TableRow) => String(JSON.parse(r.values).stage)
// What the server says when it won't count a grouped view's groups (a 422 in its words).
let refuse: string | null = null
// What the server says when it won't read the view at all, or won't work out a
// formula's sums (field:calc) past what one read works out (a 422, airtable-03).
let refuseAll: string | null = null
let refuseSums: string | null = null
// How many counts to come leave out the sums and the groups, as the server
// does when they run past their budget (business/RowQuery SummaryBudget, V-48).
let leaveOut = 0
// airtable-03b: windows answered "still being filled" (a 422 with code working_out and its progress), one a read, in order.
let working: { done: number; total: number }[] = []
// Windows that fail with no answer (offline), one a read, after any still being filled.
let down = 0
// A server that reads no place (before airtable-04's jumps): it answers a jump with the first window and says no place.
let noPlaces = false
const filling = (p: { done: number; total: number }) => `Double is being worked out over ${p.total.toLocaleString("en-US")} rows: ${Math.floor((p.done * 100) / p.total)}% done`
const tableRows = () => [...Array.from({ length: count }, (_, i) => rowAt(i)), ...extra]
const bundleNow = (): { data: TableBundle } => ({
  data: {
    table: { id: "t", name: "Big", visibility: "workspace", created_by: "", created_at: "", updated_at: "" },
    fields: [
      { id: "item", table_id: "t", name: "Item", type: "text", config: "{}", position: 0 },
      { id: "who", table_id: "t", name: "Who", type: "people", config: "{}", position: 1 },
      ...moreFields,
    ],
    views: [],
    rows: tableRows().slice(0, 500),
    can_manage: true,
    mqtt_topic: "table/t",
    rows_truncated: count + extra.length > 500,
    row_count: count + extra.length,
    row_query: { indexed: true, sorts_text: true },
  },
})
let bundle = bundleNow()
const mutate = vi.fn(async (change?: (d: typeof bundle) => typeof bundle) => {
  bundle = typeof change === "function" ? change(bundle) : bundleNow()
  return bundle
})
const answer = (spec: RowSpec): TableRow[] => {
  let rows = tableRows()
  const f = spec.filter?.filters[0]
  if (f && "values" in f && f.values?.[0] && "text" in f.values[0]) {
    const w = f.values[0].text
    rows = rows.filter((r) => String(JSON.parse(r.values).item).toLowerCase().includes(w))
  }
  if (spec.sorts?.[0]?.desc) rows = rows.reverse()
  // Grouped by stage, in its options' order; a window leaves out the groups collapsed.
  const g = spec.groups?.[0]
  if (!g) return rows
  const shut = new Set((g.collapsed ?? []).map((p) => (JSON.parse(p) as string[])[0]))
  return [...rows].sort((a, b) => STAGES.indexOf(stageOf(a)) - STAGES.indexOf(stageOf(b))).filter((r) => !shut.has(stageOf(r)))
}
const queryRows = vi.fn<(t: string, body: { spec: RowSpec; cursor?: string; at?: number; n: number; count?: boolean }, signal?: AbortSignal) => Promise<RowsWindow>>(async (_t, body) => {
  const all = answer(body.spec)
  // A place (a jump) is said back; a cursor here is an offset.
  const place = noPlaces ? undefined : body.at
  const at = place ?? Number(body.cursor || 0)
  const rows = all.slice(at, at + body.n)
  const next = at + body.n < all.length ? String(at + body.n) : undefined
  // Each summary asked is 42, but a count, which is the rows'.
  const summaries = body.spec.summaries && Object.fromEntries(body.spec.summaries.map((a) => [a.field, Object.fromEntries(a.fns.map((fn) => [fn, fn === "count" ? all.length : 42]))]))
  const refusal = refuseAll ?? (body.count && body.spec.summaries?.some((a) => a.field === "field:calc") ? refuseSums : null)
  if (refusal) throw Object.assign(new Error("Request failed with status code 422"), { response: { status: 422, data: { msg: refusal } } })
  const fill = !body.count && working.shift()
  if (fill) throw Object.assign(new Error("Request failed with status code 422"), { response: { status: 422, data: { msg: filling(fill), code: "working_out", progress: fill } } })
  if (!body.count && down > 0) {
    down--
    throw new Error("Network Error")
  }
  if (body.count && leaveOut > 0) {
    leaveOut--
    return { rows, next, total: all.length }
  }
  if (body.count && body.spec.groups && refuse) throw Object.assign(new Error("Request failed with status code 422"), { response: { status: 422, data: { msg: refuse } } })
  const groups = body.count && body.spec.groups ? STAGES.map((s) => ({ key: [s], count: all.filter((r) => stageOf(r) === s).length })) : undefined
  return { rows, next, ...(place ? { at: place } : {}), ...(body.count ? { total: all.length, ...(summaries ? { summaries } : {}), ...(groups ? { groups } : {}) } : {}) }
})
const listRows = vi.fn(async (_t: string, offset: number, limit: number) => tableRows().slice(offset, offset + limit))
const rowsByIds = vi.fn(async (_t: string, ids: string[]) => tableRows().filter((r) => ids.includes(r.id)))
// A read of the cells a message named (tables L1): the rows rowsByIds reads, as cells.
const cellsByIds = vi.fn(async (...a: [string, string[], readonly string[]]) => ({ rows: await rowsByIds(a[0], a[1]), cells: true }))
let heard: ((m: string) => void) | undefined

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: bundle, isLoading: false, isError: undefined, mutate }) }))
vi.mock("@/hooks/useMqttTopic", () => ({ useMqttTopic: ({ onMessage }: { onMessage: (m: string) => void }) => void (heard = onMessage) }))
vi.mock("@/services/tableService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableService")>()),
  queryRows: (...a: Parameters<typeof queryRows>) => queryRows(...a),
  listRows: (...a: Parameters<typeof listRows>) => listRows(...a),
  rowsByIds: (...a: Parameters<typeof rowsByIds>) => rowsByIds(...a),
  cellsByIds: (...a: Parameters<typeof cellsByIds>) => cellsByIds(...a),
}))

import { useTableRows, type RowView } from "@/lib/tables/useTableRows"

const view = (r: Partial<ViewRules>, windows = true): RowView => ({ rules: { sort: [], filters: [], match: "all", ...r }, windows })
const newestFirst = view({ sort: [{ field: "item", dir: "desc" }] })
const tell = (data: Record<string, unknown>) => act(() => heard?.(JSON.stringify({ type: 9, data })))
const ids = (rs: TableRow[]) => rs.map((r) => r.id)
const windowsFrom = () => queryRows.mock.calls.filter((c) => !c[1].count).map((c) => c[1].cursor ?? "")
/** Each window read: a cursor's, or "@" and the place it jumped to. */
const windowsRead = () => queryRows.mock.calls.filter((c) => !c[1].count).map((c) => (c[1].at ? `@${c[1].at}` : (c[1].cursor ?? "")))

beforeEach(() => {
  count = 1200
  refuse = null
  refuseAll = null
  refuseSums = null
  leaveOut = 0
  working = []
  down = 0
  noPlaces = false
  staged = {}
  edited = {}
  extra = []
  moreFields = []
  bundle = bundleNow()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  mutate.mockClear()
  queryRows.mockClear()
  listRows.mockClear()
  rowsByIds.mockClear()
  cellsByIds.mockClear()
})

describe("a view the server answers in windows", () => {
  it("reads its first window in its order, with its count beside it, and holds nothing more", async () => {
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.windowed).toBe(true)
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r1199", "r1198"])
    expect(result.current.count).toBe(1200)
    expect(queryRows).toHaveBeenCalledWith("t", { spec: { sorts: [{ field: "field:item", desc: true }] }, cursor: undefined, n: 500 }, expect.any(AbortSignal))
    expect(queryRows).toHaveBeenCalledWith("t", { spec: { sorts: [{ field: "field:item", desc: true }] }, n: 1, count: true }, expect.any(AbortSignal))
    expect(listRows).not.toHaveBeenCalled()
  })

  it("asks the server for a search's rows in windows, never reading every row into the page (Row Query, notion-db-13)", async () => {
    const { result } = renderHook(() => useTableRows("t", { ...newestFirst, search: "  booth 7 " }))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.windowed).toBe(true)
    const spec = { sorts: [{ field: "field:item", desc: true }], search: "booth 7" }
    expect(queryRows).toHaveBeenCalledWith("t", { spec, cursor: undefined, n: 500 }, expect.any(AbortSignal))
    expect(queryRows).toHaveBeenCalledWith("t", { spec, n: 1, count: true }, expect.any(AbortSignal))
    expect(listRows).not.toHaveBeenCalled()
  })

  it("reads on as the view reaches its rows, a window at a time, and never all at once", async () => {
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.all(true))
    act(() => result.current.more(400))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    expect(result.current.complete).toBe(false)
    act(() => result.current.more(1150))
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(ids(result.current.rows).at(-1)).toBe("r0")
    expect(windowsFrom()).toEqual(["", "500", "1000"])
    expect(listRows).not.toHaveBeenCalled()
  })

  it("jumps straight to the end when a scrollbar is dragged there, reading only the window there", async () => {
    count = 5000
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    // The last 16 places in sight: the window starts a little above them and ends with the view.
    act(() => result.current.more(4999, 4984))
    await waitFor(() => expect(result.current.from).toBe(4734))
    expect(windowsRead()).toEqual(["", "@4734"])
    expect(ids(result.current.rows).slice(0, 1)).toEqual(["r265"])
    expect(ids(result.current.rows).at(-1)).toBe("r0")
    expect(result.current.count).toBe(5000)
    expect(result.current.complete).toBe(false)
  })

  it("reads back by place as the view scrolls up from where it jumped, and on by cursor below it", async () => {
    count = 5000
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(2516, 2500))
    // The window from 250 above the first in sight, then on by its cursor past the last.
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    expect(windowsRead()).toEqual(["", "@2250", "2750"])
    expect(result.current.from).toBe(2250)
    act(() => result.current.more(2216, 2200))
    await waitFor(() => expect(result.current.from).toBe(1750))
    expect(windowsRead().at(-1)).toBe("@1750")
    // Its rows keep their places: the 2,251st is still r2749.
    expect(result.current.rows[2250 - result.current.from].id).toBe("r2749")
    // Near the top, back to the first: the whole view is the run's.
    act(() => result.current.more(100, 84))
    await waitFor(() => expect(result.current.from).toBe(0))
    expect(windowsRead().slice(-1)).toEqual([""])
  })

  it("reads in order from the first where a server reads no place, and draws no rows where it jumped", async () => {
    count = 5000
    noPlaces = true
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(4999, 4984))
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(result.current.from).toBe(0)
    expect(windowsRead()).toEqual(["", "@4734", "500", "1000", "1500", "2000", "2500", "3000", "3500", "4000", "4500"])
    expect(ids(result.current.rows).slice(0, 1)).toEqual(["r4999"])
  })

  it("reads its run again from where it jumped when a row is made", async () => {
    count = 5000
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(4999, 4984))
    await waitFor(() => expect(result.current.from).toBe(4734))
    queryRows.mockClear()
    count = 5001
    bundle = bundleNow()
    tell({ action: "created", row_id: "r5000" })
    await waitFor(() => expect(windowsRead()).toContain("@4734"))
    await waitFor(() => expect(ids(result.current.rows).slice(0, 1)).toEqual(["r266"]))
    expect(result.current.from).toBe(4734)
  })

  it("counts a filtered view's rows, and shows none past its count", async () => {
    const { result } = renderHook(() => useTableRows("t", view({ filters: [{ field: "item", op: "contains", value: "line 11" }] })))
    await waitFor(() => expect(result.current.complete).toBe(true))
    // Line 11, and Line 110 to 119, 1100 to 1199.
    expect(result.current.count).toBe(111)
    expect(result.current.rows).toHaveLength(111)
  })

  it("stays in the browser when the server can't answer a rule, or the view doesn't read windows", async () => {
    for (const v of [view({ filters: [{ field: "who", op: "contains", value: "Sam" }] }), view({ sort: [{ field: "item", dir: "asc" }] }, false)]) {
      const { result, unmount } = renderHook(() => useTableRows("t", v))
      expect(result.current.windowed).toBe(false)
      expect(result.current.rows).toHaveLength(500)
      unmount()
    }
    expect(queryRows).not.toHaveBeenCalled()
  })

  it("puts a row changed in its place, read by id, without reading the windows again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    edited.r1100 = "Changed"
    tell({ action: "updated", row_id: "r1100", fields: ["who"] })
    await act(async () => void vi.advanceTimersByTime(400))
    await waitFor(() => expect(JSON.parse(result.current.rows[99].values).item).toBe("Changed"))
    expect(cellsByIds).toHaveBeenCalledWith("t", ["r1100"], ["who"])
    expect(queryRows).not.toHaveBeenCalled()
  })

  it("reads its windows again from the first, as far as they were read, when a row is made", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(400))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    queryRows.mockClear()
    count = 1201
    tell({ action: "created", row_id: "r1200" })
    await act(async () => void vi.advanceTimersByTime(400))
    await waitFor(() => expect(ids(result.current.rows)[0]).toBe("r1200"))
    expect(result.current.rows).toHaveLength(1000)
    expect(result.current.count).toBe(1201)
    expect(windowsFrom()).toEqual(["", "500"])
  })

  it("keeps a row added here at its end until the person moves on, then puts it in its place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    const added: TableRow = { ...rowAt(1200), values: JSON.stringify({}) }
    let held = false
    act(() => void (held = result.current.reveal([added])))
    expect(held).toBe(true)
    expect(ids(result.current.rows).at(-1)).toBe("r1200")
    expect(result.current.tail).toBe(1)
    // Its own "created" reads the windows again; it isn't shown twice.
    count = 1201
    tell({ action: "created", row_id: "r1200" })
    await act(async () => void vi.advanceTimersByTime(400))
    await waitFor(() => expect(result.current.count).toBe(1202))
    expect(ids(result.current.rows).filter((id) => id === "r1200")).toHaveLength(1)
    expect(ids(result.current.rows).at(-1)).toBe("r1200")
    act(() => result.current.unpin())
    await waitFor(() => expect(result.current.tail).toBe(0))
    await waitFor(() => expect(ids(result.current.rows)[0]).toBe("r1200"))
    expect(result.current.count).toBe(1201)
  })

  // The bundle carries the table's first 500 rows, which are a view in the
  // table's own order's first 500: shown at once, not placeholders over rows
  // already here while the same rows come again.
  it("shows the bundle's page while a view in the table's own order reads its first window", async () => {
    const { result } = renderHook(() => useTableRows("t", view({})))
    expect(result.current.windowed).toBe(true)
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r0", "r1"])
    expect(result.current.rows).toHaveLength(500)
    expect(result.current.count).toBe(1200)
    expect(result.current.counted).toBe(true)
    await waitFor(() => expect(windowsFrom()).toEqual([""]))
    await waitFor(() => expect(result.current.reading).toBe(false))
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r0", "r1"])
  })

  it("says when a filtered view's rows are counted, and when the count stopped at the server's cap", async () => {
    let counted: (w: RowsWindow) => void = () => {}
    const answered = queryRows.getMockImplementation()!
    queryRows.mockImplementation((t, body, signal) => (body.count ? new Promise<RowsWindow>((r) => (counted = r)) : answered(t, body, signal)))
    try {
      const { result } = renderHook(() => useTableRows("t", view({ filters: [{ field: "item", op: "contains", value: "line" }] })))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      expect(result.current.counted).toBe(false)
      expect(result.current.countCapped).toBe(false)
      await act(async () => counted({ rows: [], total: 100_000, total_capped: true }))
      expect(result.current.counted).toBe(true)
      expect(result.current.count).toBe(100_000)
      expect(result.current.countCapped).toBe(true)
    } finally {
      queryRows.mockImplementation(answered)
    }
  })

  it("reads another view's windows from its first", async () => {
    let v = newestFirst
    const { result, rerender } = renderHook(() => useTableRows("t", v))
    await waitFor(() => expect(ids(result.current.rows)[0]).toBe("r1199"))
    v = view({})
    rerender()
    await waitFor(() => expect(ids(result.current.rows)[0]).toBe("r0"))
    expect(result.current.rows).toHaveLength(500)
  })
})

// The summary bar (QUERY_STACK_CONTRACT item 8): a view read in windows asks
// the server for what its bar shows, which sums every row the view keeps,
// beside its count, so a window never waits on it.
// Tables L1 (Live Rows #65): each case counts the reads a burst makes.
describe("a view read in windows, live", () => {
  const settle = () => act(async () => void vi.advanceTimersByTime(60))
  const reads = () => queryRows.mock.calls.length

  it("a: reads only the cells a burst named, in one read by id within 50 ms, and no window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    tell({ action: "changed", change_set: "c1", created: [], updated: ["r1100", "r1101"], deleted: [], restored: [], fields: { r1100: ["who"], r1101: ["who"] } })
    tell({ action: "updated", row_id: "r1102", fields: ["who"] })
    await settle()
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    expect(cellsByIds).toHaveBeenCalledWith("t", ["r1100", "r1101", "r1102"], ["who"])
    expect(reads()).toBe(0)
  })

  it("a: asks the bar's sums again only for a cell they sum, never for one they don't (the count is not a window)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    moreFields = [{ id: "note", table_id: "t", name: "Note", type: "text", config: "{}", position: 2 }]
    bundle = bundleNow()
    // The bar as a view has it at first: Who's filled (a person's default), nothing of Item or Note (text).
    const { result } = renderHook(() => useTableRows("t", { ...newestFirst, summary: {} }))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    await waitFor(() => expect(result.current.summaries?.["field:who"]).toEqual({ filled: 42 }))
    const counts = () => queryRows.mock.calls.filter((c) => c[1].count).length
    await act(async () => void vi.advanceTimersByTime(2_100))
    queryRows.mockClear()
    tell({ action: "updated", row_id: "r1100", fields: ["note"] })
    await settle()
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    await act(async () => void vi.advanceTimersByTime(2_100))
    expect(counts()).toBe(0)
    tell({ action: "updated", row_id: "r1101", fields: ["who"] })
    await settle()
    await act(async () => void vi.advanceTimersByTime(2_100))
    await waitFor(() => expect(counts()).toBe(1))
    expect(reads()).toBe(1)
  })

  it("b: drops a row deleted and counts one fewer, reading nothing", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    tell({ action: "deleted", row_id: "r1100" })
    await settle()
    await waitFor(() => expect(ids(result.current.rows)).not.toContain("r1100"))
    expect(result.current.count).toBe(1199)
    expect(rowsByIds).not.toHaveBeenCalled()
    expect(reads()).toBe(0)
    expect(mutate).not.toHaveBeenCalled()
  })

  it("b: reads a row made in a view in the table's own order by id, and counts it, reading no window", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", view({})))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    count = 1201
    tell({ action: "created", row_id: "r1200" })
    await settle()
    await waitFor(() => expect(result.current.count).toBe(1201))
    expect(rowsByIds).toHaveBeenCalledTimes(1)
    expect(rowsByIds).toHaveBeenCalledWith("t", ["r1200"])
    expect(reads()).toBe(0)
    // The bundle isn't read again: its cache only takes rows put back.
    expect(mutate.mock.calls.every((c) => typeof c[0] === "function")).toBe(true)
  })

  it("c: an edit of the field it sorts by reads the row's cells and only the window it moves within", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(400))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    queryRows.mockClear()
    edited.r1100 = "Line 1050.5"
    tell({ action: "changed", change_set: "c2", created: [], updated: ["r1100"], deleted: [], restored: [], fields: { r1100: ["item"] } })
    await settle()
    await waitFor(() => expect(windowsRead()).toEqual([""]))
    expect(cellsByIds).toHaveBeenCalledWith("t", ["r1100"], ["item"])
    expect(reads()).toBe(1)
  })

  it("c: reads on from its next window as the reader scrolls, once the topic back read its run again", async () => {
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    await act(() => result.current.refresh())
    await waitFor(() => expect(windowsRead()).toEqual(["", ""]))
    queryRows.mockClear()
    act(() => result.current.more(400))
    await waitFor(() => expect(windowsRead()).toEqual(["500"]))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
  })

  it("reads the cells a failed read by id named again, by id, with the next message's, never leaving them stale unsaid", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    rowsByIds.mockRejectedValueOnce(new Error("Network Error"))
    tell({ action: "updated", row_id: "r1100", fields: ["who"] })
    await settle()
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    expect(reads()).toBe(0)
    tell({ action: "updated", row_id: "r1101", fields: ["who"] })
    await settle()
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(2))
    expect([...cellsByIds.mock.lastCall![1]].sort(), "the cells it failed to read, and the new message's").toEqual(["r1100", "r1101"])
    expect(reads(), "no window, and no count").toBe(0)
  })

  it("reads the cells a failed read by id named again, by id, once the app is back online with no message since, and shows them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
    try {
      // In the table's order: the edit moves no row, so no window is read for it.
      const { result } = renderHook(() => useTableRows("t", view({})))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      queryRows.mockClear()
      // Offline, the topic still speaks (its socket outlives a short drop): the read of the cell fails.
      onLine.mockReturnValue(false)
      act(() => void window.dispatchEvent(new Event("offline")))
      rowsByIds.mockRejectedValueOnce(new Error("Network Error"))
      edited = { r100: "Booth" }
      tell({ action: "updated", row_id: "r100", fields: ["item"] })
      await settle()
      await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
      expect(reads()).toBe(0)
      const item = () => result.current.rows.find((r) => r.id === "r100")?.values ?? ""
      expect(item()).toContain("Line 100")
      onLine.mockReturnValue(true)
      act(() => void window.dispatchEvent(new Event("online")))
      await waitFor(() => expect(item()).toContain("Booth"))
      await settle()
      expect(rowsByIds, "the cell read again once, by id").toHaveBeenCalledTimes(2)
      expect(cellsByIds).toHaveBeenLastCalledWith("t", ["r100"], ["item"])
      expect(reads(), "no window, and no count").toBe(0)
      expect(result.current.rows).toHaveLength(500)
    } finally {
      onLine.mockRestore()
    }
  })

  it("reads the cells again, by id, when the app is back while the read that fails is still under way, and shows them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
    try {
      const { result } = renderHook(() => useTableRows("t", view({})))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      queryRows.mockClear()
      onLine.mockReturnValue(false)
      act(() => void window.dispatchEvent(new Event("offline")))
      // The read's failure comes only after the app is back (in a browser, its run's chunk is tried again 200-600 ms on).
      let fail = () => {}
      rowsByIds.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error("Network Error")))))
      edited = { r100: "Booth" }
      tell({ action: "updated", row_id: "r100", fields: ["item"] })
      await settle()
      await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
      onLine.mockReturnValue(true)
      act(() => void window.dispatchEvent(new Event("online")))
      await act(async () => fail())
      const item = () => result.current.rows.find((r) => r.id === "r100")?.values ?? ""
      await waitFor(() => expect(item()).toContain("Booth"))
      await settle()
      expect(rowsByIds, "the cell read again once, by id").toHaveBeenCalledTimes(2)
      expect(cellsByIds).toHaveBeenLastCalledWith("t", ["r100"], ["item"])
      expect(reads(), "no window, and no count").toBe(0)
    } finally {
      onLine.mockRestore()
    }
  })

  // CR-234 row 2837 F1: a run read again (a change too big to name) whose windows fail sets missed,
  // and the next message, or the app back online, reads the windows again.
  it("reads its windows again with the next message when the run a change read again failed, and shows the cells it missed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    queryRows.mockClear()
    const item = (id: string) => result.current.rows.find((r) => r.id === id)?.values ?? ""
    down = 1
    edited = { r1100: "Booth" }
    tell({ action: "changed", change_set: "c4", more: true })
    await settle()
    await waitFor(() => expect(windowsFrom()).toEqual([""]))
    await settle()
    expect(item("r1100"), "the run read again failed: the cell is as it was").toContain("Line 1100")
    // A cell no rule reads: alone, it is read by id and reads no window.
    tell({ action: "updated", row_id: "r1101", fields: ["who"] })
    await settle()
    await waitFor(() => expect(item("r1100")).toContain("Booth"))
    expect(windowsFrom(), "the run read again from the first, as far as it was read").toEqual(["", ""])
    expect(rowsByIds, "the windows carry the cell the message named").not.toHaveBeenCalled()
    expect(result.current.rows).toHaveLength(500)
  })

  it("reads its windows again once the app is back online, with no message since, when the run a change read again failed offline", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
    try {
      const { result } = renderHook(() => useTableRows("t", newestFirst))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      queryRows.mockClear()
      const item = (id: string) => result.current.rows.find((r) => r.id === id)?.values ?? ""
      // Offline, the topic still speaks: the run the change reads again fails.
      onLine.mockReturnValue(false)
      act(() => void window.dispatchEvent(new Event("offline")))
      down = 1
      edited = { r1100: "Booth" }
      tell({ action: "changed", change_set: "c5", more: true })
      await settle()
      await waitFor(() => expect(windowsFrom()).toEqual([""]))
      await settle()
      expect(item("r1100")).toContain("Line 1100")
      onLine.mockReturnValue(true)
      act(() => void window.dispatchEvent(new Event("online")))
      await waitFor(() => expect(item("r1100")).toContain("Booth"))
      await settle()
      expect(windowsFrom(), "the run read again once, from the first").toEqual(["", ""])
      expect(rowsByIds).not.toHaveBeenCalled()
      expect(result.current.rows).toHaveLength(500)
    } finally {
      onLine.mockRestore()
    }
  })

  // CR-234 M3: the back listener's unmount guard. Back while a read that fails is under way, then the view
  // goes before it ends: nothing is read for a view no longer there.
  it("reads nothing once the view is gone, when the app came back while its failing read was under way", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true)
    try {
      const { result, unmount } = renderHook(() => useTableRows("t", view({})))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      queryRows.mockClear()
      onLine.mockReturnValue(false)
      act(() => void window.dispatchEvent(new Event("offline")))
      let fail = () => {}
      rowsByIds.mockImplementationOnce(() => new Promise((_, reject) => (fail = () => reject(new Error("Network Error")))))
      tell({ action: "updated", row_id: "r100", fields: ["item"] })
      await settle()
      await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
      onLine.mockReturnValue(true)
      act(() => void window.dispatchEvent(new Event("online")))
      unmount()
      await act(async () => fail())
      await settle()
      expect(rowsByIds, "no read after the view is gone").toHaveBeenCalledTimes(1)
      expect(reads()).toBe(0)
    } finally {
      onLine.mockRestore()
    }
  })

  it("c: never puts a moved row's window into a run that changed while it was read, and reads the run again on the next message", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(400))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    queryRows.mockClear()
    // The window the edited row moves within answers only once the reader has scrolled on, with the row
    // where the server now sorts it (Line 1050.5 falls between Line 1051 and Line 1050).
    let release = () => {}
    const slow = new Promise<void>((r) => (release = r))
    const answerNow = queryRows.getMockImplementation()!
    queryRows.mockImplementationOnce(async (...a) => {
      await slow
      const w = await answerNow(...a)
      const rows = w.rows.filter((r) => r.id !== "r1100")
      rows.splice(rows.findIndex((r) => r.id === "r1050"), 0, w.rows.find((r) => r.id === "r1100")!)
      return { ...w, rows }
    })
    edited.r1100 = "Line 1050.5"
    tell({ action: "changed", change_set: "c3", created: [], updated: ["r1100"], deleted: [], restored: [], fields: { r1100: ["item"] } })
    await settle()
    await waitFor(() => expect(windowsRead()).toEqual([""]))
    act(() => result.current.more(900))
    await waitFor(() => expect(result.current.rows).toHaveLength(1200))
    const held = ids(result.current.rows)
    await act(async () => release())
    await settle()
    expect(ids(result.current.rows)).toEqual(held)
    queryRows.mockClear()
    tell({ action: "updated", row_id: "r1101", fields: ["who"] })
    await settle()
    await waitFor(() => expect(windowsFrom()).toEqual(["", "500", "1000"]))
  })
})

describe("the summary bar of a view read in windows", () => {
  beforeEach(() => {
    moreFields = [
      { id: "cost", table_id: "t", name: "Cost", type: "number", config: "{}", position: 2 },
      { id: "paid", table_id: "t", name: "Paid", type: "checkbox", config: "{}", position: 3 },
    ]
    bundle = bundleNow()
  })
  const summed = (summary: Record<string, SummaryFn>, hidden: string[] = []): RowView => ({ ...newestFirst, summary, hidden })
  const asked = () => queryRows.mock.calls.filter((c) => c[1].count).map((c) => c[1].spec.summaries)

  it("asks for its summaries beside the first window's count, never with a window", async () => {
    const { result } = renderHook(() => useTableRows("t", summed({ cost: "average" }, ["who"])))
    await waitFor(() => expect(result.current.summaries).toEqual({ "field:cost": { average: 42 }, "field:paid": { checked: 42, count: 1200 } }))
    expect(asked()).toEqual([[{ field: "field:cost", fns: ["average"] }, { field: "field:paid", fns: ["checked", "count"] }]])
    expect(queryRows.mock.calls.filter((c) => !c[1].count).map((c) => c[1].spec.summaries)).toEqual([undefined])
  })

  it("asks again for what the reader picks, without reading the windows again", async () => {
    const { result, rerender } = renderHook(({ v }) => useTableRows("t", v), { initialProps: { v: summed({ cost: "average" }, ["who"]) } })
    await waitFor(() => expect(result.current.summaries?.["field:cost"]).toEqual({ average: 42 }))
    rerender({ v: summed({ cost: "max" }, ["paid", "who"]) })
    await waitFor(() => expect(result.current.summaries).toEqual({ "field:cost": { max: 42 } }))
    expect(windowsFrom()).toEqual([""])
  })

  it("sums again once a row someone changed is read, wherever it is in the view", async () => {
    const { result } = renderHook(() => useTableRows("t", summed({})))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    queryRows.mockClear()
    await tell({ action: "updated", row_id: "r3" })
    await waitFor(() => expect(asked()).toHaveLength(1))
    expect(windowsFrom()).toEqual([])
  })

  // CR-62 (summary bar SF1): every settled burst of changes asked for the
  // count and the sums again, each a pass over the whole view.
  it("asks for the sums again at most every 2 s while rows keep changing, and once after, reading each row at once", async () => {
    const { result } = renderHook(() => useTableRows("t", summed({})))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    queryRows.mockClear()
    // Rows the view holds (newest first): each is read again at once.
    await tell({ action: "updated", row_id: "r1199" })
    await waitFor(() => expect(asked()).toHaveLength(1))
    await tell({ action: "updated", row_id: "r1198" })
    await waitFor(() => expect(rowsByIds.mock.calls.at(-1)?.[1]).toEqual(["r1198"]))
    await act(() => new Promise((r) => setTimeout(r, 500)))
    expect(asked()).toHaveLength(1)
    await waitFor(() => expect(asked()).toHaveLength(2), { timeout: 3000 })
  }, 10_000)

  const later = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

  // Tables L1 b (main, 6 Nov): a bulk delete or a paste is a burst of a
  // message a row; the bar's sums are asked once for the burst, never once a
  // row, and no window is read.
  it("asks for the sums at most every 2 s for a stream of 100 rows deleted, and once for a paste of 500 made, never once a row", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", { ...view({}), summary: {} }))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    await later(2_100)
    queryRows.mockClear()
    // A message a row, 10 ms apart: a stream over a second, which a burst no longer waits out (notion-db-16: a burst
    // is read at most 250 ms after its first message, so four bursts). The sums are asked at most every 2 s while
    // rows change, and once after (RESUM_MS): twice for the hundred rows, the first burst's and once after.
    for (let i = 0; i < 100; i++) {
      await tell({ action: "deleted", row_id: `r${i}` })
      await later(10)
    }
    await later(60)
    await waitFor(() => expect(ids(result.current.rows)).not.toContain("r99"))
    await later(5_000)
    expect(asked()).toHaveLength(2)
    expect(rowsByIds).not.toHaveBeenCalled()
    count = 1700
    // A paste's 500 rows, five messages each 2 ms: one burst (200 ms, under a burst's longest wait), one read.
    for (let i = 1200; i < 1700; i++) {
      await tell({ action: "created", row_id: `r${i}` })
      if (i % 5 === 4) await later(2)
    }
    await later(60)
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    await later(5_000)
    expect(rowsByIds.mock.calls[0][1]).toHaveLength(500)
    expect(asked()).toHaveLength(3)
    expect(windowsFrom()).toEqual([])
  })

  // CODE-REVIEWER-858: rows made in a sorted view are placed by reading its windows again (planBurst unplaced), and
  // that read asks the count with the bar's sums. Under a stream (an automation or an agent adding rows), with a burst
  // read at most 250 ms after its first message, that read waits as the sums do: at most every 2 s, and once after.
  it("reads the windows, with the sums, at most every 2 s for a stream of rows made in a sorted view, and once after", async () => {
    const { result } = renderHook(() => useTableRows("t", summed({})))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    // The burst's runner and the view's order (their chunks) fetched first, in real time.
    await tell({ action: "updated", row_id: "r1199" })
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    await act(() => new Promise((r) => setTimeout(r, 100)))
    vi.useFakeTimers()
    await later(2_100)
    queryRows.mockClear()
    count = 1300
    // A row made every 20 ms for 2 s: the stream never pauses for the 50 ms a burst settles in.
    const shown: number[] = [] // the windows read by each 100 ms
    for (let i = 1200; i < 1300; i++) {
      await tell({ action: "created", row_id: `r${i}` })
      await later(20)
      if (i % 5 === 4) shown.push(windowsFrom().length)
    }
    for (let k = 0; k < 30; k++) await later(100)
    // The first burst is read at its longest wait; then at most every 2 s while rows keep coming, and once after.
    expect(shown[2]).toBe(1)
    expect(asked().length, `windows read by each 100 ms: ${shown.join(" ")}; in all ${windowsFrom().length}`).toBeLessThanOrEqual(2)
    expect(windowsFrom().length).toBeLessThanOrEqual(2)
    expect(result.current.count).toBe(1300)
    expect(result.current.rows[0].id).toBe("r1299")
  }, 15_000)

  it("drops each of two rows deleted in two bursts, the second heard while the first's sums are asked", async () => {
    const { result } = renderHook(() => useTableRows("t", { ...view({}), summary: {} }))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    let release = () => {}
    const slow = new Promise<void>((r) => (release = r))
    const answerNow = queryRows.getMockImplementation()!
    queryRows.mockImplementationOnce(async (...a) => slow.then(() => answerNow(...a)))
    await tell({ action: "deleted", row_id: "r0" })
    await waitFor(() => expect(queryRows).toHaveBeenCalledTimes(3))
    await tell({ action: "deleted", row_id: "r1" })
    await act(() => new Promise((r) => setTimeout(r, 100)))
    await act(async () => release())
    await waitFor(() => expect(ids(result.current.rows).slice(0, 2)).toEqual(["r2", "r3"]))
    expect(result.current.rows).toHaveLength(498)
  })

  // V-48: right after a big import, a first window's sums ran past their
  // budget and the server left them out; the view waited for them for good,
  // and its bar said "Sum …" with no end.
  it("says when the server left its sums out, and asks again a little later until they come", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 1
    const { result } = renderHook(() => useTableRows("t", summed({ cost: "average" }, ["who"])))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.summaries).toBeNull()
    expect(result.current.count).toBe(1200)
    await later(4000)
    expect(asked()).toHaveLength(1)
    await later(2000)
    await waitFor(() => expect(result.current.summaries).toEqual({ "field:cost": { average: 42 }, "field:paid": { checked: 42, count: 1200 } }))
    expect(result.current.leftOut).toBe(false)
    expect(asked()).toHaveLength(2)
    expect(windowsFrom()).toEqual([""])
  })

  it("asks again three times at most, each wait three times the last", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 10
    const { result } = renderHook(() => useTableRows("t", summed({ cost: "sum" })))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    // 5 s, 15 s and 45 s after each answer that left them out.
    for (const [wait, early, asks] of [
      [5000, 1000, 2],
      [15_000, 2000, 3],
      [45_000, 5000, 4],
    ]) {
      await later(wait - early)
      expect(asked()).toHaveLength(asks - 1)
      await later(2 * early)
      await waitFor(() => expect(asked()).toHaveLength(asks))
    }
    await later(600_000)
    expect(asked()).toHaveLength(4)
    expect(result.current.leftOut).toBe(true)
    expect(result.current.summaries).toBeNull()
  })

  // V-118 (the live walk at 100k, 30 Oct): the server left the sums out of
  // every count, the three re-asks' too, and the bar said "Sum …" for good,
  // with no reason and nothing to try again, as it did after a reload.
  it("says why, with a Try again, once the last re-ask left its sums out too, and drops it once a count has them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 5
    const { result } = renderHook(() => useTableRows("t", summed({ cost: "sum" })))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.sumsOut).toBeNull()
    expect(result.current.recount).toBeNull()
    for (const wait of [5000, 15_000, 45_000]) await later(wait + 1000)
    await waitFor(() => expect(result.current.sumsOut ?? "").toMatch(/take too long to add up/))
    expect(result.current.summaries).toBeNull()
    expect(asked()).toHaveLength(4)
    // Left out again: the words stay, and nothing asks again by itself.
    act(() => result.current.recount?.())
    expect(result.current.recounting).toBe(true)
    await waitFor(() => expect(result.current.recounting).toBe(false))
    expect(asked()).toHaveLength(5)
    expect(result.current.sumsOut ?? "").toMatch(/take too long to add up/)
    await later(600_000)
    expect(asked()).toHaveLength(5)
    // Added up this time.
    act(() => result.current.recount?.())
    await waitFor(() => expect(result.current.summaries?.["field:cost"]).toEqual({ sum: 42 }))
    expect(result.current.sumsOut).toBeNull()
    expect(result.current.recount).toBeNull()
    expect(asked()).toHaveLength(6)
  })

  it("keeps the sums it shows when they're asked again and left out, then asks a little later", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", summed({})))
    await waitFor(() => expect(result.current.summaries).toBeTruthy())
    const shown = result.current.summaries
    leaveOut = 1
    await tell({ action: "updated", row_id: "r3" })
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.summaries).toBe(shown)
    await later(6000)
    await waitFor(() => expect(result.current.leftOut).toBe(false))
    expect(result.current.summaries).toEqual(shown)
    expect(asked()).toHaveLength(3)
  })

  // CR-76: a re-ask that waits is for the view it was asked for.
  it("drops a re-ask that waits when the reader filters the view, and counts the filtered view at once", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 1
    const whole = summed({ cost: "sum" })
    const { result, rerender } = renderHook(({ v }) => useTableRows("t", v), { initialProps: { v: whole } })
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    await later(2000)
    rerender({ v: { ...whole, rules: { ...whole.rules, filters: [{ field: "item", op: "contains", value: "line 11" }] } } })
    await waitFor(() => expect(result.current.count).toBe(111))
    await waitFor(() => expect(result.current.summaries?.["field:cost"]).toEqual({ sum: 42 }))
    expect(result.current.leftOut).toBe(false)
    await later(600_000)
    // The whole view's one count, then the filtered view's: never the whole view's again.
    expect(queryRows.mock.calls.filter((c) => c[1].count).map((c) => !!c[1].spec.filter)).toEqual([false, true])
  })
})

// Tables V2b: a grouped view's groups lead its order; the server counts every
// group beside its first window, and its windows leave out the rows of the
// groups this reader collapsed, which it still counts.
// airtable-03 (main's call, 29 Oct): a formula's or a rollup's summaries are
// the server's, over every row the reader may see, as a stored field's are. A
// sum the server won't work out is refused in its words for its columns
// alone, and a window it won't read says why, never "Couldn't load the rows".
describe("a formula's summaries, and a window the server refuses, in a view read in windows", () => {
  const WORDS = "This table has too many rows to work out a formula or a rollup over all of them yet"
  beforeEach(() => {
    moreFields = [
      { id: "cost", table_id: "t", name: "Cost", type: "number", config: "{}", position: 2 },
      { id: "calc", table_id: "t", name: "Calc", type: "formula", config: JSON.stringify({ formula: "{Cost} * 2", result: "number" }), position: 3 },
    ]
    bundle = bundleNow()
  })
  const asked = () => queryRows.mock.calls.filter((c) => c[1].count).map((c) => c[1].spec.summaries)
  const summed = (rules: Partial<ViewRules> = {}): RowView => ({ ...view({ sort: [{ field: "item", dir: "desc" }], ...rules }), summary: {}, hidden: ["who"] })
  const both = [
    { field: "field:cost", fns: ["sum"] },
    { field: "field:calc", fns: ["sum"] },
  ]

  it("asks a formula's sums with the rest, beside the first window's count: the server's, over every row the view keeps", async () => {
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.summaries).toEqual({ "field:cost": { sum: 42 }, "field:calc": { sum: 42 } }))
    expect(asked()).toEqual([both])
    expect(result.current.refusedSums).toBeNull()
  })

  it("counts again without a formula's sums the server refuses, so the count and the other sums still answer, and says why for its columns alone", async () => {
    refuseSums = WORDS
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.refusedSums).toEqual({ why: WORDS, fields: ["field:calc"] }))
    expect(result.current.summaries).toEqual({ "field:cost": { sum: 42 } })
    expect(result.current.count).toBe(1200)
    expect(asked()).toEqual([both, [{ field: "field:cost", fns: ["sum"] }]])
    // The view itself is read: only those columns' sums were refused.
    expect(result.current.refused).toBeNull()
    expect(result.current.rows).toHaveLength(500)
  })

  it("says a refused window's own words, not that it couldn't load them, and reads no more windows until the view's rules change", async () => {
    refuseAll = WORDS
    const { result, rerender } = renderHook(({ r }) => useTableRows("t", r), { initialProps: { r: summed() } })
    await waitFor(() => expect(result.current.refused).toBe(WORDS))
    expect(result.current.failed).toBe(false)
    expect(result.current.stopped).toBe(true)
    expect(result.current.rows).toEqual([])
    expect(result.current.count).toBe(0)
    act(() => result.current.more(600))
    expect(windowsFrom()).toEqual([""])
    refuseAll = null
    rerender({ r: summed({ sort: [{ field: "item", dir: "asc" }] }) })
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.refused).toBeNull()
    expect(result.current.stopped).toBe(false)
  })

  // airtable-03b (the live walk at 100k): a sort by a formula the server was
  // still filling was refused, and stayed refused once it was filled.
  it("says how far a formula's fill has got, not a refusal, and reads the view again by itself until it's filled", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    working = [{ done: 30000, total: 100000 }, { done: 80000, total: 100000 }]
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.workingOut).toEqual({ words: filling({ done: 30000, total: 100000 }), done: 30000, total: 100000 }))
    expect(result.current.refused).toBeNull()
    expect(result.current.failed).toBe(false)
    expect(result.current.rows).toEqual([])
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)))
    await waitFor(() => expect(result.current.workingOut?.done).toBe(80000))
    // The next ask waits twice as long (CR-95 M2).
    await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.workingOut).toBeNull()
    expect(result.current.refused).toBeNull()
    expect(result.current.stopped).toBe(false)
  })

  // CR-95 M2: a fill that runs long (or never ends) isn't asked every 2 s for
  // good: each ask waits twice the last, 2, 4, 8, 16, then 30 s at most.
  it("asks again less often the longer a formula's fill runs, at most every 30 s", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    working = Array.from({ length: 7 }, (_, i) => ({ done: (i + 1) * 10000, total: 100000 }))
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.workingOut?.done).toBe(10000))
    const asks = () => windowsFrom().length
    for (const wait of [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]) {
      const before = asks()
      await act(async () => void (await vi.advanceTimersByTimeAsync(wait - 500)))
      expect(asks(), `not asked again before ${wait} ms`).toBe(before)
      await act(async () => void (await vi.advanceTimersByTimeAsync(500)))
      await waitFor(() => expect(asks(), `asked again at ${wait} ms`).toBe(before + 1))
    }
  })

  // CR-95 M2: a hidden tab doesn't ask; shown again, it asks at once.
  it("doesn't ask again while the page is hidden, and asks at once when it's shown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let hidden = false
    const was = Object.getOwnPropertyDescriptor(Document.prototype, "hidden")
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
    try {
      working = [{ done: 30000, total: 100000 }]
      const { result } = renderHook(() => useTableRows("t", summed()))
      await waitFor(() => expect(result.current.workingOut?.done).toBe(30000))
      const before = windowsFrom().length
      hidden = true
      act(() => void document.dispatchEvent(new Event("visibilitychange")))
      await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)))
      expect(windowsFrom().length).toBe(before)
      hidden = false
      act(() => void document.dispatchEvent(new Event("visibilitychange")))
      await act(async () => void (await vi.advanceTimersByTimeAsync(0)))
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      expect(windowsFrom().length).toBe(before + 1)
    } finally {
      delete (document as { hidden?: boolean }).hidden
      if (was) Object.defineProperty(Document.prototype, "hidden", was)
    }
  })

  // DB-42: a read again that fails while the formula is being filled (offline,
  // a 5xx, a timeout) said how far for good and never read again. It says it
  // couldn't load, with Try again, which reads from the first.
  it("says it couldn't load, with Try again, when a read during a fill fails, and reads from the first again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    working = [{ done: 30000, total: 100000 }]
    down = 1
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.workingOut?.done).toBe(30000))
    await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)))
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.workingOut).toBeNull()
    expect(result.current.refused).toBeNull()
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.failed).toBe(false)
    expect(result.current.workingOut).toBeNull()
  })
})

describe("a grouped view read in windows", () => {
  beforeEach(() => {
    moreFields = [{ id: "stage", table_id: "t", name: "Stage", type: "select", config: JSON.stringify({ options: STAGES.map((label) => ({ label })) }), position: 2 }]
    bundle = bundleNow()
  })
  const grouped = (shut?: string[][]): RowView => ({ ...view({ groups: [{ field: "stage", dir: "asc" }] }), shut })
  const counts = () => queryRows.mock.calls.filter((c) => c[1].count)
  const windowGroups = () => queryRows.mock.calls.filter((c) => !c[1].count).map((c) => c[1].spec.groups)
  const everyGroup = [
    { key: ["Won"], count: 400 },
    { key: ["Lost"], count: 400 },
    { key: ["Open"], count: 400 },
  ]

  it("counts its groups beside its first window, and reads its windows without the groups collapsed", async () => {
    const { result } = renderHook(() => useTableRows("t", grouped([["Won"]])))
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r1", "r4"])
    // Every row is the view's, a collapsed group's too.
    expect(result.current.count).toBe(1200)
    expect(counts().map((c) => c[1].spec.groups)).toEqual([[{ field: "field:stage" }]])
    expect(windowGroups()).toEqual([[{ field: "field:stage", collapsed: ['["Won"]'] }]])
    expect(result.current.shutRead).toEqual([["Won"]])
  })

  it("reads its windows again as the reader collapses a group, without counting again, and keeps the rows read until they come", async () => {
    const { result, rerender } = renderHook(({ v }) => useTableRows("t", v), { initialProps: { v: grouped() } })
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    const answer = queryRows.getMockImplementation()!
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    queryRows.mockImplementationOnce(async (...a) => {
      await held
      return answer(...a)
    })
    rerender({ v: grouped([["Won"]]) })
    await waitFor(() => expect(windowGroups()).toHaveLength(2))
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r0", "r3"])
    expect(result.current.shutRead).toEqual([])
    await act(async () => release())
    await waitFor(() => expect(result.current.shutRead).toEqual([["Won"]]))
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r1", "r4"])
    expect(result.current.groups).toEqual(everyGroup)
    expect(counts()).toHaveLength(1)
  })

  // CR-62 (V2b SF1): the server takes at most 1,000 groups collapsed a level
  // (QuerySpec MaxGroupCounts) and refuses the window past that.
  it("leaves out the last 1,000 groups collapsed a level at most, as many as the server takes", async () => {
    const many = Array.from({ length: 1200 }, (_, i) => [`G${i}`])
    renderHook(() => useTableRows("t", grouped(many)))
    await waitFor(() => expect(windowGroups()).toHaveLength(1))
    const collapsed = windowGroups()[0]?.[0]?.collapsed ?? []
    expect(collapsed).toHaveLength(1000)
    expect(collapsed[0]).toBe(JSON.stringify(["G200"]))
  })

  it("keeps its rows, in their groups' order, and says why when the server won't count its groups", async () => {
    refuse = "grouped this way, the rows fall into more than 1000 groups"
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.refused).toBe(refuse))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(ids(result.current.rows).slice(0, 2)).toEqual(["r0", "r3"])
    expect(result.current.groups).toBeNull()
  })

  // V-48: a first count past its budget left the groups out too, and a
  // grouping the server won't count showed neither its groups nor why.
  it("asks again a little later when the server left its groups out, and shows them then", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 1
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.groups).toBeNull()
    await act(async () => void vi.advanceTimersByTime(6000))
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    expect(result.current.leftOut).toBe(false)
    expect(counts()).toHaveLength(2)
  })

  it("says why, when the server left its groups out and then won't count them", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 1
    refuse = "grouped this way, the rows fall into more than 1000 groups"
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.refused).toBeNull()
    await act(async () => void vi.advanceTimersByTime(6000))
    await waitFor(() => expect(result.current.refused).toBe(refuse))
    expect(result.current.groups).toBeNull()
  })

  // CR-76 MF1: when every count left the groups out, the three re-asks' too,
  // the grid drew rows on their way for good: no rows, no reason.
  it("shows its rows ungrouped, and says why, once the last re-ask left its groups out too", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 10
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    for (const [wait, asks] of [
      [5000, 2],
      [15_000, 3],
      [45_000, 4],
    ]) {
      expect(result.current.refused).toBeNull()
      await act(async () => void vi.advanceTimersByTime(wait + 1000))
      await waitFor(() => expect(counts()).toHaveLength(asks))
    }
    await waitFor(() => expect(result.current.refused ?? "").toMatch(/ungrouped/))
    expect(result.current.groups).toBeNull()
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
  })

  it("groups its rows again, and drops what it said, once a later count has the groups", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 4
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    for (const wait of [5000, 15_000, 45_000]) await act(async () => void vi.advanceTimersByTime(wait + 1000))
    await waitFor(() => expect(result.current.refused ?? "").toMatch(/ungrouped/))
    // A row someone changed counts the view again, and this count has them.
    await tell({ action: "updated", row_id: "r3" })
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    expect(result.current.refused).toBeNull()
    expect(result.current.leftOut).toBe(false)
  })

  // DB-29: the notice's Try again counts once, at once.
  it("counts once when the reader tries again: the notice stays while it's left out, and the groups come when they're counted", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 5
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    expect(result.current.recount).toBeNull()
    for (const wait of [5000, 15_000, 45_000]) await act(async () => void vi.advanceTimersByTime(wait + 1000))
    await waitFor(() => expect(result.current.recount).toBeTruthy())
    // Left out again: the rows stay ungrouped, and nothing asks again by itself.
    act(() => result.current.recount?.())
    expect(result.current.recounting).toBe(true)
    await waitFor(() => expect(result.current.recounting).toBe(false))
    expect(counts()).toHaveLength(5)
    expect(result.current.refused ?? "").toMatch(/ungrouped/)
    await act(async () => void vi.advanceTimersByTime(600_000))
    expect(counts()).toHaveLength(5)
    // Counted this time.
    act(() => result.current.recount?.())
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    expect(result.current.refused).toBeNull()
    expect(result.current.recount).toBeNull()
    expect(counts()).toHaveLength(6)
  })

  it("reads its windows again, without counting again, when a row someone changed moves to another group", async () => {
    const { result } = renderHook(() => useTableRows("t", grouped()))
    await waitFor(() => expect(result.current.groups).toEqual(everyGroup))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    staged = { r0: "Lost" }
    queryRows.mockClear()
    await tell({ action: "updated", row_id: "r0" })
    await waitFor(() => expect(ids(result.current.rows)[0]).toBe("r3"))
    expect(result.current.groups).toEqual([
      { key: ["Won"], count: 399 },
      { key: ["Lost"], count: 401 },
      { key: ["Open"], count: 400 },
    ])
    expect(counts()).toHaveLength(1)
    expect(windowsFrom()).toEqual([""])
  })

  it("never draws the table's own first page while its first window comes", () => {
    const { result } = renderHook(() => useTableRows("t", grouped()))
    expect(result.current.rows).toHaveLength(0)
  })
})

// V-124: a formula's or a rollup's fill says on the table's topic when it ends
// ({"action": "computed", "fields": [ids]}, business/RowQuery announceFilled).
// A view the server held for the fill reads again at once, not at its next
// wait (2 s doubling to 30 s, still the fallback), and sums the server left
// out or refused are asked again at once. Nothing else is read: a read works a
// formula's cells out as it reads them.
describe("a formula's fill that ends, heard on the table's topic, in a view read in windows", () => {
  beforeEach(() => {
    moreFields = [
      { id: "cost", table_id: "t", name: "Cost", type: "number", config: "{}", position: 2 },
      { id: "calc", table_id: "t", name: "Calc", type: "formula", config: JSON.stringify({ formula: "{Cost} * 2", result: "number" }), position: 3 },
    ]
    bundle = bundleNow()
  })
  const asked = () => queryRows.mock.calls.filter((c) => c[1].count).map((c) => c[1].spec.summaries)
  const summed = (): RowView => ({ ...newestFirst, summary: {}, hidden: ["who"] })
  const both = { "field:cost": { sum: 42 }, "field:calc": { sum: 42 } }
  const filled = () => tell({ action: "computed", fields: ["calc"] })
  const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
  // Past the topic's settle (HEARD_SETTLE_MS, 300 ms), short of a fill's first wait (WORKING_AGAIN_MS, 2 s).
  const settle = () => later(500)

  it("reads a view the server held for the fill again at once, from its first window, and nothing else", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    working = [{ done: 30000, total: 100000 }]
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.workingOut?.done).toBe(30000))
    expect(windowsFrom()).toEqual([""])
    await filled()
    await settle()
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    expect(result.current.workingOut).toBeNull()
    expect(windowsFrom()).toEqual(["", ""])
    expect(mutate).not.toHaveBeenCalled()
  })

  it("reads nothing in a view the server didn't hold: its rows were worked out as they were read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    await waitFor(() => expect(result.current.summaries).toEqual(both))
    queryRows.mockClear()
    await filled()
    await settle()
    expect(queryRows).not.toHaveBeenCalled()
    expect(rowsByIds).not.toHaveBeenCalled()
    expect(mutate).not.toHaveBeenCalled()
    expect(result.current.rows).toHaveLength(500)
  })

  it("asks again at once for the sums the server left out, without reading the windows again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 1
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    await filled()
    await settle()
    await waitFor(() => expect(result.current.summaries).toEqual(both))
    expect(result.current.leftOut).toBe(false)
    expect(asked()).toHaveLength(2)
    expect(windowsFrom()).toEqual([""])
    expect(mutate).not.toHaveBeenCalled()
  })

  it("asks again at once for sums left out past the last re-ask, and drops the notice once they come", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    leaveOut = 4
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.leftOut).toBe(true))
    for (const wait of [5000, 15_000, 45_000]) await later(wait + 1000)
    await waitFor(() => expect(result.current.sumsOut ?? "").toMatch(/take too long to add up/))
    expect(asked()).toHaveLength(4)
    await filled()
    await settle()
    await waitFor(() => expect(result.current.summaries).toEqual(both))
    expect(result.current.sumsOut).toBeNull()
    expect(asked()).toHaveLength(5)
    expect(windowsFrom()).toEqual([""])
    expect(mutate).not.toHaveBeenCalled()
  })

  // A count that sums a formula still being filled is refused in the fill's
  // words (the server's 422 working_out), and the view itself isn't held: it
  // doesn't sort, filter or group by the formula.
  it("asks again at once for a formula's sums the server refused while it filled, without reading the windows again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const words = "Calc is being worked out over 100,000 rows: 40% done"
    refuseSums = words
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.refusedSums).toEqual({ why: words, fields: ["field:calc"] }))
    expect(result.current.summaries).toEqual({ "field:cost": { sum: 42 } })
    expect(result.current.workingOut).toBeNull()
    refuseSums = null
    await filled()
    await settle()
    await waitFor(() => expect(result.current.refusedSums).toBeNull())
    expect(result.current.summaries).toEqual(both)
    const sums = [
      { field: "field:cost", fns: ["sum"] },
      { field: "field:calc", fns: ["sum"] },
    ]
    expect(asked()).toEqual([sums, [sums[0]], sums])
    expect(windowsFrom()).toEqual([""])
    expect(mutate).not.toHaveBeenCalled()
  })

  // A count asked while the formula filled can still be on its way when the
  // end is heard: here a row someone added meanwhile reads the windows again
  // and counts them, refused. The count asked once the end is heard waits for
  // it, so the older answer never lands over the newer one and leaves the
  // fill's words standing for good.
  it("never lets a count asked while the formula filled land over the one asked once its end is heard", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const words = "Calc is being worked out over 100,000 rows: 40% done"
    refuseSums = words
    const answered = queryRows.getMockImplementation()!
    // Each count is worked out when it's asked, and answered when let through.
    const pending: (() => void)[] = []
    queryRows.mockImplementation((t, body, signal) => {
      const answer = answered(t, body, signal)
      if (!body.count) return answer
      answer.catch(() => {})
      return new Promise<RowsWindow>((resolve, reject) => pending.push(() => void answer.then(resolve, reject)))
    })
    // Lets the counts asked through, in turn, until none is left to answer.
    const letThrough = async (first: "newest" | "oldest") => {
      for (let i = 0; i < 12; i++) {
        await later(50)
        const next = first === "newest" ? pending.pop() : pending.shift()
        if (!next) return
        await act(async () => next())
      }
    }
    try {
      const { result } = renderHook(() => useTableRows("t", summed()))
      await letThrough("oldest")
      await waitFor(() => expect(result.current.refusedSums).toEqual({ why: words, fields: ["field:calc"] }))
      await tell({ action: "created", row_id: "r-new" })
      await settle()
      await waitFor(() => expect(pending).toHaveLength(1))
      refuseSums = null
      await filled()
      await settle()
      await letThrough("newest")
      await waitFor(() => expect(result.current.refusedSums).toBeNull())
      expect(result.current.summaries).toEqual(both)
    } finally {
      queryRows.mockImplementation(answered)
    }
  })

  // CR-95 M2 holds: a hidden page asks nothing, and asks at once when it's shown.
  it("reads nothing while the page is hidden when the fill ends, and reads at once when it's shown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let hidden = false
    const was = Object.getOwnPropertyDescriptor(Document.prototype, "hidden")
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden })
    try {
      working = [{ done: 30000, total: 100000 }]
      const { result } = renderHook(() => useTableRows("t", summed()))
      await waitFor(() => expect(result.current.workingOut?.done).toBe(30000))
      hidden = true
      act(() => void document.dispatchEvent(new Event("visibilitychange")))
      await filled()
      await later(120_000)
      expect(windowsFrom()).toEqual([""])
      expect(mutate).not.toHaveBeenCalled()
      hidden = false
      act(() => void document.dispatchEvent(new Event("visibilitychange")))
      await later(0)
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      expect(windowsFrom()).toEqual(["", ""])
    } finally {
      delete (document as { hidden?: boolean }).hidden
      if (was) Object.defineProperty(Document.prototype, "hidden", was)
    }
  })

  // A hold misses a fill's end only when it was heard after the read the
  // server refused went out: one heard before that read is in its answer.
  it("waits as usual when a hold starts after a fill heard while the view wasn't held", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result, rerender } = renderHook((p: { v: RowView }) => useTableRows("t", p.v), { initialProps: { v: summed() } })
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    await filled()
    await settle()
    queryRows.mockClear()
    working = [{ done: 30000, total: 100000 }]
    rerender({ v: { ...summed(), rules: { ...summed().rules, sort: [{ field: "item", dir: "asc" }] } } })
    await waitFor(() => expect(windowsFrom()).toEqual([""]))
    await settle()
    expect(windowsFrom()).toEqual([""])
    expect(result.current.workingOut?.done).toBe(30000)
  })

  it("reads at once when the fill's end is heard while the read the server refuses is on its way", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    working = [{ done: 30000, total: 100000 }]
    const answered = queryRows.getMockImplementation()!
    let release: (() => void) | null = null
    // The first window is worked out when it's asked, and answered when let through.
    queryRows.mockImplementation((t, body, signal) => {
      const answer = answered(t, body, signal)
      if (body.count || release) return answer
      answer.catch(() => {})
      return new Promise<RowsWindow>((resolve, reject) => {
        release = () => void answer.then(resolve, reject)
      })
    })
    try {
      const { result } = renderHook(() => useTableRows("t", summed()))
      await waitFor(() => expect(release).not.toBeNull())
      await filled()
      await settle()
      await act(async () => release?.())
      await settle()
      expect(windowsFrom()).toEqual(["", ""])
      await waitFor(() => expect(result.current.rows).toHaveLength(500))
      expect(result.current.workingOut).toBeNull()
    } finally {
      queryRows.mockImplementation(answered)
    }
  })

  // A fill of a formula the bar doesn't sum leaves the refused sums waiting
  // for their own: asked again, they'd be refused again.
  it("asks nothing again for refused sums when the fill heard is of a formula the bar doesn't sum", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    moreFields = [...moreFields, { id: "twice", table_id: "t", name: "Twice", type: "formula", config: JSON.stringify({ formula: "{Calc} * 2", result: "number" }), position: 4 }]
    bundle = bundleNow()
    const words = "Calc is being worked out over 100,000 rows: 40% done"
    refuseSums = words
    const { result } = renderHook(() => useTableRows("t", { ...summed(), hidden: ["who", "twice"] }))
    await waitFor(() => expect(result.current.refusedSums).toEqual({ why: words, fields: ["field:calc"] }))
    const counts = asked().length
    await tell({ action: "computed", fields: ["twice"] })
    await settle()
    await later(2500)
    expect(asked()).toHaveLength(counts)
    expect(result.current.refusedSums).toEqual({ why: words, fields: ["field:calc"] })
    expect(windowsFrom()).toEqual([""])
  })

  it("asks again for refused sums when the fill's end names no fields", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const words = "Calc is being worked out over 100,000 rows: 40% done"
    refuseSums = words
    const { result } = renderHook(() => useTableRows("t", summed()))
    await waitFor(() => expect(result.current.refusedSums).toEqual({ why: words, fields: ["field:calc"] }))
    refuseSums = null
    await tell({ action: "computed" })
    await settle()
    await waitFor(() => expect(result.current.refusedSums).toBeNull())
    expect(result.current.summaries).toEqual(both)
    expect(windowsFrom()).toEqual([""])
  })

  // The sums were answered before the fill began (a fill the sweep runs says
  // nothing as it starts). A row added meanwhile is counted, refused, and
  // that count is still on its way when the fill's end is heard: nothing
  // waited on the end then, so the refusal that lands after it asks again.
  it("asks again for sums a count on its way refused when the fill's end was heard", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const answered = queryRows.getMockImplementation()!
    const pending: (() => void)[] = []
    try {
      const { result } = renderHook(() => useTableRows("t", summed()))
      await waitFor(() => expect(result.current.summaries).toEqual(both))
      const words = "Calc is being worked out over 100,000 rows: 40% done"
      refuseSums = words
      queryRows.mockImplementation((t, body, signal) => {
        const answer = answered(t, body, signal)
        if (!body.count) return answer
        answer.catch(() => {})
        return new Promise<RowsWindow>((resolve, reject) => pending.push(() => void answer.then(resolve, reject)))
      })
      await tell({ action: "created", row_id: "r-new" })
      await settle()
      await waitFor(() => expect(pending).toHaveLength(1))
      refuseSums = null
      await filled()
      await settle()
      // Every count asked, let through oldest first, past the re-ask's spacing (RESUM_MS).
      for (let i = 0; i < 40; i++) {
        await later(100)
        const next = pending.shift()
        if (next) await act(async () => next())
      }
      await waitFor(() => expect(result.current.refusedSums).toBeNull())
      expect(result.current.summaries).toEqual(both)
    } finally {
      queryRows.mockImplementation(answered)
    }
  })
})

// notion-db-16 (CODE-REVIEWER-856): the page's own write, whose answer it put, in a view read in windows. put()
// neither places a row nor asks the bar again: the write's own message is read as anyone's, so its run does both.
describe("the page's own write in a view read in windows", () => {
  const settle = () => act(async () => void vi.advanceTimersByTime(60))
  it("asks the bar's sums again for its own edit of a cell they sum", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", { ...newestFirst, summary: {} }))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    await waitFor(() => expect(result.current.summaries?.["field:who"]).toEqual({ filled: 42 }))
    const counts = () => queryRows.mock.calls.filter((c) => c[1].count).length
    await act(async () => void vi.advanceTimersByTime(2_100))
    queryRows.mockClear()
    act(() => result.current.put([{ ...rowAt(1101), updated_at: "now", change_set: "cs-own" } as TableRow]))
    tell({ action: "updated", row_id: "r1101", fields: ["who"], change_set: "cs-own" })
    await settle()
    await act(async () => void vi.advanceTimersByTime(2_100))
    await waitFor(() => expect(counts()).toBe(1))
  })
  it("reads the window its own edit of the field it sorts by moves the row within", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    act(() => result.current.more(400))
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    queryRows.mockClear()
    edited.r1100 = "Line 1050.5"
    act(() => result.current.put([{ ...rowAt(1100), change_set: "cs-own" } as TableRow]))
    tell({ action: "updated", row_id: "r1100", fields: ["item"], change_set: "cs-own" })
    await settle()
    await waitFor(() => expect(windowsRead()).toEqual([""]))
  })
})

// CODE-REVIEWER-858: an older read of the cells a message named, in a view read in windows. Sam's change is heard and
// its cells read; that read ran before Priya's write committed, but its answer comes after her write's answer
// (version 2) was put. The view's run keeps the row held, as the rows held do (putFresh), not the older cells.
describe("an older read in a view read in windows", () => {
  it("keeps the row held, written since, when an older read of the cells a message named comes after it", async () => {
    const { result } = renderHook(() => useTableRows("t", newestFirst))
    await waitFor(() => expect(result.current.rows).toHaveLength(500))
    const stage = () => JSON.parse(result.current.rows.find((r) => r.id === "r1101")?.values ?? "{}").stage
    let answer: (a: { rows: TableRow[]; cells: boolean }) => void = () => undefined
    cellsByIds.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    tell({ action: "updated", row_id: "r1101", fields: ["stage"], change_set: "cs-sam" })
    await waitFor(() => expect(cellsByIds).toHaveBeenCalledTimes(1))
    staged.r1101 = "Mine"
    act(() => result.current.put([{ ...rowAt(1101), version: 2, change_set: "cs-mine" }]))
    expect(stage()).toBe("Mine")
    await act(async () => answer({ rows: [{ ...rowAt(1101), values: JSON.stringify({ stage: "Sam" }), updated_at: "older", version: 1 }], cells: true }))
    await act(() => new Promise((r) => setTimeout(r, 100)))
    expect(stage()).toBe("Mine")
  })
})
