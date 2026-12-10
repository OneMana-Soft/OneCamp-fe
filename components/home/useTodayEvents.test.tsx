import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, renderHook } from "@testing-library/react"

// Home's today (CAL-BUG-2): a Google all-day event comes with its dates beside
// instants at midnight UTC. Home places it by its dates, as an
// all-day item, and "Next" is the next meeting, never the all-day one.
const answer = {
  data: [
    {
      event_uuid: "gcal-offsite",
      event_title: "Offsite",
      event_start_time: "2026-10-14T00:00:00Z",
      event_end_time: "2026-10-15T00:00:00Z",
      event_all_day: true,
      event_start_date: "2026-10-14",
      event_end_date: "2026-10-15",
    },
    { event_uuid: "e1", event_title: "Design review", event_start_time: "", event_end_time: "" },
  ],
}
const read = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: answer, isLoading: false, isError: undefined, mutate: read }) }))

import { useTodayEvents } from "./useTodayEvents"
import { CALENDAR_CHANGED_EVENT } from "@/lib/calendar/liveEvent"
import { pinTestClock } from "@/lib/testing/testClock"

const original = process.env.TZ
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  if (original === undefined) delete process.env.TZ
  else process.env.TZ = original
})

describe("Home's today", () => {
  for (const zone of ["America/New_York", "Asia/Kolkata", "Pacific/Auckland"]) {
    it(`has a Google all-day event on its date, all day, and the meeting as Next, in ${zone}`, () => {
      process.env.TZ = zone
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 9, 14, 10))
      answer.data[1].event_start_time = new Date(2026, 9, 14, 14).toISOString()
      answer.data[1].event_end_time = new Date(2026, 9, 14, 15).toISOString()
      const { result } = renderHook(() => useTodayEvents())
      const offsite = result.current.events.find((e) => e.event_uuid === "gcal-offsite")
      expect(offsite?.event_start_time).toBe(new Date(2026, 9, 14).toISOString())
      expect(offsite?.event_end_time).toBe(new Date(2026, 9, 15).toISOString())
      expect(result.current.next?.event_uuid).toBe("e1")
    })
  }

  it("leaves yesterday's Google all-day event off today (in Auckland its instants run to 13:00 today)", () => {
    process.env.TZ = "Pacific/Auckland"
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 9, 15, 10))
    answer.data[1].event_start_time = new Date(2026, 9, 15, 14).toISOString()
    answer.data[1].event_end_time = new Date(2026, 9, 15, 15).toISOString()
    const { result } = renderHook(() => useTodayEvents())
    expect(result.current.events.map((e) => e.event_uuid)).toEqual(["e1"])
  })

  describe("on a pinned day", () => {
    pinTestClock()

    // MAIN size ruling (gcal-10): the event panel's save and the calendar options drawer's import or move say so by a
    // window event (no import of the calendar's liveEvent); Home's today reads again on it, while Home is open.
    it("reads today again when events change outside the calendar, until Home is gone", () => {
      read.mockClear()
      const { unmount } = renderHook(() => useTodayEvents())
      window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT))
      expect(read).toHaveBeenCalledTimes(1)
      unmount()
      window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT))
      expect(read).toHaveBeenCalledTimes(1)
    })

    // CR-831 FIX 1: Home reads today twice on one page (the dashboard's glance and its TodayAgenda, the phone's Home and
    // its TodayStrip), and SWR sends a GET for each mutate: one change is still one read.
    it("reads today once for one change, however many readers of today the page has", () => {
      read.mockClear()
      renderHook(() => {
        useTodayEvents()
        useTodayEvents()
      })
      window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT))
      expect(read).toHaveBeenCalledTimes(1)
      window.dispatchEvent(new Event(CALENDAR_CHANGED_EVENT))
      expect(read, "the next change is read again").toHaveBeenCalledTimes(2)
    })
  })
})
