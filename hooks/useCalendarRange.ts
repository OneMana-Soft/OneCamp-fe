"use client"

/**
 * The events in a stretch of the calendar (calendar programme, PROGRAM.md §4.2
 * #38; gcal-10 "Speed": occurrences for a range, cached by month, patched live).
 *
 * Kept by month: each month the range touches has its own key, today's
 * /event/getEvents from the month's first moment to its last, so two views
 * inside a month, and the next or previous period, ask for nothing new. A
 * view's months not kept yet are ONE read, from the first one's start to the
 * last one's end, its answer put into each month's key (seedKey); a month
 * kept is never read on its own. The range's events are its months' answers
 * merged, an event across two months once, in time order.
 *
 * Every change the calendar knows of reaches every month kept, not only the
 * view's. A change through mutate is made to what's kept as it stands and then
 * kept in each month only where its time touches that month, so a create lands
 * in its month alone and a move leaves the month it left; a change written as
 * a function of the answer is made to every month kept, on screen or not, so a
 * month stepped to never draws an event deleted or moved away (one given whole
 * is the view's answer, its months' alone). A live change reads again at once
 * the view's months it touches and the month it left
 * (lib/calendar/liveEvent.ts matches the month keys by their bounds); a month
 * kept off screen that it touches has no reader, so it is marked, and read
 * again in the view's one read when next shown, its kept answer on screen
 * meanwhile. Nothing hears while the calendar is not mounted (an event's own
 * page, chat), so as it mounts every month kept is marked: the view's are read
 * at once, in its one read, as LIVE read the view on every mount, the others when shown.
 *
 * Every re-read of the view (mutate() with no change, a change that asks to
 * read again, Try again, a focus, a reconnect) is ONE read over the view's
 * months, never a read per month (a year's twelve keys were twelve), its
 * answer cut into each month's key as the first read's is; a month nothing
 * changed in keeps its object. A read's answer goes into a month only while
 * the month still holds what it held as the read left, so an older read never
 * puts an older month back over a fresher one (a save, a live re-read or a
 * read ahead in between).
 *
 * When the page is idle the next month in the direction of travel is read
 * into its key, outside React: the calendar isn't drawn again for it. It waits
 * until the view's read has settled, and it stays in this hook: as a lazy
 * chunk it saved no bytes (lib/whenIdle already comes with the calendar) and
 * its import() cost more.
 *
 * As the calendar asks today: the last answer stays on screen while the next
 * loads (keepPreviousData), and a failure is said over the grid, not in a
 * toast (OWN_ERRORS).
 */

import { useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { addMonths, eachMonthOfInterval, endOfMonth, startOfMonth } from 'date-fns'
import { useSWRConfig, type KeyedMutator, type Middleware } from 'swr'
import { useFetch } from '@/hooks/useFetch'
import axiosInstance, { OWN_ERRORS } from '@/lib/axiosInstance'
import { onCalendarLive, showsLive } from '@/lib/calendar/liveEvent'
import { seedKey } from '@/lib/swrSeed'
import { whenIdle } from '@/lib/whenIdle'
import { GetEndpointUrl } from '@/services/endPoints'
import type { CalendarEvent, CalendarRange, CalendarRangeState } from '@/lib/calendar/types'
import type { GetEventsResponse } from '@/types/calendar'

/** A month not read yet: SWR reads a key that changes to one with no data, so a month's key starts with this and never reads itself. */
const COLD: GetEventsResponse = { data: [] }
/** A month's key: shows what the month keeps, the last answer while the next loads; the view's one read fills it, never a read of its own, on focus or reconnect either. */
const KEPT = { keepPreviousData: true, revalidateOnMount: false, revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false, fallbackData: COLD }
const NO_EVENTS: CalendarEvent[] = []
/** The most months a view asks for: a year. A fixed count of reads, so the hooks run in one order every render. */
const MOST = 12
/** A focus reads the view again at most once a minute, as useFetch's reads do: MQTT keeps what's on screen live. */
const FOCUS_QUIET = 60_000

/** One read from the first month's first moment to the last month's last. */
const spanRead = (first: Date, last: Date) =>
  `${GetEndpointUrl.GoogleCalendarEvents}?startDate=${startOfMonth(first).toISOString()}&endDate=${endOfMonth(last).toISOString()}`

/** A month's read: today's /event/getEvents from the month's first moment to its last. */
export const monthRead = (at: Date) => spanRead(at, at)

/** The months a range touches, first to last. Pure. */
const monthsOf = (r: CalendarRange): Date[] => (r.end < r.start ? [r.start] : eachMonthOfInterval(r).slice(0, MOST))

/** The months a read covers, by its key's bounds; none for a key that isn't a read of a range. Pure. */
function monthsIn(key: string): Date[] {
  const q = new URLSearchParams(key.split('?')[1])
  const start = Date.parse(q.get('startDate') ?? ''), end = Date.parse(q.get('endDate') ?? '')
  return Number.isNaN(start) || Number.isNaN(end) || end < start ? [] : eachMonthOfInterval({ start, end })
}

/** The month a key reads, when it is a month's read. Pure. */
function monthOfKey(key: string): Date | undefined {
  const [at, more] = monthsIn(key)
  return at && !more && monthRead(at) === key ? at : undefined
}

/** Whether an event's time touches the month; one whose time can't be read is never cut out. Pure. */
const touches = (e: CalendarEvent, month: Date) => !(Date.parse(e.event_start_time) > +endOfMonth(month) || Date.parse(e.event_end_time) < +startOfMonth(month))

/** The months' events, an event across two months once, in time order. Pure. */
function mergeMonths(answers: readonly (GetEventsResponse | undefined)[]): CalendarEvent[] {
  const byId = new Map<string, CalendarEvent>()
  for (const a of answers) for (const e of a?.data ?? []) if (!byId.has(e.event_uuid)) byId.set(e.event_uuid, e)
  if (!byId.size) return NO_EVENTS
  return [...byId.values()].sort((a, b) => Date.parse(a.event_start_time) - Date.parse(b.event_start_time))
}

/** A month's answer cut from one over more: its events whose time touches it, or the month's own answer kept where nothing of it changed. Pure. */
function cut(answer: GetEventsResponse, month: Date, own?: GetEventsResponse): GetEventsResponse {
  const kept = answer.data.filter((e) => touches(e, month))
  const was = new Set(own?.data)
  return own && kept.length === own.data.length && kept.every((e) => was.has(e)) ? own : { ...answer, data: kept }
}

/** Whether a mutate reads again, as SWR's does: unless told not to. Pure. */
const readsAgain = (opts?: boolean | { revalidate?: unknown }) => (typeof opts === 'boolean' ? opts : opts?.revalidate !== false)

type Cache = ReturnType<typeof useSWRConfig>['cache']
const keptAt = (cache: Cache, key: string) => cache.get(key)?.data as GetEventsResponse | undefined

/** Every month the cache keeps an answer for. */
const keptMonths = (cache: Cache) => [...cache.keys()].flatMap((k) => {
  const at = monthOfKey(k)
  return at && keptAt(cache, k) ? [at] : []
})

/**
 * By cache, the months to read again in the view's one read when next shown: those kept off screen that a live change,
 * or a change made outside the calendar (eventsChanged), touched, and every month kept as the calendar mounts (no
 * hearer heard the changes made while it was away).
 */
const marked = new WeakMap<Cache, Set<string>>()
function marksOf(cache: Cache): Set<string> {
  let marks = marked.get(cache)
  if (!marks) marked.set(cache, (marks = new Set()))
  return marks
}

export function useCalendarRange(range: CalendarRange): CalendarRangeState {
  const { cache, mutate: put, isVisible, isOnline } = useSWRConfig()
  const [, redraw] = useReducer((x: number) => x + 1, 0)
  const months = monthsOf(range)
  const keys = months.map(monthRead)
  const n = keys.length
  const view = keys.join()
  const whole = spanRead(months[0], months[n - 1])
  const reads: ReturnType<typeof useFetch<GetEventsResponse>>[] = []
  for (let i = 0; i < MOST; i++) {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- MOST reads every render, in one order; those past the range ask for nothing
    reads.push(useFetch<GetEventsResponse>(keys[i] ?? '', undefined, KEPT, OWN_ERRORS))
  }
  // A read's answer into each month's key: the month's part of it, only while the month holds what it held as the read
  // left (`was`, by the read's months), its mark gone. A month SWR keeps itself (`own`, the key read) is left to SWR.
  const split = useMemo(() => {
    const fill = (got: GetEventsResponse, key: string, was: readonly (GetEventsResponse | undefined)[], own?: string) => {
      const marks = marksOf(cache)
      let unmarked = false
      monthsIn(key).forEach((m, i) => {
        const at = monthRead(m), kept = keptAt(cache, at)
        if (at !== own && kept !== was[i]) return
        if (at !== own) seedKey(put, at, cut(got, m, kept))
        unmarked = marks.delete(at) || unmarked
      })
      // A month read again for its mark may keep its object: drawn again so the view's read moves off it.
      if (unmarked) redraw()
    }
    // What each month of a span held as its read left, noted as the fetcher starts. The answer goes into the months as
    // the fetcher returns, before SWR keeps it, the newest read of the span only, whether or not the mount that asked is
    // still there or still asks that span. SWR runs onSuccess only while its asker's key is the one the read answers: a
    // step to another period while the read runs changes the span key, SWR drops that read's onSuccess, and the months
    // it read would never be filled (stepped back to, read again). A mount while it runs is handed the same read by SWR's
    // dedupe. Focus and reconnect are the view's one read (below), never this key's.
    const held = new Map<string, (GetEventsResponse | undefined)[]>()
    const noted: Middleware = (next) => (key, fetcher, config) => next(key, fetcher && (async (...args: unknown[]) => {
      const at = String(key), was = monthsIn(at).map((m) => keptAt(cache, monthRead(m)))
      held.set(at, was)
      const got = await fetcher(...args)
      if (held.get(at) === was) fill(got as GetEventsResponse, at, was, at)
      return got
    }), config)
    return { fill, due: { use: [noted], revalidateOnMount: true, revalidateOnFocus: false, revalidateOnReconnect: false } }
  }, [cache, put])
  // Mounted (the calendar come back to from another page, or a reload over a kept cache), every kept month is marked:
  // nothing heard the changes made while it was away, for the live hearer and the focus read live only while it is
  // mounted. The view's are read in its one read below as it mounts, the others when shown, their kept answers drawn
  // meanwhile. A mount while that read runs (StrictMode's second, or back and forward again) asks the same span key,
  // and SWR's dedupe hands it the read in flight.
  useState(() => {
    for (const m of keptMonths(cache)) marksOf(cache).add(monthRead(m))
  })
  // The months to read: those with no answer of their own (a key showing the last one's answer has none), and those
  // marked (kept as the calendar mounted, or touched by a live change while kept off screen). One read for their span,
  // put into each month's key before SWR keeps it (as its fetcher returns), so the view draws once. It reads on mount
  // even where its key (one month's) was seeded a moment ago: it is asked only for a month to read.
  const marks = marksOf(cache)
  const lacks = months.map((_, i) => reads[i].data === undefined || reads[i].isPrevious)
  const due = months.filter((_, i) => lacks[i] || marks.has(keys[i]))
  const span = useFetch<GetEventsResponse>(due.length ? spanRead(due[0], due[due.length - 1]) : '', undefined, split.due, OWN_ERRORS)

  // The view read again: its one read over its months, the answer cut into them as the first read's is. A failure is
  // said over this view's grid until a read of it answers.
  const [stumbled, setStumbled] = useState<{ at: string; error: unknown }>()
  const readView = useMemo(() => async () => {
    const was = monthsIn(whole).map((m) => keptAt(cache, monthRead(m)))
    try {
      const got = await axiosInstance.get<GetEventsResponse>(whole, OWN_ERRORS)
      setStumbled(undefined)
      split.fill(got.data, whole, was)
    } catch (error) {
      setStumbled({ at: whole, error })
    }
  }, [whole, cache, split])

  // A read past the range keeps its last answer (keepPreviousData): only the range's count is read.
  const answers = reads.map((r, i) => (i < n ? r.data : undefined))
  // eslint-disable-next-line react-hooks/exhaustive-deps -- MOST answers, a fixed count: merged again only when one changes
  const events = useMemo(() => mergeMonths(answers), answers)
  const failed = span.isError ?? (stumbled?.at === whole ? stumbled.error : undefined) ?? reads.slice(0, n).find((r) => r.isError)?.isError
  const status: CalendarRangeState['status'] = failed ? 'error' : lacks.includes(true) ? 'loading' : 'ready'
  const answered = answers.some((a) => a !== undefined && a !== COLD)
  const mutates = reads.map((r, i) => (i < n ? r.mutate : undefined))

  const mutate = useMemo<KeyedMutator<GetEventsResponse>>(() => {
    const at = months
    const each = mutates.slice(0, at.length) as KeyedMutator<GetEventsResponse>[]
    const shown = view.split(',')
    return async (data, opts) => {
      let got: (GetEventsResponse | undefined)[] = []
      if (data !== undefined) {
        // The change is made to what's kept as it stands, each month's own first; each month keeps its part of it. One
        // written as a function of the answer reaches the months kept off screen too; one given whole is the view's.
        const all = [...at, ...(typeof data === 'function' ? keptMonths(cache).filter((m) => !shown.includes(monthRead(m))) : [])]
        const was = all.map((m) => keptAt(cache, monthRead(m)))
        const change = (i: number) => (own?: GetEventsResponse) => {
          if (own === undefined) return own
          const range = { ...own, data: mergeMonths([own, ...was.filter((_, j) => j !== i)]) }
          const next = (typeof data === 'function' ? data(range) : data) as GetEventsResponse | undefined
          return next ? cut(next, all[i], own) : own
        }
        // No month reads on its own: a read asked for is the view's one read, below.
        const quiet = typeof opts === 'object' ? { ...opts, revalidate: false } : { revalidate: false }
        got = (await Promise.all(each.map((m, i) => m(change(i), quiet)))) as (GetEventsResponse | undefined)[]
        await Promise.all(all.slice(at.length).map((m, j) => put(monthRead(m), change(at.length + j), { revalidate: false })))
      }
      // No change, or one that asks to read again: the view's one read. Never mutate(undefined, …): that would blank a key.
      if (data === undefined || readsAgain(opts)) await readView()
      const first = got.find((g) => g !== undefined)
      return first && { ...first, data: mergeMonths(got) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- MOST mutators, a fixed count, and the months by their keys
  }, [...mutates, readView, view, cache, put])
  const retry = useMemo(() => () => void mutate(), [mutate])

  // A focus (as SWR hears one: the window's focus or the page shown again) or a reconnect reads the view again, its one
  // read; the months' keys never read for them.
  const latest = useRef(readView)
  useEffect(() => {
    latest.current = readView
  }, [readView])
  useEffect(() => {
    let quietUntil = 0
    const focused = () => {
      if (!isVisible() || !isOnline() || Date.now() < quietUntil) return
      quietUntil = Date.now() + FOCUS_QUIET
      void latest.current()
    }
    const online = () => void latest.current()
    window.addEventListener('focus', focused)
    document.addEventListener('visibilitychange', focused)
    window.addEventListener('online', online)
    return () => {
      window.removeEventListener('focus', focused)
      document.removeEventListener('visibilitychange', focused)
      window.removeEventListener('online', online)
    }
  }, [isVisible, isOnline])

  // A live change (or one made outside the calendar) heard while a month it touches is kept off screen marks the
  // month (the view's own months the live path reads again at once): stepped to, it is read again in the view's one
  // read, its kept answer on screen meanwhile.
  useEffect(() => onCalendarLive((these) => {
    const shown = view.split(',')
    for (const m of keptMonths(cache)) {
      const at = monthRead(m)
      if (!shown.includes(at) && these.some((c) => showsLive(at, c, (k) => keptAt(cache, k)))) marksOf(cache).add(at)
    }
  }), [view, cache])

  // The next month in the direction of travel (after the range's end, or before its start going back), read into its
  // key when the page is idle once the view's read has settled, unless it is kept; the direction follows every change
  // of range. Kept is asked again as the answer comes: a month filled meanwhile keeps the fresher answer. A failed read
  // is left for the view's read when the calendar gets there.
  const from = +range.start, to = +range.end
  const settled = status !== 'loading'
  const travel = useRef({ from, by: 1 as 1 | -1 })
  useEffect(() => {
    const was = travel.current
    const by = from === was.from ? was.by : from < was.from ? -1 : 1
    travel.current = { from, by }
    if (!settled) return
    const next = monthRead(addMonths(new Date(by > 0 ? to : from), by))
    return whenIdle(() => {
      if (!keptAt(cache, next)) axiosInstance.get<GetEventsResponse>(next, OWN_ERRORS).then((got) => void (keptAt(cache, next) || seedKey(put, next, got.data)), () => {})
    })
  }, [from, to, settled, cache, put])

  return useMemo(() => ({ events, status, answered, error: failed, retry, mutate }), [events, status, answered, failed, retry, mutate])
}
