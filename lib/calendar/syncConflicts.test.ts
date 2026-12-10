import { createElement, type ReactNode } from "react"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import { CONFLICTS_URL, conflictCount, conflictHead, conflictWas, dismissConflict, keepMine, listConflicts, useSyncConflicts, useSyncing, type SyncConflict } from "./syncConflicts"
import { dayAndTime } from "@/lib/utils/date/clock"
import type { CalendarEventInterface } from "@/types/calendar"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }))

const wrapper = ({ children }: { children: ReactNode }) => createElement(SWRConfig, { value: { provider: () => new Map(), dedupingInterval: 0 } }, children)

const START = "2026-11-20T09:00:00Z"
const END = "2026-11-20T10:00:00Z"
function conflict(over: Partial<SyncConflict> = {}): SyncConflict {
  return {
    id: "c1",
    event_uuid: "ev1",
    provider: "google",
    losing: { title: "Planning", start: { at: START }, end: { at: END }, all_day: false, location: "Room 2", notes: "" },
    created_at: "2026-11-19T08:00:00Z",
    ...over,
  }
}
function event(over: Partial<CalendarEventInterface> = {}): CalendarEventInterface {
  return { event_uuid: "ev1", event_title: "Planning", event_start_time: START, event_end_time: END, event_location: "Room 2", ...over } as CalendarEventInterface
}

beforeEach(() => {
  get.mockReset()
  post.mockReset()
})

describe("the conflict calls", () => {
  it("lists a page, passing the cursor back", async () => {
    get.mockResolvedValue({ data: { data: { conflicts: [conflict()], next: "n2" } } })
    const page = await listConflicts("n1")
    expect(get.mock.calls[0][0]).toBe(`${CONFLICTS_URL}?limit=50&cursor=n1`)
    expect(page.conflicts).toHaveLength(1)
    expect(page.next).toBe("n2")
  })

  it("keeps mine and dismisses through the conflict's own routes", async () => {
    post.mockResolvedValue({ data: { data: { id: "ev1" } } })
    // Nothing reads what a keep returns (CR-493 NB2).
    await expect(keepMine("c 1")).resolves.toBeUndefined()
    expect(post.mock.calls[0][0]).toBe(`${CONFLICTS_URL}/c%201/keep`)
    post.mockResolvedValue({ status: 204, data: "" })
    await dismissConflict("c1")
    expect(post.mock.calls[1][0]).toBe(`${CONFLICTS_URL}/c1/dismiss`)
  })
})

describe("useSyncConflicts", () => {
  it("asks nothing while neither Google nor Outlook is connected", async () => {
    const { result } = renderHook(() => useSyncConflicts(false), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(get).not.toHaveBeenCalled()
    expect(result.current.conflicts).toEqual([])
    expect(result.current.byEvent("ev1")).toBeUndefined()
  })

  it("reads the first page once connected, and finds an event's conflict", async () => {
    get.mockResolvedValue({ data: { data: { conflicts: [conflict(), conflict({ id: "c2", event_uuid: "ev2", provider: "microsoft" })] } } })
    const { result } = renderHook(() => useSyncConflicts(true), { wrapper })
    await waitFor(() => expect(result.current.conflicts).toHaveLength(2))
    expect(get.mock.calls[0][0]).toBe(`${CONFLICTS_URL}?limit=50`)
    expect(result.current.byEvent("ev2")?.id).toBe("c2")
    expect(result.current.byEvent("nope")).toBeUndefined()
    expect(result.current.byProvider("google").map((c) => c.id)).toEqual(["c1"])
  })
})

describe("useSyncing", () => {
  it("reads only what the calendar already asked: nothing asked, not syncing", async () => {
    const { result } = renderHook(() => useSyncing(), { wrapper })
    await new Promise((r) => setTimeout(r, 20))
    expect(result.current).toBe(false)
    expect(get).not.toHaveBeenCalled()
  })

  it("is on once Outlook's sync is read as anything but none", () => {
    const cache = new Map([["/calendar/sync/microsoft", { data: { data: { state: "synced" } } }], ["/calendar/sync/google", { data: { data: { state: "none" } } }]])
    const seeded = ({ children }: { children: ReactNode }) => createElement(SWRConfig, { value: { provider: () => cache as never, dedupingInterval: 0 } }, children)
    const { result } = renderHook(() => useSyncing(), { wrapper: seeded })
    expect(result.current).toBe(true)
    expect(get).not.toHaveBeenCalled()
  })
})

describe("the words", () => {
  it("names the provider whose change won", () => {
    expect(conflictHead("google")).toBe("Google's change replaced yours")
    expect(conflictHead("microsoft")).toBe("Outlook's change replaced yours")
    expect(conflictCount("google", 3)).toBe("Google replaced 3 of your changes")
    expect(conflictCount("microsoft", 1)).toBe("Outlook replaced 1 of your changes")
  })

  it("says only what differs from the event now", () => {
    expect(conflictWas(conflict(), event({ event_title: "Planning v2" }))).toBe("Yours was: Planning")
    expect(conflictWas(conflict(), event({ event_start_time: "2026-11-20T11:00:00Z", event_end_time: "2026-11-20T12:00:00Z" }))).toBe(
      `Yours was: ${dayAndTime(new Date(START), new Date(END))}`,
    )
    expect(conflictWas(conflict(), event({ event_location: "Room 9" }))).toBe("Yours was: Room 2")
    expect(conflictWas(conflict({ losing: { ...conflict().losing, location: "" } }), event())).toBe("Yours was: no place")
    expect(conflictWas(conflict(), event({ event_title: "X", event_location: "" }))).toBe("Yours was: Planning · Room 2")
  })

  it("says it all when the event isn't to hand, and other details when only those differ", () => {
    expect(conflictWas(conflict())).toBe(`Yours was: Planning · ${dayAndTime(new Date(START), new Date(END))} · Room 2`)
    expect(conflictWas(conflict(), event())).toBe("Yours had other details")
  })

  it("writes an all-day version by its days", () => {
    const allDay = conflict({ losing: { ...conflict().losing, all_day: true, start: { date: "2026-11-20" }, end: { date: "2026-11-21" } } })
    expect(conflictWas(allDay, event())).toBe("Yours was: Fri 20 Nov, all day")
    const days = conflict({ losing: { ...conflict().losing, all_day: true, start: { date: "2026-11-20" }, end: { date: "2026-11-23" } } })
    expect(conflictWas(days, event())).toBe("Yours was: Fri 20 Nov – Sun 22 Nov, all day")
    const same = event({ event_all_day: true, event_start_date: "2026-11-20", event_end_date: "2026-11-21" })
    expect(conflictWas(allDay, same)).toBe("Yours had other details")
  })

  // CR-493 NB1: a date that isn't one says no day, and never throws.
  it("leaves out an all-day version's days when its date is malformed", () => {
    const bad = conflict({ losing: { ...conflict().losing, all_day: true, start: { date: "soon" }, end: { date: "2026-02-30" } } })
    expect(conflictWas(bad)).toBe("Yours was: Planning · Room 2")
    const noEnd = conflict({ losing: { ...conflict().losing, all_day: true, start: { date: "2026-11-20" }, end: { date: "2026-02-30" } } })
    expect(conflictWas(noEnd)).toBe("Yours was: Planning · Fri 20 Nov, all day · Room 2")
  })
})
