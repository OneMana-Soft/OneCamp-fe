/**
 * gcal-8 H1w, an admin's sync ledger: every person's Google or Outlook sync
 * link, how it stands in the person's own words (lib/calendar/syncWords), and
 * a break, which ends the link and tells its person an admin disconnected it.
 * The admin never sees a token, or the title or notes of anyone's event; no
 * admin path connects or acts as the person. It takes the page's own client
 * (as lib/calendar/rooms does), so the lazy card reaches no shared core.
 */

import type { AxiosInstance } from "axios"
import { SYNC, type SyncProvider } from "@/lib/calendar/syncProviders"
import { readErrorWords, staleWords, syncWords, type SyncStanding } from "@/lib/calendar/syncWords"
import { relativeTime } from "@/lib/utils/relativeTime"
import { displayNameOf, firstNameOf } from "@/lib/personName"

export const ADMIN_SYNC = "/admin/calendar/sync"
export const LINK_GONE = "That sync link isn't there any more."
export const BREAK_UNFINISHED = "Couldn't finish disconnecting. Try again."

export type LedgerState = "moving" | "synced" | "failed" | "broken"
export type LedgerProvider = "google" | "outlook"

/** One link as GET /admin/calendar/sync answers it. */
export interface LedgerRow {
  id: string
  person: { user_uuid?: string; user_name?: string; user_full_name?: string; user_profile_object_key?: string }
  provider: LedgerProvider
  /** The connected address. */
  account?: string
  state: LedgerState
  last_synced_at?: string
  stale_since?: string | null
  /** The same classes the person's own sync answers (read_error). */
  error_class?: string
  refusals: number
  /** CR-448 NB3: the person's, across their links, not this link's; never ages out. */
  dead_sends: number
}

export interface LedgerPage {
  links: LedgerRow[]
  next?: string
}

export interface LedgerQuery {
  state?: LedgerState
  provider?: LedgerProvider
  cursor?: string
}

export type SyncLedgerHttp = Pick<AxiosInstance, "get" | "post">
const QUIET = { suppressErrorToast: true } as const

/** The API's own filters, then the last page's next cursor. Pure. */
export function ledgerUrl(q: LedgerQuery): string {
  const p = new URLSearchParams()
  if (q.state) p.set("state", q.state)
  if (q.provider) p.set("provider", q.provider)
  if (q.cursor) p.set("cursor", q.cursor)
  const s = p.toString()
  return s ? `${ADMIN_SYNC}?${s}` : ADMIN_SYNC
}

export async function listSyncLedger(http: SyncLedgerHttp, q: LedgerQuery): Promise<LedgerPage> {
  const res = await http.get<{ data?: LedgerPage }>(ledgerUrl(q), QUIET)
  const page = res.data?.data
  return { links: page?.links ?? [], next: page?.next || undefined }
}

/**
 * broken: 204, new or a replay; gone: 404; unfinished: 500, or a 503 with no
 * code (the server's answer when clearing the tokens fails, CR-460 F1), broken
 * with its tokens kept, which a retry finishes. Anything else throws, a 503
 * with the calendar's code too, so the confirm says its own sentence.
 */
export type BreakOutcome = "broken" | "gone" | "unfinished"

export async function breakLink(http: SyncLedgerHttp, id: string): Promise<BreakOutcome> {
  try {
    await http.post(`${ADMIN_SYNC}/break`, { link_id: id }, QUIET)
    return "broken"
  } catch (e) {
    const r = (e as { response?: { status?: number; data?: { code?: string } } })?.response
    if (r?.status === 404) return "gone"
    if (r?.status === 500 || (r?.status === 503 && !r.data?.code)) return "unfinished"
    throw e
  }
}

/** The ledger's provider is the person's sync provider. */
export const syncProviderOf = (p: LedgerProvider): SyncProvider => (p === "outlook" ? "microsoft" : "google")

export interface RowWords {
  /** The badge: a synced link not read for over half an hour is stale. */
  state: LedgerState | "stale"
  provider: string
  /** What the person's Calendars panel would say. */
  words: string
  /** The read error's sentence when the words don't already say it. */
  error: string
  lastSynced: string
  refusals: string
  deadSends: string
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** NB3: "3 changes didn't send (all of Sam's)"; "" for none. Pure. */
export function deadSendsWords(n: number, first: string): string {
  return n > 0 ? `${plural(n, "change", "changes")} didn't send (all of ${first}'s)` : ""
}

/** A row in the person's own words. Pure. */
export function rowWords(row: LedgerRow, now: number = Date.now()): RowWords {
  const provider = syncProviderOf(row.provider)
  const name = SYNC[provider].name
  const s: SyncStanding = { state: row.state, last_synced_at: row.last_synced_at, stale_since: row.stale_since, read_error: row.error_class as SyncStanding["read_error"] }
  const stale = staleWords(provider, s, now)
  const first = firstOf(row.person)
  return {
    state: stale ? "stale" : row.state,
    provider: name,
    // An admin's break, not the provider's (the server's error_class, CR-460 F2).
    words: row.error_class === "admin_disconnected" ? "An admin disconnected it" : syncWords(provider, s, now),
    error: stale ? "" : readErrorWords(provider, row.error_class),
    // An in-step or stale link's words already say when (CR-460 NB3).
    lastSynced: row.last_synced_at && row.state !== "synced" ? `Last synced ${relativeTime(row.last_synced_at, now)}` : "",
    refusals: row.refusals > 0 ? `${plural(row.refusals, "change", "changes")} ${name} refused` : "",
    deadSends: deadSendsWords(row.dead_sends, first),
  }
}

/** The name the ledger shows, and its first word for the sentences that name them again. */
export const nameOf = (person: LedgerRow["person"]) => displayNameOf(person) || "Someone"
export const firstOf = (person: LedgerRow["person"]) => firstNameOf(nameOf(person))

/** CR-448 NB2: what a break also ends, said before the admin breaks it. Pure. */
export function breakWarning(provider: LedgerProvider, first: string): string {
  const told = "They'll see that an admin disconnected it."
  return provider === "google"
    ? `This ends ${first}'s whole Google Calendar connection. Their calendar overlay, briefing and task sync stop too until they reconnect. ${told}`
    : `${first} will need to reconnect Outlook to sync again. ${told}`
}
