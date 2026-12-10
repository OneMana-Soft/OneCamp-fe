import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import * as React from "react"

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }))

import ChangesSince, { countText, joinItems, joinMarks } from "@/components/table/changes/ChangesSince"
import type { UnseenItem } from "@/lib/tables/changesSince"
import type { TableField, TableRow } from "@/services/tableService"
import { TEST_TODAY, pinTestClock } from "@/lib/testing/testClock"

const tableId = "t1"
const row = "6f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b"
const name = "11111111-2222-4333-8444-555555555555"
const status = "21111111-2222-4333-8444-555555555555"
const fields = [
  { id: name, name: "Name", type: "text" },
  { id: status, name: "Status", type: "text" },
] as unknown as TableField[]
const rows = [{ id: row, table_id: tableId, values: JSON.stringify({ [name]: "Acme", [status]: "Paid" }), position: 1, created_at: "" }] as TableRow[]
// Every test reads today as TEST_TODAY (lib/testing/testClock); the change came 2 minutes before it.
pinTestClock()
const at = new Date(TEST_TODAY.getTime() - 2 * 60_000).toISOString()
const item = { change_set: "cs1", seq: 1, kind: "edit", actor_kind: "agent", actor_name: "Asha", at, row_id: row, change: { field: status, before: "Open", after: "Paid" } }

function serve(count: number) {
  get.mockImplementation((url: string) => {
    if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: count ? [{ row_id: row, field: status, actor_kind: "agent", actor_name: "Asha", at }] : [] } })
    if (url.includes("/changes")) return Promise.resolve({ data: { data: { count, items: count ? [item] : [], more: false } } })
    return Promise.reject(new Error(url))
  })
  post.mockResolvedValue({ data: { data: {} } })
}

afterEach(() => {
  cleanup()
  get.mockReset()
  post.mockReset()
})

// What changed since you looked (claude-sheets-02): the marks, the header's count, the list, and the seen point.
describe("changes since you looked", () => {
  it("marks the cells, counts them, lists who changed what, and opening the list moves the seen point to its newest change", async () => {
    serve(1)
    const onGoTo = vi.fn()
    const { container } = render(<ChangesSince tableId={tableId} rows={rows} fields={fields} onGoTo={onGoTo} />)
    const chip = await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 })
    expect(get).toHaveBeenCalledWith(`/tables/${tableId}/changes/marks?rows=${row}`, expect.anything())
    // The header reads the count alone; the list's page with its values and names is read when the list opens (CR846 FIX 4).
    expect(get).toHaveBeenCalledWith(`/tables/${tableId}/changes?count_only=1`, expect.anything())
    expect(get).not.toHaveBeenCalledWith(`/tables/${tableId}/changes`, expect.anything())
    await waitFor(() => expect(container.querySelector("style[data-change-marks]")?.textContent).toContain(`tr[data-row="${row}"]>td[data-field="${status}"]`))

    fireEvent.click(chip)
    expect(await screen.findByText("An agent for Asha changed Status from Open to Paid")).toBeTruthy()
    expect(screen.getByText("Acme")).toBeTruthy()
    expect(get).toHaveBeenCalledWith(`/tables/${tableId}/changes`, expect.anything())
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/tables/${tableId}/changes/seen`, { upto_set: "cs1" }, expect.anything()))
    // The visit keeps its marks after the list moved the point.
    expect(container.querySelector("style[data-change-marks]")).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Go to Acme" }))
    expect(onGoTo).toHaveBeenCalledWith(row, status)
  })

  it("Mark all seen clears the marks and the count, and says so to the server", async () => {
    serve(1)
    const { container } = render(<ChangesSince tableId={tableId} rows={rows} fields={fields} onGoTo={() => {}} />)
    fireEvent.click(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 }))
    fireEvent.click(await screen.findByRole("button", { name: "Mark all seen" }))
    await waitFor(() => expect(post).toHaveBeenLastCalledWith(`/tables/${tableId}/changes/seen`, { upto_set: "cs1" }, expect.anything()))
    expect(container.querySelector("style[data-change-marks]")).toBeNull()
    expect(screen.queryByRole("button", { name: /Changes since you looked/ })).toBeNull()
  })

  // MAIN R2: the seen point goes to the newest change the list showed, never the click's moment.
  it("Mark all seen goes up to the newest change the list showed, so a change made after it was read stays marked", async () => {
    const later = new Date(Date.now() - 60_000).toISOString()
    const newerMark = { row_id: row, field: name, actor_kind: "agent", actor_name: "Asha", at: later }
    const newerItem = { ...item, change_set: "cs2", actor_kind: "agent", at: later, change: { field: name, before: "Acme", after: "Acme Ltd" } }
    // The server: what changed after Sam's point (none yet, or cs1), and whether the agent's change has been made.
    const world = { point: "", newer: false }
    get.mockImplementation((url: string) => {
      const marks = [...(world.point ? [] : [{ row_id: row, field: status, actor_kind: "agent", actor_name: "Asha", at }]), ...(world.newer ? [newerMark] : [])]
      const items = [...(world.newer ? [newerItem] : []), ...(world.point ? [] : [item])]
      if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: marks } })
      if (url.includes("/changes")) return Promise.resolve({ data: { data: { count: items.length, items, more: false } } })
      return Promise.reject(new Error(url))
    })
    post.mockImplementation((_url: string, body: { upto_set?: string }) => {
      if (body.upto_set === "cs1" || body.upto_set === "cs2") world.point = body.upto_set
      return Promise.resolve({ data: { data: {} } })
    })
    const { container } = render(<ChangesSince tableId={tableId} rows={rows} fields={fields} onGoTo={() => {}} />)
    fireEvent.click(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 }))
    expect(await screen.findByText("An agent for Asha changed Status from Open to Paid")).toBeTruthy()
    // After the list was read, an agent changes the Name.
    world.newer = true
    fireEvent.click(screen.getByRole("button", { name: "Mark all seen" }))
    await waitFor(() => expect(post).toHaveBeenLastCalledWith(`/tables/${tableId}/changes/seen`, { upto_set: "cs1" }, expect.anything()))
    // The agent's change is still new: counted, and its cell marked; the first, seen, isn't.
    expect(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 })).toBeTruthy()
    await waitFor(() => expect(container.querySelector("style[data-change-marks]")?.textContent).toContain(`td[data-field="${name}"]`))
    expect(container.querySelector("style[data-change-marks]")?.textContent).not.toContain(`td[data-field="${status}"]`)
  })

  // CR846 FIX 3: an agent changing a cell while the table is open keeps the ids and moves the rows' newest change.
  it("reads the marks and the count again when a row the page holds changes live, not on a render alone", async () => {
    serve(1)
    const stamped = (updated_at: string) => rows.map((r) => ({ ...r, updated_at }))
    const reads = (marks: boolean) => get.mock.calls.filter(([url]) => String(url).includes("/changes/marks") === marks).length
    const { rerender } = render(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:00:00Z")} fields={fields} onGoTo={() => {}} />)
    await waitFor(() => expect(reads(true)).toBe(1), { timeout: 3000 })
    rerender(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:05:00Z")} fields={fields} onGoTo={() => {}} />)
    await waitFor(() => expect(reads(true)).toBe(2), { timeout: 3000 })
    await waitFor(() => expect(reads(false)).toBe(2), { timeout: 3000 })
    // The same rows drawn again, a new array with the same newest change, read nothing more.
    rerender(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:05:00Z")} fields={fields} onGoTo={() => {}} />)
    await new Promise((r) => setTimeout(r, 900))
    expect(reads(true)).toBe(2)
  })

  // CR850 FIX 1 (probe PD): the list opened once, then an agent fills a column while you watch.
  it("after the list was opened in this visit, a live agent change is marked and counted in the header", async () => {
    serve(1)
    const stamped = (updated_at: string) => rows.map((r) => ({ ...r, updated_at }))
    const { rerender, container } = render(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:00:00Z")} fields={fields} onGoTo={() => {}} />)
    fireEvent.click(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 }))
    await waitFor(() => expect(post).toHaveBeenCalled(), { timeout: 3000 })
    // An agent changes Name live, after the list moved the point: the server now has 1 new change and its mark.
    const at2 = new Date().toISOString()
    get.mockImplementation((url: string) => {
      if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: [{ row_id: row, field: name, actor_kind: "agent", actor_name: "Asha", at: at2 }] } })
      if (url.includes("/changes")) return Promise.resolve({ data: { data: { count: 1, items: [], more: false } } })
      return Promise.reject(new Error(url))
    })
    rerender(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:07:00Z")} fields={fields} onGoTo={() => {}} />)
    await waitFor(() => expect(container.querySelector("style[data-change-marks]")?.textContent).toContain(`td[data-field="${name}"]`), { timeout: 3000 })
    expect(container.querySelector("style[data-change-marks]")?.textContent).toContain(`td[data-field="${status}"]`)
    await waitFor(() => expect(document.querySelector("[data-changes-since]")?.getAttribute("aria-label")).toBe("Changes since you looked (2)"), { timeout: 3000 })
  })

  // CR850 FIX 1 (probe PE): the visit's count holds what the list moved past, and what came since.
  it("reopening the list after a live change keeps the visit's count once the point moves past the new change", async () => {
    serve(1)
    const stamped = (updated_at: string) => rows.map((r) => ({ ...r, updated_at }))
    const label = () => document.querySelector("[data-changes-since]")?.getAttribute("aria-label")
    const { rerender } = render(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:00:00Z")} fields={fields} onGoTo={() => {}} />)
    fireEvent.click(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1), { timeout: 3000 })
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0])
    const at2 = new Date().toISOString()
    const item2 = { ...item, change_set: "cs2", at: at2, change: { field: name, before: "Acme", after: "Acme Ltd" } }
    get.mockImplementation((url: string) => {
      if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: [{ row_id: row, field: name, actor_kind: "agent", actor_name: "Asha", at: at2 }] } })
      if (url.includes("/changes")) return Promise.resolve({ data: { data: { count: 1, items: url.includes("count_only") ? [] : [item2], more: false } } })
      return Promise.reject(new Error(url))
    })
    rerender(<ChangesSince tableId={tableId} rows={stamped("2026-12-06T10:07:00Z")} fields={fields} onGoTo={() => {}} />)
    await waitFor(() => expect(label()).toBe("Changes since you looked (2)"), { timeout: 3000 })
    // Reopen: the list shows both; the server's point moves past the new one; the header still says 2.
    fireEvent.click(screen.getByRole("button", { name: "Changes since you looked (2)" }))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2), { timeout: 3000 })
    get.mockImplementation((url: string) => {
      if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: [] } })
      if (url.includes("/changes")) return Promise.resolve({ data: { data: { count: 0, items: [], more: false } } })
      return Promise.reject(new Error(url))
    })
    await new Promise((r) => setTimeout(r, 1200))
    expect(label()).toBe("Changes since you looked (2)")
  })

  // The list's own move answered after "Mark all seen" (a quick tap in the phone's foot): that point is already passed.
  it("Mark all seen before the list's own move is answered counts nothing back", async () => {
    serve(1)
    let answer: (v: unknown) => void = () => {}
    post.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    render(<ChangesSince tableId={tableId} rows={rows} fields={fields} onGoTo={() => {}} />)
    fireEvent.click(await screen.findByRole("button", { name: "Changes since you looked (1)" }, { timeout: 3000 }))
    const seeAll = await screen.findByRole("button", { name: "Mark all seen" })
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1), { timeout: 3000 })
    // Nothing is new on the server once Mark all seen has moved the point.
    get.mockImplementation((url: string) => {
      if (url.includes("/changes/marks")) return Promise.resolve({ data: { data: [] } })
      if (url.includes("/changes")) return Promise.resolve({ data: { data: { count: 0, items: [], more: false } } })
      return Promise.reject(new Error(url))
    })
    fireEvent.click(seeAll)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2), { timeout: 3000 })
    answer({ data: { data: {} } })
    await new Promise((r) => setTimeout(r, 1200))
    expect(screen.queryByRole("button", { name: /Changes since you looked/ })).toBeNull()
  })

  it("draws nothing when nothing changed since you looked", async () => {
    serve(0)
    const { container } = render(<ChangesSince tableId={tableId} rows={rows} fields={fields} onGoTo={() => {}} />)
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(container.querySelector("style[data-change-marks]")).toBeNull()
    expect(screen.queryByRole("button", { name: /Changes since you looked/ })).toBeNull()
  })

  it("lists the changes just read with the ones the visit was shown, each once, newest first", () => {
    const one = item as UnseenItem
    const older = { ...one, change_set: "cs0", at: new Date(Date.now() - 5 * 60_000).toISOString() }
    const newer = { ...one, change_set: "cs2", at: new Date(Date.now() - 60_000).toISOString() }
    expect(joinItems([newer], [one, older]).map((i) => i.change_set)).toEqual(["cs2", "cs1", "cs0"])
    expect(joinItems([one], [one]).map((i) => i.change_set)).toEqual(["cs1"])
    expect(joinItems([], [one]).map((i) => i.change_set)).toEqual(["cs1"])
  })

  it("keeps a cell's newest mark, and says a count past the cap with a plus", () => {
    const a = { row_id: row, field: status, actor_kind: "agent" as const, at: "2026-12-06T10:00:00Z" }
    const b = { ...a, actor_kind: "agent" as const, at: "2026-12-06T11:00:00Z" }
    expect(joinMarks([a], [b])).toEqual([b])
    expect(joinMarks([b], [a])).toEqual([b])
    expect(countText(1000, true)).toBe("1,000+")
    expect(countText(3)).toBe("3")
  })
})
