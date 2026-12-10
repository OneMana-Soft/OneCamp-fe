/**
 * Your change, kept (gcal-8 H3): a change of the owner's that Google's or
 * Outlook's later change replaced. Only the owner's own are listed (anyone
 * else's id is 404). Keep mine puts theirs back through the event edit;
 * Dismiss resolves it, nothing deleted.
 */

import { format } from "date-fns"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { useFetch } from "@/hooks/useFetch"
import { dayAndTime } from "@/lib/utils/date/clock"
import { SYNC, syncUrl, type SyncProvider } from "@/lib/calendar/syncProviders"
import { allDayLastDay, localDate } from "@/lib/calendar/allDay"
import type { CalendarEventInterface } from "@/types/calendar"

/** An instant (timed), or a day "YYYY-MM-DD" (all day; the end's the day after). */
export interface When {
  at?: string
  zone?: string
  date?: string
}

export interface LosingVersion {
  title: string
  start: When
  end: When
  all_day: boolean
  location: string
  notes: string
}

export interface SyncConflict {
  id: string
  event_uuid: string
  provider: SyncProvider
  losing: LosingVersion
  won_at?: string
  created_at: string
}

export interface SyncConflicts {
  conflicts: SyncConflict[]
  next?: string
}

export const CONFLICTS_URL = "/calendar/sync/conflicts"
const FIRST = `${CONFLICTS_URL}?limit=50`
const NONE: SyncConflict[] = []
const route = (id: string, what: "keep" | "dismiss") => `${CONFLICTS_URL}/${encodeURIComponent(id)}/${what}`

export async function listConflicts(cursor?: string): Promise<SyncConflicts> {
  const res = await axiosInstance.get(cursor ? `${FIRST}&cursor=${encodeURIComponent(cursor)}` : FIRST, OWN_ERRORS)
  return (res.data?.data as SyncConflicts | undefined) ?? { conflicts: [] }
}

export async function keepMine(id: string): Promise<void> {
  await axiosInstance.post(route(id, "keep"), {}, OWN_ERRORS)
}

export async function dismissConflict(id: string): Promise<void> {
  await axiosInstance.post(route(id, "dismiss"), {}, OWN_ERRORS)
}

type Read = { data?: { state?: string } }
const CACHED = { revalidateOnMount: false, revalidateOnFocus: false, revalidateOnReconnect: false }

/** Whether Google or Outlook is kept in step, from the sync reads the calendar already made (never asked here). */
export function useSyncing(): boolean {
  const google = useFetch<Read>(syncUrl("google"), undefined, CACHED, OWN_ERRORS).data?.data
  const outlook = useFetch<Read>(syncUrl("microsoft"), undefined, CACHED, OWN_ERRORS).data?.data
  return [google, outlook].some((s) => !!s?.state && s.state !== "none")
}

/** The first page of the person's open conflicts (one key), read only while Google or Outlook is kept in step. */
export function useSyncConflicts(enabled: boolean) {
  const res = useFetch<{ data?: SyncConflicts }>(enabled ? FIRST : "", undefined, undefined, OWN_ERRORS)
  const conflicts = res.data?.data?.conflicts ?? NONE
  return {
    conflicts,
    next: res.data?.data?.next,
    byEvent: (uuid: string | undefined) => (uuid ? conflicts.find((c) => c.event_uuid === uuid) : undefined),
    byProvider: (p: SyncProvider) => conflicts.filter((c) => c.provider === p),
    refresh: () => res.mutate(),
  }
}

export const conflictHead = (p: SyncProvider) => `${SYNC[p].name}'s change replaced yours`

export const conflictCount = (p: SyncProvider, n: number) => `${SYNC[p].name} replaced ${n} of your changes`

function whenWords(v: LosingVersion): string {
  // A date that isn't one ("soon", 30 February) says no day rather than throw.
  const first = v.all_day ? localDate(v.start.date) : null
  if (first) {
    const last = allDayLastDay(first, localDate(v.end.date) ?? first)
    const from = format(first, "EEE d MMM")
    return `${last > first ? `${from} – ${format(last, "EEE d MMM")}` : from}, all day`
  }
  const start = new Date(v.start.at ?? "")
  return isNaN(+start) ? "" : dayAndTime(start, v.end.at ? new Date(v.end.at) : undefined)
}

function sameWhen(v: LosingVersion, e: CalendarEventInterface): boolean {
  if (v.all_day || e.event_all_day) return !!v.all_day === !!e.event_all_day && v.start.date === e.event_start_date && v.end.date === e.event_end_date
  return +new Date(v.start.at ?? "") === +new Date(e.event_start_time) && +new Date(v.end.at ?? "") === +new Date(e.event_end_time)
}

/** "Yours was: Planning · Fri 20 Nov, 9:00 AM – 10:00 AM": only what differs from the event now (title, time, place), or all without it. */
export function conflictWas(c: SyncConflict, e?: CalendarEventInterface): string {
  const v = c.losing
  const title = v.title ?? ""
  const place = (v.location ?? "").trim()
  const parts = e
    ? [title !== e.event_title ? title : "", sameWhen(v, e) ? "" : whenWords(v), place !== (e.event_location ?? "").trim() ? place || "no place" : ""]
    : [title, whenWords(v), place]
  const said = parts.filter(Boolean)
  return said.length ? `Yours was: ${said.join(" · ")}` : "Yours had other details"
}
