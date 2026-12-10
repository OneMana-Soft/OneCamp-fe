"use client"

import Link from "next/link"
import { forwardRef, useEffect, useMemo, useRef, useState, type ComponentPropsWithoutRef, type PointerEvent } from "react"

/**
 * A sidebar link that prefetches its route on intent, not on sight.
 *
 * Every sidebar link prefetched its whole route as soon as it was on screen,
 * so opening Home loaded the code of every place in the sidebar, about
 * 1.75 MB gzip on a cold cache, most of it for pages nobody opened. A desktop
 * gives notice before a click: the pointer comes over the link, or the
 * keyboard reaches it, a few hundred milliseconds ahead. The route is fetched
 * then, as fully as before. A touch on a tablet counts too, since it lands
 * before the click.
 *
 * A link to a doc does more with the notice (docs programme A2): after the
 * pointer has rested 100 ms, or at once on a touch, a focus or the press
 * itself, it fetches the doc's details and starts the doc's live session
 * (lib/docPrefetch.ts), so the page opens on a synced copy. That code loads
 * only then, never with the sidebar.
 *
 * So does the link to the Inbox (fluid-02): its first page is read with its
 * code, as the pointer comes over the link (lib/activity/inboxPrefetch), so
 * the Inbox opens on its rows instead of a round trip after the click. That
 * code loads then too: imported here, it and the feed's keys rode on every
 * route's first load (about +950 B gzip each).
 *
 * The phone's tab bar keeps prefetching on sight: a thumb gives no notice.
 * Its touch warms the place at once (warmPlaceNow).
 */

/** How long the pointer rests on a doc link before the doc is prefetched. */
export const DOC_INTENT_MS = 100

const DOC_HREF = /^(?:https?:\/\/[^/]+)?\/app\/doc\/([0-9a-zA-Z][0-9a-zA-Z-]{7,})(?:[/?#]|$)/
const INBOX_HREF = /^(?:https?:\/\/[^/]+)?\/app\/inbox(?:[?#]|$)/

/** A link's href as a path: a string, or an object's pathname. */
const pathOf = (href: unknown): string =>
  typeof href === "string" ? href : href && typeof href === "object" && "pathname" in href ? String((href as { pathname?: unknown }).pathname ?? "") : ""

/** The doc a link opens, or null for any other place. */
export function docIdOfHref(href: unknown): string | null {
  const m = DOC_HREF.exec(pathOf(href))
  return m ? m[1] : null
}

/** Prefetches a doc's details and session, loading that code on first use. */
export function prefetchDocOnIntent(docId: string): void {
  void import("@/lib/docPrefetch").then((m) => m.prefetchDoc(docId)).catch(() => {})
}

/** Reads the Inbox's first page into the cache, loading that code on first use. */
function prefetchInboxOnIntent(): void {
  void import("@/lib/activity/inboxPrefetch").then((m) => m.prefetchInboxPage()).catch(() => {})
}

/** What a place loads ahead of its open on intent, and how long the pointer rests on its link first. */
type Warm = { rest: number; run: () => void }

/** The Inbox's first page goes with its code, with no rest: one small read, kept (lib/activity/inboxPrefetch). */
const INBOX_WARM: Warm = { rest: 0, run: prefetchInboxOnIntent }

const docWarm = (docId: string): Warm => ({ rest: DOC_INTENT_MS, run: () => prefetchDocOnIntent(docId) })

/** What a link's place loads on intent: a doc's details and session, the Inbox's first page, or nothing. */
function warmOf(href: unknown): Warm | null {
  const docId = docIdOfHref(href)
  return docId ? docWarm(docId) : INBOX_HREF.test(pathOf(href)) ? INBOX_WARM : null
}

/** Warms the place a link opens at once (a phone's tab, on its touch): nothing for a place with nothing to warm. */
export function warmPlaceNow(href: unknown): void {
  warmOf(href)?.run()
}

/**
 * Loads the code a place's warm runs, with no read (the phone's tab bar, once
 * the phone is idle), so the tab's touch sends the place's read at once: the
 * Inbox's read waited for its 683 B chunk on every first touch (~40 ms at 4x
 * CPU on localhost, a round trip on a phone's network; fluid-02). Nothing for
 * a place whose warm loads no code of its own.
 */
export function loadWarmCode(href: unknown): void {
  if (warmOf(href) === INBOX_WARM) void import("@/lib/activity/inboxPrefetch").catch(() => {})
}

/**
 * A place's prefetch on intent, for whatever opens it: after the pointer has
 * rested its time (a doc's DOC_INTENT_MS), or at once on a touch, a focus or
 * the press itself (the press comes before the click and before the route's
 * code loads, so the place loads while the page is on its way). Nothing for
 * a place with nothing to warm.
 */
function useWarmIntent(warm: Warm | null) {
  const rest = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (rest.current && clearTimeout(rest.current)), [])
  return useMemo(() => {
    const settle = () => {
      if (rest.current) clearTimeout(rest.current)
      rest.current = null
    }
    const now = () => {
      settle()
      warm?.run()
    }
    return {
      onPointerEnter: (e: PointerEvent) => {
        if (!warm || e.pointerType === "touch") return
        settle()
        if (warm.rest > 0) rest.current = setTimeout(now, warm.rest)
        else now()
      },
      onPointerLeave: settle,
      onFocus: now,
      onTouchStart: now,
      onPointerDown: now,
    }
  }, [warm])
}

/** A doc's prefetch on intent (useWarmIntent), for whatever opens it. Nothing for no doc. */
export function useDocIntent(docId: string | null) {
  return useWarmIntent(useMemo(() => (docId ? docWarm(docId) : null), [docId]))
}

/** The prefetch on intent of whatever place a link opens (useWarmIntent): a doc, the Inbox, or nothing. */
function useHrefIntent(href: unknown) {
  const docId = docIdOfHref(href)
  const inbox = !docId && INBOX_HREF.test(pathOf(href))
  return useWarmIntent(useMemo(() => (docId ? docWarm(docId) : inbox ? INBOX_WARM : null), [docId, inbox]))
}

export const IntentLink = forwardRef<HTMLAnchorElement, Omit<ComponentPropsWithoutRef<typeof Link>, "prefetch">>(
  function IntentLink({ onPointerEnter, onPointerLeave, onFocus, onTouchStart, onPointerDown, ...props }, ref) {
    // Once wanted, it stays wanted: the route is in the cache from then on.
    const [intent, setIntent] = useState(false)
    const warm = useHrefIntent(props.href)
    return (
      <Link
        ref={ref}
        {...props}
        prefetch={intent}
        data-prefetch={intent ? "intent" : "off"}
        onPointerEnter={(e) => {
          setIntent(true)
          warm.onPointerEnter(e)
          onPointerEnter?.(e)
        }}
        onPointerLeave={(e) => {
          warm.onPointerLeave()
          onPointerLeave?.(e)
        }}
        onFocus={(e) => {
          setIntent(true)
          warm.onFocus()
          onFocus?.(e)
        }}
        onTouchStart={(e) => {
          setIntent(true)
          warm.onTouchStart()
          onTouchStart?.(e)
        }}
        onPointerDown={(e) => {
          warm.onPointerDown()
          onPointerDown?.(e)
        }}
      />
    )
  },
)
