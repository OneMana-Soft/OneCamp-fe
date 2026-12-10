import { afterEach, describe, expect, it, vi } from "vitest"
import { Fragment, StrictMode, type ReactNode } from "react"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"
import { SWRConfig, type Cache } from "swr"
import { endOfDay, endOfMonth, startOfMonth } from "date-fns"
import { pinTestClock } from "@/lib/testing/testClock"
import type { CalendarRange } from "@/lib/calendar/types"
import type { GetEventsResponse } from "@/types/calendar"

// Today's read, stood in for: what was asked, how, and the answer (by key,
// else the one answer every key gets). With `real` set, today's read itself
// over SWR (live() below), and only the network stood in for.
const asked: { url: string; config: unknown; request: unknown }[] = []
let answer: { data?: unknown; isError?: unknown } = {}
const answers: Record<string, { data?: unknown; isError?: unknown }> = {}
const mutate = vi.fn()
let real = false
vi.mock("@/hooks/useFetch", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useFetch")>()
  return {
    ...actual,
    useFetch: (url: string, schema: undefined, config: object, request: object) => {
      asked.push({ url, config, request })
      if (real) return actual.useFetch(url, schema, config, request)
      const a = (url && answers[url]) || (url ? answer : {})
      return { data: a.data, isError: a.isError, isLoading: !!url && !a.data && !a.isError, mutate }
    },
  }
})

// The network, stood in for: every GET that left, and the server's answer, the
// events of `world` whose time meets the asked range (or a failure while `down`).
const network: string[] = []
const world: { event_uuid: string; event_start_time: string; event_end_time: string }[] = []
let down = false
// While set, every GET that left waits for it: what's on screen while a read runs.
let hold: Promise<void> | null = null
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
    default: {
      get: async (url: string) => {
        network.push(url)
        await hold
        if (down) throw new Error("503")
        const q = new URLSearchParams(url.split("?")[1])
        const from = Date.parse(q.get("startDate") ?? ""), to = Date.parse(q.get("endDate") ?? "")
        return { data: { data: world.filter((e) => Date.parse(e.event_start_time) <= to && Date.parse(e.event_end_time) >= from) } }
      },
    },
  }),
)

// The live path's mutator and cache, stood in for: which keys a live change
// would read again, and what each key holds.
const mutated: ((key: unknown) => boolean)[] = []
// Each mutate given data as well: one given undefined blanks every key it matches.
const given: unknown[][] = []
const cached: Record<string, unknown> = {}
vi.mock("@/lib/swrMutate", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  appMutate: (match: unknown, ...data: unknown[]) => {
    if (typeof match === "function") mutated.push(match as (key: unknown) => boolean)
    if (data.length) given.push(data)
    return Promise.resolve([])
  },
  cachedData: (key: string) => cached[key],
}))

// The idle moment, stood in for.
const idle: (() => void)[] = []
vi.mock("@/lib/whenIdle", () => ({
  whenIdle: (run: () => void) => {
    idle.push(run)
    return () => idle.splice(idle.indexOf(run) >>> 0, 1)
  },
}))
const goIdle = () => act(() => idle.splice(0).forEach((run) => run()))

const { useCalendarRange } = await import("@/hooks/useCalendarRange")
const { monthGridRange } = await import("@/components/calendar/calendarLayout")
const { OWN_ERRORS } = await import("@/lib/axiosInstance")
const { CALENDAR_LIVE_EVENT, useCalendarLive, eventsChanged } = await import("@/lib/calendar/liveEvent")

// Every date here is written out; the clock is pinned so nothing reads today's.
pinTestClock()

afterEach(() => {
  cleanup()
  asked.length = 0
  answer = {}
  for (const k of Object.keys(answers)) delete answers[k]
  for (const k of Object.keys(cached)) delete cached[k]
  mutated.length = 0
  given.length = 0
  idle.length = 0
  mutate.mockClear()
  real = false
  network.length = 0
  world.length = 0
  down = false
  hold = null
})

/**
 * The hook over today's read and SWR, a cache of its own (or one an earlier
 * mount left: the calendar come back to), the network stood in for: the cache,
 * and how many times the hook was drawn. `strict` mounts it as StrictMode does,
 * twice.
 */
function live(range: CalendarRange, { cache = new Map(), strict = false }: { cache?: Cache; strict?: boolean } = {}) {
  real = true
  let drawn = 0
  const Outer = strict ? StrictMode : Fragment
  let round = 0
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Outer>
      <SWRConfig value={{ provider: () => cache, dedupingInterval: 0, shouldRetryOnError: false }}>
        <Fragment key={round}>{children}</Fragment>
      </SWRConfig>
    </Outer>
  )
  const hook = renderHook(({ range }) => (drawn++, useCalendarRange(range)), { initialProps: { range }, wrapper })
  const kept = (key: string) => (cache.get(key) as { data?: GetEventsResponse } | undefined)?.data
  // The hook mounted again, its last mount gone, under the same SWRConfig: the app's outlives the calendar. (An
  // SWRConfig unmounted drops its cache's reads in flight.)
  const remount = (range: CalendarRange) => {
    round++
    hook.rerender({ range })
  }
  return { ...hook, cache, kept, drawn: () => drawn, remount }
}
const ready = (h: ReturnType<typeof live>) => waitFor(() => expect(h.result.current.status).toBe("ready"))
/** A moment for any read a step would start. */
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)))

/** A month's read: today's /event/getEvents at the month's bounds. */
const monthKey = (y: number, m: number) => {
  const at = new Date(y, m, 1)
  return `/event/getEvents?startDate=${startOfMonth(at).toISOString()}&endDate=${endOfMonth(at).toISOString()}`
}
/** Every read asked so far, once each, in order. */
const urls = (from = 0) => [...new Set(asked.slice(from).map((a) => a.url).filter(Boolean))]
/** One read over several months: the first one's start to the last one's end. */
const spanKey = (y: number, m: number, y2: number, m2: number) =>
  `/event/getEvents?startDate=${startOfMonth(new Date(y, m, 1)).toISOString()}&endDate=${endOfMonth(new Date(y2, m2, 1)).toISOString()}`
const AUG = monthKey(2026, 7), SEP = monthKey(2026, 8), OCT = monthKey(2026, 9), NOV = monthKey(2026, 10), DEC = monthKey(2026, 11)
const days = (a: Date, b: Date) => ({ start: a, end: endOfDay(b) })
const ev = (id: string, start: Date, end: Date) => ({ event_uuid: id, event_title: id, event_start_time: start.toISOString(), event_end_time: end.toISOString() })

describe("useCalendarRange", () => {
  it("asks for each month of the grid, at the month's bounds, as the calendar asks", () => {
    renderHook(() => useCalendarRange(monthGridRange(new Date(2026, 9, 14))))
    // Each month's key, and the one read over the months not kept yet.
    const span = spanKey(2026, 8, 2026, 10)
    expect(urls()).toEqual([SEP, OCT, NOV, span])
    for (const a of asked.filter((x) => x.url && x.url !== span)) expect(a).toMatchObject({ config: { keepPreviousData: true }, request: OWN_ERRORS })
    expect(asked.find((x) => x.url === span)).toMatchObject({ request: OWN_ERRORS })
  })

  it("answers the events, or says it's still loading or that it failed", () => {
    const grid = monthGridRange(new Date(2026, 9, 14))
    const loading = renderHook(() => useCalendarRange(grid))
    expect(loading.result.current.status).toBe("loading")
    expect(loading.result.current.events).toEqual([])

    answer = { isError: new Error("503") }
    const failed = renderHook(() => useCalendarRange(grid))
    expect(failed.result.current.status).toBe("error")
    failed.result.current.retry()
    // Try again reads the view again: its one read over the grid's months, not each month that failed and the read over them.
    expect(network).toEqual([spanKey(2026, 8, 2026, 10)])
    expect(mutate).not.toHaveBeenCalled()

    const standup = { event_uuid: "e-1", event_title: "Stand-up", event_start_time: "2026-10-14T04:30:00Z", event_end_time: "2026-10-14T04:45:00Z" }
    answer = { data: { data: [standup] } }
    const ready = renderHook(() => useCalendarRange(grid))
    expect(ready.result.current.status).toBe("ready")
    expect(ready.result.current.events).toEqual([standup])
  })

  it("fetches a month once across two views inside it", () => {
    renderHook(() => useCalendarRange(days(new Date(2026, 9, 12), new Date(2026, 9, 18))))
    renderHook(() => useCalendarRange(days(new Date(2026, 9, 14), new Date(2026, 9, 14))))
    expect(urls()).toEqual([OCT])
  })

  it("reuses the cached month on the next and the previous period: a cold month grid is one read, the next month one, back none", async () => {
    const h = live(days(new Date(2026, 9, 12), new Date(2026, 9, 18)))
    await ready(h)
    expect(network).toEqual([OCT])
    // The next week and the one before stay inside October: nothing new.
    h.rerender({ range: days(new Date(2026, 9, 19), new Date(2026, 9, 25)) })
    h.rerender({ range: days(new Date(2026, 9, 5), new Date(2026, 9, 11)) })
    await settle()
    expect(network).toEqual([OCT])
    // October's grid: September and November, the months not kept, in one read.
    h.rerender({ range: monthGridRange(new Date(2026, 9, 14)) })
    await ready(h)
    await settle()
    expect(network.slice(1)).toEqual([spanKey(2026, 8, 2026, 10)])
    // On to November's: December alone, one read.
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await ready(h)
    await settle()
    expect(network.slice(2)).toEqual([DEC])
    // And back: every month kept, nothing read.
    h.rerender({ range: monthGridRange(new Date(2026, 9, 14)) })
    await ready(h)
    await settle()
    expect(network.slice(3)).toEqual([])
  })

  it("reads a cold year once, and keeps each month of it", async () => {
    world.push(
      ev("jan", new Date(2026, 0, 5, 9), new Date(2026, 0, 5, 10)),
      ev("jun", new Date(2026, 5, 9, 9), new Date(2026, 5, 9, 10)),
      ev("dec", new Date(2026, 11, 30, 9), new Date(2026, 11, 30, 10)),
    )
    const h = live({ start: new Date(2026, 0, 1), end: endOfDay(new Date(2026, 11, 31)) })
    await ready(h)
    await settle()
    expect(network).toEqual([spanKey(2026, 0, 2026, 11)])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["jan", "jun", "dec"])
    // Each month kept: June's grid inside the year reads nothing, and shows June's event.
    h.rerender({ range: monthGridRange(new Date(2026, 5, 9)) })
    await ready(h)
    await settle()
    expect(network).toHaveLength(1)
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["jun"])
  })

  it("reads a cold day, a cold week, and a week across two months once each", async () => {
    const cold: [CalendarRange, string][] = [
      [days(new Date(2026, 9, 14), new Date(2026, 9, 14)), OCT],
      [days(new Date(2026, 9, 12), new Date(2026, 9, 18)), OCT],
      [days(new Date(2026, 9, 26), new Date(2026, 10, 1)), spanKey(2026, 9, 2026, 10)],
    ]
    for (const [range, read] of cold) {
      network.length = 0
      const h = live(range)
      await ready(h)
      await settle()
      expect(network).toEqual([read])
      h.unmount()
    }
  })

  it("a create or a move on the months' mutate changes only the months its time touches, and the month it left; the others stay as they were", async () => {
    world.push(
      ev("sep28", new Date(2026, 8, 28, 9), new Date(2026, 8, 28, 10)),
      ev("oct2", new Date(2026, 9, 2, 9), new Date(2026, 9, 2, 10)),
      ev("nov3", new Date(2026, 10, 3, 9), new Date(2026, 10, 3, 10)),
    )
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await ready(h)
    const ids = (key: string) => h.kept(key)?.data.map((e) => e.event_uuid)
    expect([ids(SEP), ids(OCT), ids(NOV)]).toEqual([["sep28"], ["oct2"], ["nov3"]])
    // Made on 20 October: October alone.
    let before = [h.kept(SEP), h.kept(NOV)]
    const made = ev("made", new Date(2026, 9, 20, 9), new Date(2026, 9, 20, 10))
    await act(() => h.result.current.mutate((cur) => cur && { ...cur, data: [...cur.data, made] }, { revalidate: false }))
    expect(ids(OCT)).toEqual(["oct2", "made"])
    expect([h.kept(SEP), h.kept(NOV)]).toEqual(before)
    expect(h.kept(SEP)).toBe(before[0])
    expect(h.kept(NOV)).toBe(before[1])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["sep28", "oct2", "made", "nov3"])
    // 2 October moved to 29 September: it leaves October and lands in September; November as it was.
    before = [h.kept(NOV)]
    const to29 = (cur?: GetEventsResponse) =>
      cur && { ...cur, data: cur.data.map((e) => (e.event_uuid === "oct2" ? { ...e, event_start_time: new Date(2026, 8, 29, 9).toISOString(), event_end_time: new Date(2026, 8, 29, 10).toISOString() } : e)) }
    await act(() => h.result.current.mutate(to29, { revalidate: false }))
    expect(ids(OCT)).toEqual(["made"])
    expect(ids(SEP)).toEqual(["sep28", "oct2"])
    expect(h.kept(NOV)).toBe(before[0])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["sep28", "oct2", "made", "nov3"])
    // Nothing was read again.
    expect(network).toHaveLength(1)
  })

  it("shows an event across two months once, every event in time order", () => {
    const span = ev("span", new Date(2026, 9, 31, 22), new Date(2026, 10, 1, 2))
    const sep28 = ev("sep28", new Date(2026, 8, 28, 9), new Date(2026, 8, 28, 10))
    const oct2 = ev("oct2", new Date(2026, 9, 2, 9), new Date(2026, 9, 2, 10))
    const nov3 = ev("nov3", new Date(2026, 10, 3, 9), new Date(2026, 10, 3, 10))
    answers[SEP] = { data: { data: [sep28] } }
    answers[OCT] = { data: { data: [span, oct2] } }
    answers[NOV] = { data: { data: [nov3, span] } }
    const { result } = renderHook(() => useCalendarRange(monthGridRange(new Date(2026, 9, 14))))
    expect(result.current.status).toBe("ready")
    expect(result.current.events.map((e) => e.event_uuid)).toEqual(["sep28", "oct2", "span", "nov3"])
  })

  it("reads ahead the next month in the direction of travel, when the page is idle, into its key without drawing again, a month kept not asked again", async () => {
    world.push(ev("dec1", new Date(2026, 11, 1, 9), new Date(2026, 11, 1, 10)))
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await ready(h)
    await settle()
    network.length = 0
    const drawn = h.drawn()
    goIdle()
    await waitFor(() => expect(h.kept(DEC)?.data.map((e) => e.event_uuid)).toEqual(["dec1"]))
    expect(network).toEqual([DEC])
    expect(h.drawn(), "draws for a read ahead").toBe(drawn)
    // The step there reads nothing, and shows December's event.
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await ready(h)
    await settle()
    expect(network).toEqual([DEC])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["dec1"])
    // Back a month (November's grid to October's): the month before September, August.
    h.rerender({ range: monthGridRange(new Date(2026, 9, 14)) })
    await ready(h)
    goIdle()
    await waitFor(() => expect(network).toEqual([DEC, AUG]))
    // On to a week of October: the month after it, November, is kept: nothing.
    h.rerender({ range: days(new Date(2026, 9, 19), new Date(2026, 9, 25)) })
    await ready(h)
    goIdle()
    await settle()
    expect(network).toEqual([DEC, AUG])
  })

  it("changes every month of the range with one mutate, and answers the merged range", async () => {
    const { result } = renderHook(() => useCalendarRange(monthGridRange(new Date(2026, 9, 14))))
    const moved = <T,>(cur: T) => cur
    mutate.mockResolvedValue({ data: [ev("a", new Date(2026, 9, 2), new Date(2026, 9, 3))] })
    const got = await result.current.mutate(moved, { revalidate: false })
    expect(mutate).toHaveBeenCalledTimes(3)
    // Each month gets the change, as given, made to its answer and cut to the month: October keeps its own; September has no part of it.
    expect(mutate.mock.calls.map(([f, o]) => [typeof f, o])).toEqual(Array(3).fill(["function", { revalidate: false }]))
    const october = { data: [ev("a", new Date(2026, 9, 2), new Date(2026, 9, 3))] }
    expect(mutate.mock.calls[1][0](october)).toBe(october)
    expect(mutate.mock.calls[0][0](october)).toEqual({ data: [] })
    expect(got?.data.map((e) => e.event_uuid)).toEqual(["a"])
    // Nothing failed: retry reads the view again, its one read over the grid's months, not each month's.
    mutate.mockClear()
    result.current.retry()
    expect(network).toEqual([spanKey(2026, 8, 2026, 10)])
    expect(mutate).not.toHaveBeenCalled()
    mutate.mockReset()
  })

  it("a change through mutate reaches a month kept off screen: stepped to, it draws no event the change took out or moved away", async () => {
    world.push(ev("gone", new Date(2026, 11, 2, 9), new Date(2026, 11, 2, 10)), ev("moved", new Date(2026, 9, 20, 9), new Date(2026, 9, 20, 10)))
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await ready(h)
    await settle()
    goIdle()
    await waitFor(() => expect(h.kept(DEC)?.data.map((e) => e.event_uuid)).toEqual(["gone"]))
    // From October's grid: December's "gone" deleted (all of a series), October's "moved" moved into December. The server has both.
    const to = { event_start_time: new Date(2026, 11, 3, 9).toISOString(), event_end_time: new Date(2026, 11, 3, 10).toISOString() }
    world.splice(0, 2, { ...world[1], ...to })
    await act(async () => {
      await h.result.current.mutate((cur) => cur && { ...cur, data: cur.data.filter((e) => e.event_uuid !== "gone").map((e) => (e.event_uuid === "moved" ? { ...e, ...to } : e)) }, { revalidate: false })
    })
    expect(h.result.current.events).toEqual([])
    // November's grid: December is kept, so nothing is read, and it draws the change.
    network.length = 0
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await ready(h)
    await settle()
    expect(network, "December is kept").toEqual([])
    expect(h.result.current.events.map((e) => [e.event_uuid, e.event_start_time])).toEqual([["moved", to.event_start_time]])
  })

  it("a live change in a month kept off screen: stepped to, the month is read once, its kept answer drawn while that read runs", async () => {
    world.push(ev("dec1", new Date(2026, 11, 1, 9), new Date(2026, 11, 1, 10)))
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    renderHook(() => useCalendarLive(0))
    await ready(h)
    await settle()
    goIdle()
    await waitFor(() => expect(h.kept(DEC)?.data.map((e) => e.event_uuid)).toEqual(["dec1"]))
    // A teammate moves it to the 8th, told live while October's grid is on screen.
    const was = h.kept(DEC)?.data[0].event_start_time
    const to = new Date(2026, 11, 8, 9)
    world.splice(0, 1, ev("dec1", to, new Date(2026, 11, 8, 10)))
    await act(async () => {
      window.dispatchEvent(new CustomEvent(CALENDAR_LIVE_EVENT, { detail: { event_id: "dec1", from: to.toISOString(), to: new Date(2026, 11, 8, 10).toISOString() } }))
      await new Promise((r) => setTimeout(r, 5))
    })
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    network.length = 0
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await settle()
    // While December is read again its kept answer is drawn, never a blank month.
    expect(h.result.current.events.map((e) => [e.event_uuid, e.event_start_time])).toEqual([["dec1", was]])
    expect(network, "December read again, once").toEqual([DEC])
    free()
    await waitFor(() => expect(h.result.current.events.map((e) => e.event_start_time)).toEqual([to.toISOString()]))
    await settle()
    expect(network).toEqual([DEC])
  })

  it("reads the view once when the calendar comes back: a change made while it was away is drawn, its kept answer shown while that read runs", async () => {
    const from = new Date(2026, 10, 3, 9)
    world.push(ev("nov3", from, new Date(2026, 10, 3, 10)))
    const range = monthGridRange(new Date(2026, 10, 14))
    const h = live(range)
    await ready(h)
    await settle()
    const view = [...network]
    expect(view, "a cold grid is one read").toHaveLength(1)
    // Away from the calendar (an event's own page, or chat) the event is moved: nothing on the calendar hears it.
    h.unmount()
    const to = new Date(2026, 10, 10, 9)
    world.splice(0, 1, ev("nov3", to, new Date(2026, 10, 10, 10)))
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    network.length = 0
    const back = live(range, { cache: h.cache })
    await waitFor(() => expect(network, "the view read again as it mounts, its one read").toEqual(view))
    // While it runs, the kept answer is drawn, never a blank grid.
    expect(back.result.current.status).toBe("ready")
    expect(back.result.current.events.map((e) => e.event_start_time)).toEqual([from.toISOString()])
    free()
    await waitFor(() => expect(back.result.current.events.map((e) => e.event_start_time)).toEqual([to.toISOString()]))
    await settle()
    expect(network).toEqual(view)
  })

  it("a quick remount while that read runs (StrictMode's double mount, or back and forward again) asks nothing more, and draws its answer", async () => {
    const from = new Date(2026, 10, 3, 9)
    world.push(ev("nov3", from, new Date(2026, 10, 3, 10)))
    const range = monthGridRange(new Date(2026, 10, 14))
    const h = live(range, { strict: true })
    await ready(h)
    await settle()
    const view = [...network]
    expect(view, "StrictMode's double mount of a cold grid: one read").toHaveLength(1)
    h.unmount()
    const to = new Date(2026, 10, 10, 9)
    world.splice(0, 1, ev("nov3", to, new Date(2026, 10, 10, 10)))
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    network.length = 0
    const back = live(range, { cache: h.cache, strict: true })
    await waitFor(() => expect(network, "the view read again as it mounts, its one read").toEqual(view))
    // Away and back again while that read runs: the read in flight is the one asked, and its answer is drawn though
    // the mount that asked it is gone.
    back.remount(range)
    await settle()
    expect(network, "one read across both mounts").toEqual(view)
    expect(back.result.current.events.map((e) => e.event_start_time)).toEqual([from.toISOString()])
    free()
    await waitFor(() => expect(back.result.current.events.map((e) => e.event_start_time)).toEqual([to.toISOString()]))
    await settle()
    expect(network).toEqual(view)
  })

  it("a month kept off screen when the calendar comes back: stepped to, it is read once, its kept answer drawn while that read runs", async () => {
    world.push(ev("dec1", new Date(2026, 11, 1, 9), new Date(2026, 11, 1, 10)))
    const range = monthGridRange(new Date(2026, 9, 14))
    const h = live(range)
    await ready(h)
    await settle()
    goIdle()
    await waitFor(() => expect(h.kept(DEC)?.data.map((e) => e.event_uuid)).toEqual(["dec1"]))
    // Away from the calendar, December's event is moved: nothing on the calendar hears it.
    h.unmount()
    const was = h.kept(DEC)?.data[0].event_start_time
    const to = new Date(2026, 11, 8, 9)
    world.splice(0, 1, ev("dec1", to, new Date(2026, 11, 8, 10)))
    const back = live(range, { cache: h.cache })
    await ready(back)
    await settle()
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    network.length = 0
    back.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await settle()
    expect(back.result.current.events.map((e) => [e.event_uuid, e.event_start_time])).toEqual([["dec1", was]])
    expect(network, "December read again, once").toEqual([DEC])
    free()
    await waitFor(() => expect(back.result.current.events.map((e) => e.event_start_time)).toEqual([to.toISOString()]))
    await settle()
    expect(network).toEqual([DEC])
  })

  it("a change made outside the calendar's own mutate (the event panel's save, an import): the lists read again, none blanked, and a month kept off screen is read once when stepped to", async () => {
    world.push(ev("dec1", new Date(2026, 11, 1, 9), new Date(2026, 11, 1, 10)))
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await ready(h)
    await settle()
    goIdle()
    await waitFor(() => expect(h.kept(DEC)?.data.map((e) => e.event_uuid)).toEqual(["dec1"]))
    const was = h.kept(DEC)?.data[0].event_start_time
    const to = new Date(2026, 11, 8, 9)
    world.splice(0, 1, ev("dec1", to, new Date(2026, 11, 8, 10)))
    act(() => eventsChanged())
    expect(given, "no key blanked").toEqual([])
    expect(mutated.some((m) => m(OCT)), "the view's months read again").toBe(true)
    expect(h.kept(DEC)?.data.map((e) => e.event_start_time), "December keeps its answer").toEqual([was])
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    network.length = 0
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await settle()
    expect(h.result.current.events.map((e) => [e.event_uuid, e.event_start_time])).toEqual([["dec1", was]])
    expect(network, "December read again, once").toEqual([DEC])
    free()
    await waitFor(() => expect(h.result.current.events.map((e) => e.event_start_time)).toEqual([to.toISOString()]))
  })

  it("reads the view again as one read: the year's mutate() and a focus, the month grid's mutate(change, {revalidate: true})", async () => {
    const YEAR = spanKey(2026, 0, 2026, 11)
    world.push(ev("a", new Date(2026, 2, 3, 9), new Date(2026, 2, 3, 10)))
    const h = live({ start: new Date(2026, 0, 1), end: endOfDay(new Date(2026, 11, 31)) })
    await ready(h)
    await settle()
    expect(network).toEqual([YEAR])
    world.push(ev("b", new Date(2026, 5, 9, 9), new Date(2026, 5, 9, 10)))
    network.length = 0
    await act(async () => {
      await h.result.current.mutate()
    })
    await settle()
    expect(network, "mutate() over the year").toEqual([YEAR])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["a", "b"])
    network.length = 0
    await act(async () => {
      window.dispatchEvent(new Event("focus"))
    })
    await settle()
    expect(network, "a focus over the year").toEqual([YEAR])
    // October's grid, kept from the year: a change that asks to read again reads the grid's months once.
    h.rerender({ range: monthGridRange(new Date(2026, 9, 14)) })
    await ready(h)
    await settle()
    network.length = 0
    await act(async () => {
      await h.result.current.mutate((cur) => cur, { revalidate: true })
    })
    await settle()
    expect(network, "mutate(change, {revalidate: true}) over the grid").toEqual([spanKey(2026, 8, 2026, 10)])
  })

  it("tries a failed read again as one read, through mutate() as the calendar's Try again does", async () => {
    const GRID = spanKey(2026, 8, 2026, 10)
    down = true
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await waitFor(() => expect(h.result.current.status).toBe("error"))
    expect(network).toEqual([GRID])
    down = false
    network.length = 0
    await act(async () => {
      await h.result.current.mutate()
    })
    await ready(h)
    await settle()
    expect(network).toEqual([GRID])
  })

  it("reads a failed view again as one read when the network comes back", async () => {
    const GRID = spanKey(2026, 8, 2026, 10)
    world.push(ev("a", new Date(2026, 9, 14, 9), new Date(2026, 9, 14, 10)))
    down = true
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await waitFor(() => expect(h.result.current.status).toBe("error"))
    expect(network).toEqual([GRID])
    down = false
    network.length = 0
    await act(async () => {
      window.dispatchEvent(new Event("online"))
    })
    await ready(h)
    await settle()
    expect(network, "a reconnect: the view's one read, the span key's own never").toEqual([GRID])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["a"])
  })

  it("a step on while the view's read runs: that read still fills its months, and back reads nothing", async () => {
    const GRID = spanKey(2026, 8, 2026, 10)
    world.push(ev("sep", new Date(2026, 8, 30, 9), new Date(2026, 8, 30, 10)))
    world.push(ev("oct", new Date(2026, 9, 14, 9), new Date(2026, 9, 14, 10)))
    let free = () => {}
    hold = new Promise((r) => (free = () => r()))
    const h = live(monthGridRange(new Date(2026, 9, 14)))
    await waitFor(() => expect(network).toEqual([GRID]))
    // On to November's grid while October's read is held: the span key it answers is no longer the one asked.
    h.rerender({ range: monthGridRange(new Date(2026, 10, 14)) })
    await settle()
    free()
    await ready(h)
    await settle()
    const asked = [...network]
    expect(asked[0]).toBe(GRID)
    // October's read is in the cache, its months filled: September too, a month November's grid never asks.
    const ids = (y: number, m: number) => h.kept(monthKey(y, m))?.data.map((e) => e.event_uuid)
    expect([ids(2026, 8), ids(2026, 9), ids(2026, 10)], "the left view's answer, kept").toEqual([["sep"], ["oct"], []])
    // Back: every month kept, so nothing is read again.
    h.rerender({ range: monthGridRange(new Date(2026, 9, 14)) })
    await ready(h)
    await settle()
    expect(network, "back to October's grid: no second read").toEqual(asked)
    expect(h.kept(monthKey(2026, 8))?.data.map((e) => e.event_uuid)).toEqual(["sep"])
    expect(h.result.current.events.map((e) => e.event_uuid)).toEqual(["sep", "oct"])
  })

  it("a live create, change or delete reads again only the months the event touches, and the month it left", async () => {
    // The months read: each kept, so nothing reads over them.
    answer = { data: { data: [] } }
    renderHook(() => {
      useCalendarLive(0)
      return useCalendarRange(monthGridRange(new Date(2026, 9, 14)))
    })
    // The months' own keys (asked with the months' config): SWR's default cache, shared by this file's stood-in reads,
    // keeps months earlier tests seeded, so the hook also asks the view's span read as it mounts. Not a month.
    const keys = [...new Set(asked.filter((a) => a.url && a.config === asked[0].config).map((a) => a.url))]
    const live = async (event_id: string, from: Date, to: Date) => {
      mutated.length = 0
      await act(async () => {
        window.dispatchEvent(new CustomEvent(CALENDAR_LIVE_EVENT, { detail: { event_id, from: from.toISOString(), to: to.toISOString() } }))
        await new Promise((r) => setTimeout(r, 5))
      })
      expect(mutated).toHaveLength(1)
      return keys.filter((k) => mutated[0](k))
    }
    // Made, changed or deleted inside October: October alone.
    expect(await live("e-1", new Date(2026, 9, 14, 9), new Date(2026, 9, 14, 10))).toEqual([OCT])
    // Across the turn of the month: both months.
    expect(await live("e-2", new Date(2026, 9, 31, 22), new Date(2026, 10, 1, 2))).toEqual([OCT, NOV])
    // Moved from September into October: September (it lists the event) and October.
    cached[SEP] = { data: [{ event_uuid: "e-3" }] }
    expect(await live("e-3", new Date(2026, 9, 14, 9), new Date(2026, 9, 14, 10))).toEqual([SEP, OCT])
  })
})
