"use client"

/**
 * An event changed, told live (calendar head A, gcal-5): the backend's
 * MESSAGE_CALENDAR_LIVE carries its id and window alone ({event_id, from,
 * to}), to who may read it. hooks/useMqttMessageHandler raises it as a window
 * event; it loads with every page, so it writes the name itself, without this
 * import, and a test holds the two equal. An open calendar reads again what
 * the change touches: a list over a range it overlaps, or the event itself.
 */
import { useEffect } from "react"
import { appMutate, cachedData } from "@/lib/swrMutate"
import { showsEvent } from "@/lib/calendar/eventCache"
import { seriesIdOf } from "@/lib/calendar/instanceId"

export const CALENDAR_LIVE_EVENT = "onecamp:calendar-live"

/**
 * A change made outside the calendar (the event panel's save, the calendar
 * options drawer's import or move), told by a window event: useCalendarLive and
 * Home's today hear it. The panel, the drawer and Home's today write the name
 * themselves, so their chunks hold none of this file (gcal-10's size ruling);
 * liveEvent.test.ts holds them equal.
 */
export const CALENDAR_CHANGED_EVENT = "onecamp:calendar-changed"

/** What a live message says changed. */
export interface CalendarLive {
  event_id: string
  from: number
  to: number
}

/** A live message's data, or null when it isn't one. Pure. */
export function calendarLiveOf(data: unknown): CalendarLive | null {
  const d = data as { event_id?: unknown; from?: unknown; to?: unknown } | null
  if (!d || typeof d.event_id !== "string" || !d.event_id) return null
  const from = Date.parse(String(d.from ?? "")), to = Date.parse(String(d.to ?? ""))
  return { event_id: d.event_id, from: Number.isNaN(from) ? -Infinity : from, to: Number.isNaN(to) ? Infinity : to }
}

// A list's range: its two ends, by the names the lists of events use.
const ENDS = [["startDate", "endDate"], ["from", "to"]]

/**
 * Whether a live change reads a cached answer again: the event itself (as
 * showsEvent says), a list over a range its window meets, or a list whose
 * cached answer holds the event, so a moved event leaves its old place too. Pure.
 */
export function showsLive(key: unknown, c: CalendarLive, cached?: (key: string) => unknown): boolean {
  if (!showsEvent(key, null)) return showsEvent(key, c.event_id)
  const q = new URLSearchParams(String(key).split("?")[1] ?? "")
  const [from, to] = (ENDS.find(([f]) => q.has(f)) ?? []).map((n) => Date.parse(q.get(n) ?? ""))
  if (!(c.to < from || c.from > to)) return true
  const listed = (cached?.(String(key)) as { data?: unknown } | undefined)?.data
  return Array.isArray(listed) && listed.some((e: { event_uuid?: unknown; id?: unknown }) => [e?.event_uuid, e?.id].some((x) => typeof x === "string" && seriesIdOf(x) === c.event_id))
}

// Who else hears a burst as it is read again: the range hook, for the months it
// keeps off screen (a list with no reader on screen isn't read again here).
const hearers = new Set<(these: CalendarLive[]) => void>()

/** Hears each burst of live changes as it is read again; answers the way to stop hearing. */
export function onCalendarLive(hear: (these: CalendarLive[]) => void): () => void {
  hearers.add(hear)
  return () => void hearers.delete(hear)
}

/** Every list of events, whenever: a change whose window isn't known here. */
const ANYWHERE: CalendarLive = { event_id: "", from: -Infinity, to: Infinity }

/**
 * Events changed outside the calendar's own mutate (the event panel's save, an
 * import): read again as a live burst is, never blanked (no data is given), and
 * the months kept off screen are marked, read when next shown. Those two reach
 * it through CALENDAR_CHANGED_EVENT, which useCalendarLive hears.
 */
export function eventsChanged(these: CalendarLive[] = [ANYWHERE]): void {
  void appMutate((key) => these.some((c) => showsLive(key, c, cachedData)))
  for (const hear of hearers) hear(these)
}

/**
 * While mounted, reads again what live changes touch, once for a burst (the
 * messages of the next waitMs go with the first), and tells onCalendarLive's
 * hearers at that moment, both through eventsChanged. A change made outside the
 * calendar (CALENDAR_CHANGED_EVENT) goes through eventsChanged at once.
 */
export function useCalendarLive(waitMs = 300) {
  useEffect(() => {
    let waiting: CalendarLive[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const heard = (e: Event) => {
      const c = calendarLiveOf((e as CustomEvent).detail)
      if (!c) return
      waiting.push(c)
      timer ??= setTimeout(() => {
        const these = waiting
        waiting = []
        timer = undefined
        eventsChanged(these)
      }, waitMs)
    }
    const changed = () => eventsChanged()
    window.addEventListener(CALENDAR_LIVE_EVENT, heard)
    window.addEventListener(CALENDAR_CHANGED_EVENT, changed)
    return () => {
      window.removeEventListener(CALENDAR_LIVE_EVENT, heard)
      window.removeEventListener(CALENDAR_CHANGED_EVENT, changed)
      if (timer) clearTimeout(timer)
    }
  }, [waitMs])
}
