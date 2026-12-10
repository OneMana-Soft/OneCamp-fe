"use client"

import { useEffect, useMemo, useReducer, useRef, useState } from "react"
import { useSWRConfig, type Middleware, type SWRResponse } from "swr"
import { isAbortedRequest } from "@/lib/http/aborted"
import { retryAfterSeconds } from "@/lib/http/retryAfter"

/** The least time between two searches leaving, so a fast link can't send one a key. */
export const SEND_FLOOR_MS = 100
/**
 * How long the keys rest before the text typed so far leaves (fluid-13): a
 * beat longer than the gap between two keys of a person typing on. LIVE's
 * palette and search page waited 150 ms after the last key, and sent one
 * search a text.
 */
export const SEND_PAUSE_MS = 200
/**
 * While the keys keep coming, how far the text must have grown past the last
 * one that left before it leaves too, once that one has landed: the landed
 * answer, narrowed to what is typed (lib/search/narrow), stands in for the
 * keys in between. A search per landed answer was 8 for "launch email" in the
 * palette and 9 on the phone's search page (MAIN, 5 Dec); now 3.
 */
export const SEND_GROWTH_CHARS = 6
/**
 * A token bucket per box: a phrase goes at full speed, and a minute of typing
 * sends at most SEND_BURST + 60 x SEND_REFILL_PER_SECOND = 190, under the
 * search page's 300 a minute per member (backend
 * controllers/SearchQuery/searchController.go).
 */
export const SEND_BURST = 10
export const SEND_REFILL_PER_SECOND = 3
export const BUSY_WAIT_DEFAULT_MS = 2_000
// The search page's limit is a minute's.
export const BUSY_WAIT_MAX_MS = 60_000

/** The wait a 429 asks for; undefined for any other failure, which the box doesn't wait on. */
export function busyWaitMs(failure: unknown, now = Date.now()): number | undefined {
    const res = (failure as { response?: { status?: number; headers?: Record<string, unknown> } } | null | undefined)?.response
    if (res?.status !== 429) return undefined
    const header = res.headers?.["retry-after"]
    const seconds = retryAfterSeconds(header == null ? null : String(header), now)
    return Math.min(seconds === undefined ? BUSY_WAIT_DEFAULT_MS : seconds * 1000, BUSY_WAIT_MAX_MS)
}

export interface TypedQueryOptions {
    /** How the landed text's search failed (SWR's error): a 429 holds the box. */
    failure?: unknown
    /** Asks for a 429's text again (SWR's mutate) once its wait has passed, when nothing newer is typed. */
    resend?: () => void
    minLength?: number
}

/**
 * The text a search box sends while it's typed in (fluid-13): the first text
 * at once; while the keys keep coming, one search in flight per box, the
 * newest text going once `landed` (the last text whose search answered or
 * failed) catches up and the text has grown SEND_GROWTH_CHARS past it; and
 * the text typed so far as soon as the keys rest (SEND_PAUSE_MS), the search
 * it supersedes aborted (useSupersededAbort), so an older text's answer never
 * follows a newer one's. A 429 holds the box quietly until its wait has
 * passed; the callers keep their last answer meanwhile.
 *
 * The send is decided while rendering, so the request leaves after the key's
 * own commit: a debounce's timer cost a second commit before it left.
 */
export function useTypedQuery(input: string, landed: string | null, { failure, resend, minLength = 2 }: TypedQueryOptions = {}): string {
    const typed = input.trim()
    const wanted = typed.length >= minLength ? typed : ""
    // Each send is a new object, so the same text sent again (after a 429) is a send too.
    const [sent, setSent] = useState({ text: wanted, again: false })
    // The 429 whose text was sent again: until another answer lands, that search is in flight.
    const [resentFor, setResentFor] = useState<unknown>(undefined)
    const leftAt = useRef(Number.NEGATIVE_INFINITY)
    const bucket = useRef({ tokens: SEND_BURST, at: Number.NEGATIVE_INFINITY })
    // Each 429's end, from when the box first saw it, so a re-render (or the
    // same refusal met again in SWR's cache) never starts its wait over.
    const busyEnds = useRef(new WeakMap<object, number>())
    const resendRef = useRef(resend)
    const [woken, wake] = useReducer((n: number) => n + 1, 0)

    const now = performance.now()
    // When the text last changed: the keys' rest is timed from it. A ref, set
    // while rendering: as state, each key would draw the box once more.
    const typedAt = useRef({ text: wanted, at: Number.NEGATIVE_INFINITY })
    if (typedAt.current.text !== wanted) typedAt.current = { text: wanted, at: now }
    const restsAt = typedAt.current.at + SEND_PAUSE_MS
    const busyMs = busyWaitMs(failure)
    let busyUntil = 0
    if (busyMs !== undefined && typeof failure === "object" && failure !== null) {
        busyUntil = busyEnds.current.get(failure) ?? now + busyMs
        busyEnds.current.set(failure, busyUntil)
    }
    const answered = landed === sent.text && (resentFor === undefined || resentFor !== failure)
    const moved = wanted !== sent.text
    const again = !moved && wanted !== "" && answered && busyUntil > 0
    const grown = answered && wanted.length >= sent.text.length + SEND_GROWTH_CHARS
    const due = moved ? wanted === "" || sent.text === "" || grown || now >= restsAt : again
    const b = bucket.current
    const tokens = Math.min(SEND_BURST, b.tokens + ((now - b.at) * SEND_REFILL_PER_SECOND) / 1000)
    const wait =
        !due || wanted === ""
            ? 0
            : Math.max(
                  sent.text === "" ? 0 : leftAt.current + SEND_FLOOR_MS - now,
                  busyUntil - now,
                  tokens >= 1 ? 0 : ((1 - tokens) * 1000) / SEND_REFILL_PER_SECOND,
              )
    if (due && wait <= 0) {
        setSent({ text: wanted, again })
        if (again) setResentFor(failure)
    }

    useEffect(() => {
        resendRef.current = resend
    })
    useEffect(() => {
        if (!sent.text) return
        const at = performance.now()
        leftAt.current = at
        const was = bucket.current
        bucket.current = { tokens: Math.min(SEND_BURST, was.tokens + ((at - was.at) * SEND_REFILL_PER_SECOND) / 1000) - 1, at }
        if (sent.again) resendRef.current?.()
    }, [sent])
    // Held by the floor, the budget or a 429: look again when it has passed.
    // Keyed by when (a whole ms, never early), not by how long: the wait is a
    // little less on every render, and re-armed each time its timer woke the
    // box once more for nothing, a commit of the whole palette. A timer that
    // woke a little early (a timer's clock isn't performance.now's) arms
    // again for what is left.
    // A text not yet due looks again when the keys have rested.
    const wakeAt = due ? (wait <= 0 ? 0 : Math.ceil(now + wait)) : moved && wanted !== "" ? Math.ceil(restsAt) : 0
    useEffect(() => {
        if (wakeAt === 0) return
        const t = setTimeout(wake, Math.max(0, wakeAt - performance.now()))
        return () => clearTimeout(t)
    }, [wakeAt, woken])

    return sent.text
}

/**
 * The signal for a box's search under `key` (fluid-13): when the key moves on,
 * the search for the key before is aborted, so a search the typing has
 * superseded stops in the browser and the server sees it go (a request
 * already answered is untouched). Not on unmount: React's StrictMode runs a
 * cleanup on its trial mount, and the search the box opened with would fail.
 */
export function useSupersededAbort(key: string): AbortSignal {
    const ask = useMemo(() => new AbortController(), [key])
    const last = useRef(ask)
    useEffect(() => {
        if (last.current !== ask) last.current.abort()
        last.current = ask
    }, [ask])
    return ask.signal
}

/**
 * SWR middleware for a box's search, so it draws as the typing goes (fluid-13,
 * CR 4493): an answer that lands while the keys are still coming draws with
 * the next key, not in a commit of its own. SWR draws a reader again for each
 * field of its state the reader READ, so the reader is handed the key's entry
 * from SWR's cache as plain values, read as it renders, and is drawn at once
 * only for the text typed now (`sent`, what useTypedQuery sent, is `typed`,
 * the field's trimmed text): its answer when it changes what is kept, its
 * failure, and a try again for its failed search as it leaves (so "trying
 * again" shows). Any other answer waits for the next key, or for
 * useTypedQuery's wake, armed while the typed text is ahead of the sent one.
 * Through `use` in the read's SWR options, so hooks/useFetch carries none of it.
 */
export const drawnAsTyped = (sent: string, typed: string): Middleware => (useSWRNext) => (key, fetcher, config) => {
    const { cache, compare } = useSWRConfig()
    const [, draw] = useReducer((n: number) => n + 1, 0)
    // The text typed now, as the last render saw it: an answer comes between renders.
    const typedNow = useRef(typed)
    typedNow.current = typed
    const drawIfTyped = () => {
        if (sent === typedNow.current) draw()
    }
    // The boxes' keys are strings, and SWR keeps a string key's entry under the string.
    const asked = typeof key === "string" && key !== ""
    const kept = () => (asked ? cache.get(key as string) : undefined)
    const { mutate } = useSWRNext(
        key,
        fetcher &&
            ((...args: Parameters<typeof fetcher>) => {
                const was = kept()
                if (was?.data === undefined && was?.error !== undefined && !isAbortedRequest(was.error)) drawIfTyped()
                return fetcher(...args)
            }),
        {
            ...config,
            // Called before SWR keeps the answer: what is kept now is the answer before.
            onSuccess: (answer, ...rest) => {
                const before = kept()?.data
                if (before === undefined || !compare(before, answer)) drawIfTyped()
                config.onSuccess?.(answer, ...rest)
            },
            onError: (...args) => {
                drawIfTyped()
                config.onError?.(...args)
            },
        },
    )
    const entry = kept()
    const data = entry?.data
    // An aborted search kept in the cache is no failure: a text typed again asks again, so it is asking.
    const isLoading = asked && data === undefined && (entry?.error === undefined || isAbortedRequest(entry.error) || entry.isLoading === true)
    return { data, error: entry?.error, isLoading, isValidating: !!entry?.isValidating, mutate } as SWRResponse<typeof data>
}
