import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"

// How many customers asked (linear-25) on a project's rows and cards: a member's list reads its tasks' demand a page
// at a time (never a row at a time), again after a request is added or taken off; a guest's list never asks; the chip
// shows revenue only when the server sent it (it sends it to the people money is for alone); the Customers sort puts
// the most asked-for first.

const h = vi.hoisted(() => ({ member: true, post: vi.fn() }))
vi.mock("@/hooks/useIsMember", () => ({ useIsMember: () => h.member }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => h.post(...a), get: vi.fn() } }))

import { DemandContext, DemandSlot } from "@/components/customers/demandSlot"
import { byDemand, DemandChip, DemandRead, demandView, watchDemand } from "@/components/customers/demandChip"
import type { DemandView } from "@/components/customers/demandSlot"
import { DEMAND_CHANGED } from "@/lib/customers/requests"

const asked = () => h.post.mock.calls.map((c) => (c[1] as { tasks: string[] }).tasks)
const answer = (demand: Record<string, unknown>) => h.post.mockImplementation(async () => ({ data: { demand } }))

beforeEach(() => {
  h.member = true
  h.post.mockReset()
  // Each test its own pages: an add's event clears what was read.
  window.dispatchEvent(new Event(DEMAND_CHANGED))
  h.post.mockReset()
})
afterEach(cleanup)

describe("the lists' customer counts", () => {
  it("are never asked for a guest or a bot", async () => {
    h.member = false
    answer({})
    const onView = vi.fn()
    render(<DemandRead tasks={["t1", "t2"]} onView={onView} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(onView).toHaveBeenLastCalledWith(null)
    expect(onView.mock.calls.every(([v]) => v === null)).toBe(true)
    expect(h.post).not.toHaveBeenCalled()
  })

  it("are read for a member in one request a page, and drawn on the rows asked for", async () => {
    answer({ t1: { customers: 3, requests: 5 } })
    let view: DemandView | null = null
    render(<DemandRead tasks={["t1", "t2"]} onView={(v) => (view = v)} />)
    await waitFor(() => expect(view?.of.t1).toEqual({ customers: 3, requests: 5 }))
    expect(asked()).toEqual([["t1", "t2"]])
    render(
      <DemandContext.Provider value={view}>
        <DemandSlot task="t1" />
        <DemandSlot task="t2" card />
      </DemandContext.Provider>,
    )
    expect(document.querySelector("[data-demand='3']")).toBeTruthy()
    expect(screen.getByText("3 customers asked, in 5 requests")).toBeTruthy()
    // A card draws nothing for a task nobody asked for.
    expect(document.querySelectorAll("[data-demand]")).toHaveLength(1)
  })

  it("never ask about a task made on this device that the server hasn't got: its id never leaves the device", async () => {
    const made = "offline-7c1e2d3f-0a4b-4c5d-8e6f-7a8b9c0d1e2f"
    // Tasks of its own: a page read in another test stands for a minute.
    answer({ m1: { customers: 1, requests: 1 } })
    let view: DemandView | null = null
    const { unmount } = render(<DemandRead tasks={["m1", made, "m2"]} onView={(v) => (view = v)} />)
    await waitFor(() => expect(view?.of.m1).toEqual({ customers: 1, requests: 1 }))
    expect(asked()).toEqual([["m1", "m2"]])
    unmount()
    // A view of only such tasks asks nothing.
    h.post.mockClear()
    const onView = vi.fn()
    render(<DemandRead tasks={[made]} onView={onView} />)
    await new Promise((r) => setTimeout(r, 20))
    expect(h.post).not.toHaveBeenCalled()
    expect(onView).toHaveBeenLastCalledWith(null)
  })

  it("read 500 tasks a page, a page read before is not read again, and all again after an add", async () => {
    answer({})
    const tasks = Array.from({ length: 700 }, (_, i) => `t${i}`)
    const seen = vi.fn()
    const stop = watchDemand(tasks, seen)
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(1))
    expect(asked().map((p) => p.length)).toEqual([500, 200])
    const again = watchDemand(tasks.slice(0, 500), seen)
    await waitFor(() => expect(seen).toHaveBeenCalledTimes(2))
    expect(h.post).toHaveBeenCalledTimes(2)
    again()
    await act(async () => void window.dispatchEvent(new Event(DEMAND_CHANGED)))
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(4))
    stop()
  })

  it("draw nothing for a failed read, and ask again next time", async () => {
    h.post.mockRejectedValueOnce(new Error("offline"))
    const seen = vi.fn()
    watchDemand(["t1"], seen)()
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1))
    // The refusal settles.
    await new Promise((r) => setTimeout(r, 10))
    answer({ t1: { customers: 1, requests: 1 } })
    const stop = watchDemand(["t1"], seen)
    await waitFor(() => expect(seen).toHaveBeenLastCalledWith({ t1: { customers: 1, requests: 1 } }))
    expect(h.post).toHaveBeenCalledTimes(2)
    stop()
  })

  it("show revenue only when the server sent it", () => {
    render(<DemandChip demand={{ customers: 2, requests: 2, revenue: 12_500 }} />)
    expect(screen.getByText("2 customers asked, in 2 requests, 13k in revenue")).toBeTruthy()
    expect(screen.getByText("· 13k")).toBeTruthy()
    cleanup()
    render(<DemandChip demand={{ customers: 1, requests: 1 }} card />)
    expect(screen.getByText("1 customer asked, in 1 request")).toBeTruthy()
    expect(screen.queryByText(/revenue|·/)).toBeNull()
  })

  it("keep a row's column for a task nobody asked for while another was, and draw nothing with no counts", () => {
    const view = demandView({ t1: { customers: 1, requests: 1 } })
    const { container } = render(
      <DemandContext.Provider value={view}>
        <DemandSlot task="t9" />
      </DemandContext.Provider>,
    )
    expect(container.querySelector("span[aria-hidden]")).toBeTruthy()
    cleanup()
    expect(render(<DemandSlot task="t9" />).container.innerHTML).toBe("")
  })

  it("hand no view when nobody asked for any task: no column, no blank, and no second draw of the rows", async () => {
    answer({})
    const onView = vi.fn()
    render(<DemandRead tasks={["t1", "t2"]} onView={onView} />)
    await waitFor(() => expect(h.post).toHaveBeenCalledTimes(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(onView.mock.calls.length).toBeGreaterThan(0)
    expect(onView.mock.calls.every(([v]) => v === null)).toBe(true)
    // The first request then brings the view (and the Customers column and sort with it).
    answer({ t2: { customers: 1, requests: 1 } })
    await act(async () => window.dispatchEvent(new Event(DEMAND_CHANGED)))
    await waitFor(() => expect(onView).toHaveBeenLastCalledWith(expect.objectContaining({ of: { t2: { customers: 1, requests: 1 } } })))
  })

  it("sort the most asked-for first, then by revenue, then requests; fewest first the other way", () => {
    const of = { a: { customers: 1, requests: 4 }, b: { customers: 3, requests: 3 }, c: { customers: 1, requests: 1, revenue: 900 } }
    const tasks = ["a", "b", "c", "d"].map((task_uuid) => ({ task_uuid }))
    expect(byDemand(tasks, of).map((t) => t.task_uuid)).toEqual(["b", "c", "a", "d"])
    expect(byDemand(tasks, of, false).map((t) => t.task_uuid)).toEqual(["d", "a", "c", "b"])
    // The view a list is handed sorts the same way, most first unless asked otherwise.
    expect(demandView(of).sort(tasks).map((t) => t.task_uuid)).toEqual(["b", "c", "a", "d"])
    expect(demandView(of).sort(tasks, false).map((t) => t.task_uuid)).toEqual(["d", "a", "c", "b"])
  })
})
