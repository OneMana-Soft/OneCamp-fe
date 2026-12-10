/**
 * How a Google or Outlook sync stands, in the person's own words: the
 * Calendars panel says them (lib/calendar/calendarSync), and an admin's sync
 * ledger (lib/calendar/syncLedger) says the same of anyone's. A module of its
 * own, with no requests, so the admin's lazy card reaches no shared core. Pure.
 */

import { relativeTime } from "@/lib/utils/relativeTime"
import { clockTime, dayAndTime } from "@/lib/utils/date/clock"
import { SYNC, type SyncProvider } from "@/lib/calendar/syncProviders"

/** Why the provider couldn't be read, as a class, never its own words. */
export type ReadError = "unreachable" | "rate_limited" | "provider_error"

/** What the words read of a sync (calendarSync's CalendarSync is one). */
export interface SyncStanding {
  state: "none" | "moving" | "synced" | "failed" | "broken"
  /** Left out where it isn't known (an admin's ledger). */
  progress?: number
  error?: string
  last_synced_at?: string
  stale_since?: string | null
  read_error?: ReadError
}

const READ: Record<ReadError, string> = { unreachable: "hasn't answered", rate_limited: "asked us to slow down", provider_error: "had a problem on its side" }

/** A read error's class as one calm sentence: "Google hasn't answered"; "" for none, or a class it doesn't know. Pure. */
export function readErrorWords(provider: SyncProvider, error: string | undefined): string {
  const why = error && Object.prototype.hasOwnProperty.call(READ, error) ? READ[error as ReadError] : ""
  return why ? `${SYNC[provider].name} ${why}` : ""
}

/**
 * A sync still on that its provider can't be read for (gcal-18: down, timing
 * out or slowing us down since the server's stale_since, over half an hour),
 * in one calm sentence for each class with the time it was last in step (its
 * day too once that isn't today): "Google hasn't answered since 2:05 PM",
 * "Outlook asked us to slow down · last in step 2:05 PM"; "" while it's in
 * step (one failed read is not news) or isn't on. The Calendars panel says it
 * (syncWords), and the closed Calendars button (useSyncNote). Pure.
 */
export function staleWords(provider: SyncProvider, s: SyncStanding | undefined, now = Date.now()): string {
  const d = s?.state === "synced" && s.stale_since ? new Date(s.stale_since) : undefined
  if (!d || isNaN(+d)) return ""
  const name = SYNC[provider].name
  const at = d.toDateString() === new Date(now).toDateString() ? clockTime(d) : dayAndTime(d)
  const why = readErrorWords(provider, s?.read_error)
  if (!why) return `Not in step with ${name} since ${at}`
  return why + (s?.read_error === "unreachable" ? " since " : " · last in step ") + at
}

/**
 * What the Calendars panel says of it: "Moving from Google · 45%", "In step
 * with Outlook · 2m ago", "Google stopped answering" (the action beside it,
 * Connect Google again, says what to do). Pure.
 *
 * A sync still on that its provider can't be read for says so (staleWords).
 */
export function syncWords(provider: SyncProvider, s: SyncStanding | undefined, now: number = Date.now()): string {
  const name = SYNC[provider].name
  if (!s || s.state === "none") return ""
  if (s.state === "moving") return typeof s.progress === "number" ? `Moving from ${name} · ${s.progress}%` : `Moving from ${name}`
  if (s.state === "failed") return s.error || `The move from ${name} didn't finish.`
  if (s.state === "broken") return `${name} stopped answering`
  const stale = staleWords(provider, s, now)
  if (stale) return stale
  const when = s.last_synced_at ? relativeTime(s.last_synced_at, now) : ""
  return when ? `In step with ${name} · ${when}` : `In step with ${name}`
}

/**
 * The provider's status line, said once on the computer and the phone: the
 * account and how the sync stands while it moves, is in step or stopped
 * ("sam@gmail.com · Google stopped answering"). A failed move's why goes
 * under its action instead. Pure.
 */
export function syncLine(provider: SyncProvider, account: string | undefined, s: SyncStanding | undefined): string {
  const said = s?.state === "moving" || s?.state === "synced" || s?.state === "broken"
  return [account, said ? syncWords(provider, s) : ""].filter(Boolean).join(" · ")
}

/**
 * What the person can do about the sync now, and its words: move everything
 * (before anything moved, or before the sync is read), try a move that
 * failed again, or connect the provider again once it stopped answering.
 * Nothing while it moves or is in step. Pure.
 */
export function syncNext(provider: SyncProvider, s: SyncStanding | undefined): { label: string; reconnect: boolean } | undefined {
  const name = SYNC[provider].name
  if (s?.state === "moving" || s?.state === "synced") return undefined
  if (s?.state === "broken") return { label: `Connect ${name} again`, reconnect: true }
  return { label: s?.state === "failed" ? `Try the move from ${name} again` : `Move everything from ${name}`, reconnect: false }
}
