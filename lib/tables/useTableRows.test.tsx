import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import type { TableBundle, TableRow } from "@/services/tableService"

// A table of `count` rows on a fake server: the bundle carries the first
// 500, the rows endpoint pages the rest, and a live message is passed in.
let count = 1200
let edited: Record<string, string> = {}
const rowAt = (i: number): TableRow => ({ id: `r${i}`, table_id: "t", position: i, created_at: "", updated_at: edited[`r${i}`] ?? "", values: JSON.stringify({ item: edited[`r${i}`] ?? `Line ${i}` }) })
const bundleNow = (): { data: TableBundle } => ({
  data: {
    table: { id: "t", name: "Big", visibility: "workspace", created_by: "", created_at: "", updated_at: "" },
    fields: [{ id: "item", table_id: "t", name: "Item", type: "text", config: "{}", position: 0 }],
    views: [],
    rows: Array.from({ length: Math.min(count, 500) }, (_, i) => rowAt(i)),
    can_manage: true,
    mqtt_topic: "table/t",
    rows_truncated: count > 500,
    row_count: count,
  },
})
let bundle = bundleNow()
// SWR's mutate: with no argument the bundle is read again; with a function,
// the cached bundle is changed in place (useTableRows' put), with no read.
const mutate = vi.fn(async (change?: (d: typeof bundle) => typeof bundle) => {
  bundle = typeof change === "function" ? change(bundle) : bundleNow()
  return bundle
})
/** How many times the whole bundle was read again. */
const refetches = () => mutate.mock.calls.filter((c) => typeof c[0] !== "function").length
const listRows = vi.fn<(t: string, offset: number, limit: number, signal?: AbortSignal) => Promise<TableRow[]>>(async (_t, offset, limit) => Array.from({ length: Math.max(0, Math.min(limit, count - offset)) }, (_, i) => rowAt(offset + i)))
const rowsByIds = vi.fn<(t: string, ids: string[]) => Promise<TableRow[]>>(async (_t, ids) => ids.map((id) => rowAt(Number(id.slice(1)))))
// A read of the cells a message named (tables L1): the rows rowsByIds reads, as cells.
const cellsByIds = vi.fn<(t: string, ids: string[], fields: readonly string[]) => Promise<{ rows: TableRow[]; cells: boolean }>>(async (t, ids) => ({ rows: await rowsByIds(t, ids), cells: true }))
let heard: ((m: string) => void) | undefined

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: bundle, isLoading: false, isError: undefined, mutate }) }))
vi.mock("@/hooks/useMqttTopic", () => ({ useMqttTopic: ({ onMessage }: { onMessage: (m: string) => void }) => void (heard = onMessage) }))
vi.mock("@/services/tableService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableService")>()),
  listRows: (...a: Parameters<typeof listRows>) => listRows(...a),
  rowsByIds: (...a: Parameters<typeof rowsByIds>) => rowsByIds(...a),
  cellsByIds: (...a: Parameters<typeof cellsByIds>) => cellsByIds(...a),
}))

import { ROWS_HELD_MAX, useTableRows } from "@/lib/tables/useTableRows"

beforeEach(() => {
  count = 1200
  edited = {}
  bundle = bundleNow()
})
afterEach(() => {
  cleanup()
  mutate.mockClear()
  listRows.mockClear()
  rowsByIds.mockClear()
  cellsByIds.mockClear()
})

const tell = (data: Record<string, unknown>) => act(() => heard?.(JSON.stringify({ type: 9, data })))

describe("the rows a table's page holds", () => {
  it("holds the bundle's first 500 and says how many there are in all", () => {
    const { result } = renderHook(() => useTableRows("t"))
    expect(result.current.rows).toHaveLength(500)
    expect(result.current.total).toBe(1200)
    expect(result.current.complete).toBe(false)
    expect(listRows).not.toHaveBeenCalled()
  })

  it("reads a page more as the grid nears the end, then the rest", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    expect(listRows).toHaveBeenCalledWith("t", 500, 500, expect.any(AbortSignal))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(result.current.rows.map((r) => r.id).at(-1)).toBe("r1199")
  })

  it("reads up to 10,000 for a board, a filter or a search, and past that only when asked", async () => {
    count = 10600
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.all())
    await waitFor(() => expect(result.current.rows).toHaveLength(ROWS_HELD_MAX))
    expect(result.current.complete).toBe(false)
    expect(result.current.capped).toBe(true)
    act(() => result.current.all(true))
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(result.current.capped).toBe(false)
    expect(result.current.rows).toHaveLength(10600)
    expect(new Set(result.current.rows.map((r) => r.id)).size).toBe(10600)
  })

  it("asks again for only the row someone changed, by its id", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    edited.r700 = "Changed elsewhere"
    tell({ action: "updated", row_id: "r700" })
    await waitFor(() => expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Changed elsewhere"))
    expect(rowsByIds.mock.calls).toEqual([["t", ["r700"]]])
    expect(listRows).not.toHaveBeenCalled()
    expect(refetches()).toBe(0)
  })

  // FLUIDITY-LEAD, 20 Oct: a row in the bundle's page read the whole bundle
  // again, a 534 ms long task at 100,000 rows.
  it("reads a changed row in the bundle's own page alone too, and changes the bundle in place", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    edited.r3 = "Changed elsewhere"
    tell({ action: "updated", row_id: "r3" })
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r3"]]]))
    expect(refetches()).toBe(0)
    expect(bundle.data.rows[3].values).toContain("Changed elsewhere")
    expect(result.current.rows).toHaveLength(500)
  })

  it("puts a saved row where it's held, with no read at all", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    const saved = (i: number) => ({ ...rowAt(i), updated_at: "now", values: JSON.stringify({ item: `Saved ${i}` }) })
    act(() => result.current.put([saved(3), saved(700), saved(5000)]))
    await waitFor(() => expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Saved 700"))
    expect(bundle.data.rows[3].values).toContain("Saved 3")
    // A row not held stays unheld.
    expect(result.current.rows.find((r) => r.id === "r5000")).toBeUndefined()
    expect(refetches()).toBe(0)
    expect(listRows).not.toHaveBeenCalled()
    expect(rowsByIds).not.toHaveBeenCalled()
  })

  // notion-db-16: the page that made a write put its answer; the write's own
  // live message names its change set, and reads nothing back (no echo).
  it("reads nothing back for its own write, put from its answer, and still reads another's", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    const answer = { ...rowAt(700), updated_at: "now", values: JSON.stringify({ item: "Mine" }), change_set: "cs-mine" }
    act(() => result.current.put([answer]))
    // Its message, heard after its answer was put (or before, inside the burst): no read.
    tell({ action: "updated", row_id: "r700", change_set: "cs-mine" })
    tell({ action: "changed", change_set: "cs-mine", created: [], updated: ["r700"], deleted: [], restored: [], fields: {} })
    await new Promise((r) => setTimeout(r, 150))
    expect(rowsByIds).not.toHaveBeenCalled()
    expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Mine")
    // Someone else's change to the same row in the same burst as an echo: read, by its id.
    edited.r700 = "Theirs"
    tell({ action: "updated", row_id: "r700", change_set: "cs-mine" })
    tell({ action: "updated", row_id: "r700", change_set: "cs-theirs" })
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r700"]]]))
    await waitFor(() => expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Theirs"))
    // A message with no change set (a server before), or one of the same row's comments, is read as before.
    rowsByIds.mockClear()
    tell({ action: "updated", row_id: "r700" })
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r700"]]]))
    expect(refetches()).toBe(0)
  })

  it("reads its own write that it didn't put (another tab's, or a batch's), as anyone's", async () => {
    renderHook(() => useTableRows("t"))
    edited.r3 = "From my other tab"
    tell({ action: "updated", row_id: "r3", change_set: "cs-other-tab" })
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r3"]]]))
    expect(bundle.data.rows[3].values).toContain("From my other tab")
  })

  // A row's threads changed (business/TableComments): the row is read again
  // by its id for its comment count, whatever shows its threads is told, and
  // nothing else is read.
  it("asks again for only the row someone commented on, and tells its threads", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    const { onRowComments } = await import("@/lib/tables/rowComments")
    const told = vi.fn()
    const stop = onRowComments("r700", told)
    tell({ action: "comments", row_id: "r700", thread_id: "th1", event: "thread.created" })
    expect(told).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r700"]]]))
    expect(listRows).not.toHaveBeenCalled()
    expect(refetches()).toBe(0)
    stop()
  })

  // An AI fill moving on (TABLES-LEAD-26): each cell it writes comes as its
  // own "updated", so its progress reads nothing again; whatever shows the
  // fill's progress hears it.
  it("reads nothing again for an AI fill's progress, and tells whatever shows it", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    const { onAIFill } = await import("@/lib/tables/aiFills")
    const told = vi.fn()
    const stop = onAIFill("t", told)
    const fill = { id: "f1", table_id: "t", field_id: "summary", total: 3200, asked: 340, filled: 338, state: "running" }
    tell({ action: "ai_fill", fill })
    expect(told).toHaveBeenCalledWith(fill)
    await new Promise((r) => setTimeout(r, 400))
    expect(listRows).not.toHaveBeenCalled()
    expect(rowsByIds).not.toHaveBeenCalled()
    expect(refetches()).toBe(0)
    stop()
  })

  // A row given a page (tables T2): the row is read again by its id, for its
  // page, and nothing else.
  it("asks again for only the row someone gave a page", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    tell({ action: "page", row_id: "r700", page: "d1" })
    await waitFor(() => expect(rowsByIds.mock.calls).toEqual([["t", ["r700"]]]))
    expect(listRows).not.toHaveBeenCalled()
    expect(refetches()).toBe(0)
  })

  // Tables L1: a delete reads nothing; the row leaves where it's held.
  it("drops a row deleted where it's held, alone or in a change of many, reading nothing", async () => {
    // (The page held past the bundle's draws again: this test's bundle doesn't, as SWR's would.)
    for (const said of [{ action: "deleted", row_id: "r600" }, { action: "changed", change_set: "cs", created: [], updated: [], deleted: ["r3", "r600"], restored: [] }]) {
      const { result, unmount } = renderHook(() => useTableRows("t"))
      act(() => result.current.more())
      await waitFor(() => expect(result.current.rows).toHaveLength(1000))
      mutate.mockClear()
      listRows.mockClear()
      rowsByIds.mockClear()
      tell(said)
      await waitFor(() => expect(result.current.rows.map((r) => r.id)).not.toContain("r600"))
      if (said.action === "changed") expect(result.current.rows.map((r) => r.id)).not.toContain("r3")
      expect(result.current.rows.length).toBe(said.action === "deleted" ? 999 : 998)
      expect(refetches()).toBe(0)
      expect(rowsByIds).not.toHaveBeenCalled()
      // No page held is read again: the page reads on only to the rows it holds (here the 1,000th, from 999).
      await waitFor(() => expect(listRows.mock.calls.map((c) => c[1])).toEqual([1000 - (said.action === "deleted" ? 1 : 2)]))
      unmount()
    }
  })

  // The row ledger (A2): a change of many rows is one live message naming them.
  it("asks again for only the pages holding rows a change of many only changed", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    edited.r600 = "Pasted"
    edited.r650 = "Pasted"
    tell({ action: "changed", change_set: "cs", created: [], updated: ["r600", "r650"], deleted: [], restored: [] })
    await waitFor(() => expect(result.current.rows.find((r) => r.id === "r650")?.values).toContain("Pasted"))
    expect(rowsByIds.mock.calls).toEqual([["t", ["r600", "r650"]]])
    expect(listRows).not.toHaveBeenCalled()
    expect(refetches()).toBe(0)
  })

  it("asks again for everything held when a change of many made, deleted, brought back or moved rows", async () => {
    for (const change of [{ created: ["r1200"] }, { restored: ["r3"] }, { updated: ["r3"], moved: true }, { updated: ["r3"], more: true }]) {
      const { result, unmount } = renderHook(() => useTableRows("t"))
      act(() => result.current.more())
      await waitFor(() => expect(result.current.rows).toHaveLength(1000))
      mutate.mockClear()
      listRows.mockClear()
      tell({ action: "changed", change_set: "cs", created: [], updated: [], deleted: [], restored: [], ...change })
      await waitFor(() => expect(refetches()).toBe(1))
      await waitFor(() => expect(listRows).toHaveBeenCalledWith("t", 500, 500))
      unmount()
    }
  })

  it("asks for the bundle alone when a row is added or the table renamed", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    tell({ action: "table" })
    await waitFor(() => expect(refetches()).toBe(1))
    expect(listRows).not.toHaveBeenCalled()
  })

  it("asks for the bundle alone when who edits the table changes, so an open page turns editable or View only (V-170)", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    listRows.mockClear()
    tell({ action: "editing" })
    await waitFor(() => expect(refetches()).toBe(1))
    expect(listRows).not.toHaveBeenCalled()
  })

  it("reads through to a row added here, which is the table's last", async () => {
    const { result, rerender } = renderHook(() => useTableRows("t"))
    count = 1201
    let held: boolean | undefined
    act(() => void (held = result.current.reveal([rowAt(1200)])))
    expect(held).toBe(true)
    await waitFor(() => expect(mutate).toHaveBeenCalled())
    rerender()
    await waitFor(() => expect(result.current.rows.some((r) => r.id === "r1200")).toBe(true))
    expect(result.current.complete).toBe(true)
  })

  // The audit's repro: a board's new card on a 100,000-row table read every
  // row to reach it, about 99,500 in 199 requests.
  it("reads no row more for one added past the first 10,000, and says it won't be held", async () => {
    count = 12000
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.all())
    await waitFor(() => expect(result.current.rows).toHaveLength(ROWS_HELD_MAX))
    listRows.mockClear()
    count = 12001
    let held: boolean | undefined
    act(() => void (held = result.current.reveal([rowAt(12000)])))
    expect(held).toBe(false)
    await waitFor(() => expect(mutate).toHaveBeenCalled())
    expect(listRows).not.toHaveBeenCalled()
    expect(result.current.rows).toHaveLength(ROWS_HELD_MAX)
    // Asked for every row, it reads on to it.
    act(() => result.current.all(true))
    await waitFor(() => expect(result.current.rows.some((r) => r.id === "r12000")).toBe(true))
  })

  // The W0 audit (39213924's row): page reads took no AbortSignal, so leaving
  // the page mid-read kept fetching up to 9,500 rows.
  it("stops reading pages when the reader leaves", async () => {
    let signal: AbortSignal | undefined
    listRows.mockImplementationOnce((_t, _o, _l, s) => {
      signal = s
      return new Promise(() => {})
    })
    const { result, unmount } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(signal).toBeDefined())
    expect(signal!.aborted).toBe(false)
    unmount()
    expect(signal!.aborted).toBe(true)
  })

  it("holds every row of a table that fits its bundle, and reads nothing more", () => {
    count = 120
    bundle = bundleNow()
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.all(true))
    expect(result.current.rows).toHaveLength(120)
    expect(result.current.complete).toBe(true)
    expect(listRows).not.toHaveBeenCalled()
  })

  // BH1-C1 P1 (V-1485): a server before 24 Nov 2026 sends an empty table's
  // bundle with rows: null. A row someone else makes while it's open is read
  // by id and placed in the bundle the grid reads, all the same.
  it("places a row someone else makes in an empty table whose bundle says rows: null", async () => {
    count = 0
    bundle = { data: { ...bundleNow().data, rows: null as unknown as TableRow[], rows_truncated: false, row_count: 0 } }
    const { result, rerender } = renderHook(() => useTableRows("t"))
    expect(result.current.rows).toHaveLength(0)
    count = 1
    tell({ action: "created", row_id: "r0" })
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledWith("t", ["r0"]))
    await waitFor(() => expect(bundle.data.rows?.map((r) => r.id)).toEqual(["r0"]))
    expect(bundle.data.row_count).toBe(1)
    rerender()
    expect(result.current.rows.map((r) => r.id)).toEqual(["r0"])
    expect(refetches()).toBe(0)
  })

  it("places a made row straight into a held bundle whose rows are null (placeHeld)", async () => {
    const { placeHeld } = await import("@/lib/tables/liveRun")
    let cache: { data: TableBundle } | undefined = { data: { ...bundleNow().data, rows: null as unknown as TableRow[], rows_truncated: false, row_count: 0 } }
    const held = vi.fn(async (change?: unknown) => (cache = typeof change === "function" ? change(cache) : cache))
    const host = { put: vi.fn() } as unknown as Parameters<typeof placeHeld>[0]
    placeHeld(host, { tableId: "t", mutate: held as unknown as Parameters<typeof placeHeld>[1]["mutate"] }, { rows: [rowAt(0)], cells: false }, new Set(["r0"]), new Set())
    await waitFor(() => expect(held).toHaveBeenCalled())
    expect(cache?.data.rows?.map((r) => r.id)).toEqual(["r0"])
    expect(cache?.data.row_count).toBe(1)
  })
})

// notion-db-16 (CODE-REVIEWER-856): the server publishes a write's message after its commit and the work after it,
// so messages can come in another order than the writes. Priya's W1 commits before Sam's W2 on one row, but W2's
// message comes first: her page reads W2, then her answer to W1 (older, version 1) comes and is put, then W1's own
// message, which reads nothing back. The row held, written later, stays.
describe("an answer older than the row a page holds", () => {
  it("keeps the row held, written since (a higher version), when its own older answer comes", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    // Sam's write (after Priya's on the server) is heard and read first: the row says Theirs.
    edited.r700 = "Theirs"
    rowsByIds.mockImplementationOnce(async (_t, ids) => ids.map((id) => ({ ...rowAt(Number(id.slice(1))), version: 2 })))
    tell({ action: "updated", row_id: "r700", change_set: "cs-theirs" })
    await waitFor(() => expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Theirs"))
    // Priya's answer (her write landed first, so it predates Theirs) comes late and is put.
    act(() => result.current.put([{ ...rowAt(700), values: JSON.stringify({ item: "Mine" }), version: 1, change_set: "cs-mine" }]))
    // Her write's own message comes last.
    tell({ action: "updated", row_id: "r700", change_set: "cs-mine" })
    await new Promise((r) => setTimeout(r, 150))
    expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Theirs")
  })

  // CODE-REVIEWER-858: the same, through the read of the cells a message named (merged into the row held, liveRows
  // withCells), which is every live read that names its cells. Sam's change is heard and its cells read; the server
  // runs that read before Priya's write commits, but its answer comes after her write's answer (version 2) was put.
  // Her write's own message then reads nothing back, on a page that holds the whole table.
  it("keeps the row held, written since, when an older read of the cells a message named comes after it", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    let answer: (a: { rows: TableRow[]; cells: boolean }) => void = () => undefined
    cellsByIds.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    tell({ action: "updated", row_id: "r700", fields: ["item"], change_set: "cs-sam" })
    await waitFor(() => expect(cellsByIds).toHaveBeenCalledTimes(1))
    // Priya's answer is put while Sam's read is on its way.
    edited.r700 = "Mine"
    act(() => result.current.put([{ ...rowAt(700), version: 2, change_set: "cs-mine" }]))
    expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Mine")
    // Sam's read (version 1, from before her write) comes after, then her write's own message.
    await act(async () => answer({ rows: [{ ...rowAt(700), values: JSON.stringify({ item: "Sam" }), updated_at: "older", version: 1 }], cells: true }))
    tell({ action: "updated", row_id: "r700", fields: ["item"], change_set: "cs-mine" })
    await new Promise((r) => setTimeout(r, 150))
    expect(result.current.rows.find((r) => r.id === "r700")?.values).toContain("Mine")
    expect(cellsByIds).toHaveBeenCalledTimes(1)
  })
})

// notion-db-16 (CODE-REVIEWER-856's product note): a burst settles 50 ms after its last message and is read at most
// 250 ms after its first, so an open view keeps updating under a steady stream (an automation, an agent writing).
describe("a steady stream of live messages", () => {
  it("is read at least every 250 ms, not held back until the stream pauses", async () => {
    const { result } = renderHook(() => useTableRows("t"))
    act(() => result.current.more())
    await waitFor(() => expect(result.current.rows).toHaveLength(1000))
    // One message first, so the burst's runner (its chunk) is fetched before the stream's clock starts.
    tell({ action: "updated", row_id: "r1" })
    await waitFor(() => expect(rowsByIds).toHaveBeenCalledTimes(1))
    rowsByIds.mockClear()
    vi.useFakeTimers()
    try {
      // A row changed every 20 ms for 2 s: the stream never pauses for the 50 ms a burst settles in.
      const asked: number[] = [] // the reads by id asked for, after each message's 20 ms
      for (let i = 0; i < 100; i++) {
        tell({ action: "updated", row_id: `r${100 + i}` })
        await act(async () => void vi.advanceTimersByTime(20))
        asked.push(rowsByIds.mock.calls.length)
      }
      // No 280 ms of the stream (a burst's 250, the next message's 20, a step of this clock) passes with no read.
      for (let i = 0; i + 14 < asked.length; i++) expect(asked[i + 14], `a read between ${20 * (i + 1)} and ${20 * (i + 15)} ms`).toBeGreaterThan(asked[i])
      await act(async () => void vi.advanceTimersByTime(60))
      // At least one read a 250 ms of the stream, and every row it named read.
      expect(rowsByIds.mock.calls.length).toBeGreaterThanOrEqual(2_000 / 250)
      expect(new Set(rowsByIds.mock.calls.flatMap((c) => c[1])).size).toBe(100)
    } finally {
      vi.useRealTimers()
    }
  })
})
