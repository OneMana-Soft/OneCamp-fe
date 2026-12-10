import axios, { type AxiosRequestConfig, type AxiosResponse } from "axios"
import axiosInstance from "@/lib/axiosInstance"

/**
 * A read asked for before the hook that reads it has mounted (fluid-03): a
 * conversation's first page goes out beside the read its view waits on (a
 * channel's info, the other person, a group's people), not one round trip
 * after it (hooks/useConversation useOpeningPageAhead). The answer waits here,
 * out of SWR's cache, so nothing draws it: the list's own read (useFetch, with
 * TAKE_AHEAD) is answered with it, once, and does with it all it does with an
 * answer from the server. A failed read is never handed on: the list's read
 * goes to the server itself and says its failure as ever. Gone after AHEAD_MS,
 * or as soon as whoever asked drops it (its view went), so no list opens on an
 * old page.
 */
// 3 s: the list takes its answer one round trip after the ask (when the read
// its view waits on answers), so a short hold is plenty. A view whose read is
// slower than that reads its page again itself, the early one wasted. Shorter
// is safer too: a list not yet in the store is seeded from the answer without
// a deletions check (lib/utils/recentlyLoaded holdLoaded), so an edit that
// came live between the ask and the take is lost, and a delete undone, until
// the next merge; the hold caps that time.
const AHEAD_MS = 3_000
type Ahead = { at: number; answer: Promise<AxiosResponse | undefined> }
const ahead = new Map<string, Ahead>()
// Each answer handed on, and when it was asked: a merge is authoritative from then (hooks/useConversation).
const asked = new WeakMap<object, number>()

/** Asks for url now, unless it is already on its way; returns what drops it. */
export function readAhead(url: string): () => void {
  const was = ahead.get(url)
  // The get runs in a then, so one that throws at once (a test's instance without get) is a failed read, skipped, not
  // a throw out of the view's layout effect.
  const entry = was ?? { at: Date.now(), answer: Promise.resolve(url).then((u) => axiosInstance.get(u, { suppressErrorToast: true })).catch(() => undefined) }
  ahead.set(url, entry)
  const drop = () => void (ahead.get(url) === entry && ahead.delete(url))
  if (!was) setTimeout(drop, AHEAD_MS)
  return drop
}

/** Whether url's answer waits here, for a read with TAKE_AHEAD to take. */
export const readingAhead = (url: string): boolean => ahead.has(url)

/**
 * A read held for the one read it was made for (fluid-03: a conversation's
 * reads, asked at idle or on the pointer's rest before its open,
 * lib/conversation/warmNext; the same mechanism as the thread head's, MAIN's
 * one-mechanism ruling of 7 Dec, less its takeHeldNow, which only a thread's
 * first render uses). Like readAhead's, its answer waits here, out of SWR's
 * cache, for AHEAD_MS, and a failed one is never handed on. Unlike it: it is
 * silent (no progress bar, since nothing on screen waits for it yet); it is
 * taken only by a read with the same method, path and params (TAKE_HELD),
 * never by any other read of the address; and one dropped before it was taken
 * is stopped (aborted), since nobody will take it.
 *
 * A caller may give a held read a longer life (life: at most HELD_MAX_MS; still
 * dropped and stopped at once by what holdAhead returns), and headers sent on
 * the held read alone: they are no part of its identity (the taker's read
 * states none) nor of any other read.
 */
type Held = { at: number; stop: AbortController; answer: Promise<AxiosResponse | undefined> }
const held = new Map<string, Held>()
// The read's identity: method, path and params, as its taker states them.
const heldKey = (url: string, method = "get", params?: unknown): string =>
  `${method.toLowerCase()} ${url}${params && typeof params === "object" && Object.keys(params).length ? ` ${JSON.stringify(params)}` : ""}`

const HELD_MAX_MS = 60_000
type HoldOptions = { headers?: Record<string, string>; life?: number }

/**
 * Asks for url (a GET, no params) now, unless it is already held; returns what drops it, and stops it if untaken.
 * life (ms, default AHEAD_MS, at most HELD_MAX_MS) and headers apply to the read this call makes, not to one already held.
 */
export function holdAhead(url: string, { headers, life = AHEAD_MS }: HoldOptions = {}): () => void {
  const key = heldKey(url)
  const was = held.get(key)
  let entry = was
  if (!entry) {
    const made: Held = { at: Date.now(), stop: new AbortController(), answer: Promise.resolve(undefined) }
    // As readAhead's: the get runs in a then, so one that throws at once is a failed read. silent: the instance's own
    // flag (lib/axiosInstance: no progress bar).
    made.answer = Promise.resolve(url)
      .then((u) => axiosInstance.get(u, { suppressErrorToast: true, silent: true, signal: made.stop.signal, ...(headers ? { headers } : {}) } as AxiosRequestConfig))
      .catch(() => undefined)
    entry = made
  }
  held.set(key, entry)
  const mine = entry
  const drop = () => {
    if (held.get(key) !== mine) return
    held.delete(key)
    mine.stop.abort()
  }
  if (!was) setTimeout(drop, Math.min(Math.max(0, life), HELD_MAX_MS))
  return drop
}

/** Whether url's held answer waits here (or is on its way), for its read to take. */
export const holdingAhead = (url: string): boolean => held.has(heldKey(url))

/** A read's config that takes the answer held for exactly it (method, path, params), once; the network otherwise. */
export const TAKE_HELD: AxiosRequestConfig = {
  adapter: async (config) => {
    const key = config.url ? heldKey(config.url, config.method, config.params) : ""
    const entry = held.get(key)
    if (entry) held.delete(key)
    const res = entry && (await entry.answer)
    if (!entry || !res) return axios.getAdapter(axiosInstance.defaults.adapter)(config)
    if (res.data && typeof res.data === "object") asked.set(res.data, entry.at)
    return { ...res, config }
  },
}

/** A read's config that takes its url's answer read ahead, once; the network when there is none, or it failed. */
export const TAKE_AHEAD: AxiosRequestConfig = {
  adapter: async (config) => {
    const entry = config.url ? ahead.get(config.url) : undefined
    if (entry) ahead.delete(config.url!)
    const res = entry && (await entry.answer)
    // None waiting, or it failed: the network, as the instance itself goes there.
    if (!entry || !res) return axios.getAdapter(axiosInstance.defaults.adapter)(config)
    if (res.data && typeof res.data === "object") asked.set(res.data, entry.at)
    return { ...res, config }
  },
}

/** When an answer handed on by TAKE_AHEAD was asked for; undefined for any other. */
export const askedAheadAt = (data: unknown): number | undefined => (data && typeof data === "object" ? asked.get(data) : undefined)

/** What a read of url takes ahead with: its held answer (a conversation read before its open, fluid-03), its view's ask as it opened, or nothing. */
export const takeAheadOf = (url: string): AxiosRequestConfig | undefined => (holdingAhead(url) ? TAKE_HELD : ahead.has(url) ? TAKE_AHEAD : undefined)
