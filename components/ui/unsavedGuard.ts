"use client"

import { fromAway, leaving } from "@/lib/navigation/appRouter"
import { SAVE_NUDGE_EVENT, discardAsk, unsavedAll, unsavedWhat } from "@/lib/unsavedChanges"
import { isPlainLeftClick } from "@/lib/ui/linkClick"

let on = false
let nav: Navigation | undefined

/** A move to url that stays on this page: out of the app (the browser asks), or the same path and query. */
const stays = (url: URL) => url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)

export type Navigation = EventTarget & { currentEntry?: { index: number } | null; traverseTo: (key: string) => unknown }
export type Traverse = Event & { navigationType?: string; destination?: { index: number; key?: string; url?: string } }

/**
 * Asks before a way off the page leaves changes unsaved (lib/unsavedChanges), in the house's words (discardAsk).
 *
 * SaveBar asked only before the tab closed (beforeunload), so a click on any
 * link in the sidebar dropped a half-edited allow-list or email template
 * without a word. This listens for clicks on in-app links, once, at the root,
 * in the capture phase so it is ahead of the link's own handler, and while
 * something is unsaved it stops the link and makes it a move in code, which
 * asks. Links out of the app, into a new tab or within the page are left alone.
 *
 * Back and moves in code went without a word too (CR-893): every push and replace asks at the router's one seam
 * (lib/navigation/appRouter, Next's own useRouter's too), and Back or Forward is held before it happens, where the
 * Navigation API lets it be: Next never hears it, and Discard takes the step again (unsavedLeave.test).
 * A move the page makes within itself, to its own query (a tab, ?task=, ?section=, a sheet), never asks: its work is
 * still on screen. One to the same page from away (a link's press, the command palette) asks, as a link always did.
 * Without the API, or for a step it won't let be cancelled, Back is left to Next as before, since an entry put
 * back the wrong way is worse than no ask (CR 4980).
 *
 * None of it is in a page's first load (CR 4988): it is a chunk of its own, sent for by the first unsaved work
 * (lib/unsavedChanges markUnsaved), which holds a way out taken before it comes and gives it here (leave, again)
 * once it does. The router's seam carries only the call to leaving.ask. It stays once it
 * has come: with nothing unsaved, every way out goes at once.
 */
export function guard(): void {
  if (on) return
  on = true
  leaving.ask = (href, go) => leave(href, go)
  document.addEventListener("click", onClick, true)
  nav = (window as { navigation?: Navigation }).navigation
  nav?.addEventListener("navigate", onNavigate)
}

/**
 * Asks, with the confirm the app's pages hand the seam (leaving.confirm: the store's, which this chunk never takes,
 * so no page that keeps the store off its chunks gets it from here; app/firstLoad.test, the task templates'
 * manager). A page with no confirm (none outside the app has unsaved work) goes, as it went with no guard.
 *
 * ONE NUDGE (DESIGN-REVIEWER-9, CODE-REVIEWER-902, CR 4997): only a plain press on a link nudges a SaveBar's dock
 * first (design v3, admin §1.3), once for each stretch of the dock's work (it says "Save or discard to leave" until
 * that is saved or discarded: data-told), and only when docks hold all that is unsaved (a sheet's work over the
 * page asks, naming both: every piece is named). A press can be made again. Back can't be counted on: the browser holds a Back from its
 * own UI only while the page has history-action activation, and holding it spends that (HTML spec, the inner
 * navigate event firing algorithm), so a nudged Back would leave the next one going unasked. Back, and every
 * other way out (the palette, a notification, a menu, a move in code), asks at once.
 */
function ask(go: () => void) {
  const all = unsavedAll()
  if (pressing && document.querySelectorAll("[data-save-dock]").length === all.length && document.querySelector("[data-save-dock]:not([data-told])"))
    window.dispatchEvent(new Event(SAVE_NUDGE_EVENT))
  else if (leaving.confirm) leaving.confirm(discardAsk(new Intl.ListFormat("en").format(new Set(all)), go))
  else go()
}

/**
 * Before a move to href (leaving.ask): go() now, or once the person says so. `away` (leaving.away, or what it was
 * when a move held before this came was made) asks even when only the query changes; a move the page makes to its
 * own query never asks.
 */
export function leave(href: string, go: () => void, away = leaving.away): void {
  const what = unsavedWhat()
  const url = new URL(href, window.location.href)
  if (!what || stays(url) || (!away && url.pathname === window.location.pathname)) go()
  else ask(go)
}

/** While a plain press on a link is made a move (onClick): the one way out that nudges a dock first (ask). */
let pressing = false
function onClick(e: MouseEvent) {
  if (!unsavedWhat() || e.defaultPrevented || !isPlainLeftClick(e)) return
  const link = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
  if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return
  const url = new URL(link.href, window.location.href)
  if (stays(url)) return
  e.preventDefault()
  e.stopPropagation()
  pressing = true
  try {
    fromAway(() => leaving.moves?.push(url.pathname + url.search + url.hash))
  } finally {
    pressing = false
  }
}

// Back and Forward: the Navigation API tells of a traverse before it happens, and one it may cancel (a step
// within this document, after the person has used the page) is held while they answer: the page, its address
// and Next are untouched; Discard takes the same step again, let through once. Next's own popstate listener
// can't be got ahead of (Chrome calls a window's listeners in the order they were added, and Next's comes
// first), so the step is never let happen and then put back.
let pass = false
function onNavigate(e: Event) {
  const { navigationType, destination, cancelable } = e as Traverse
  if (navigationType !== "traverse") return
  if (pass) return void (pass = false)
  const from = nav?.currentEntry?.index
  if (!cancelable || from === undefined || !destination || destination.index < 0) return
  // A step within the page (only its #part moves) goes, as a link within the page does.
  if (destination.url && stays(new URL(destination.url))) return
  if (!unsavedWhat()) return
  e.preventDefault()
  step(destination.index - from)
}

/**
 * A link's press or a Back held before this came (lib/unsavedChanges): the press made again, heard here now (a
 * link gone meanwhile is pressed no more); the step asked about, or taken.
 */
export function again(e: Event): void {
  if (e.type === "click") return void ((e.target as Element).closest("a[href]") as HTMLElement | null)?.click()
  const { destination } = e as Traverse
  const from = nav?.currentEntry?.index
  if (from !== undefined && destination && destination.index >= 0) step(destination.index - from, destination.url)
}

/**
 * A step of `by` entries (Back or Forward) to url, held: asks, and Discard takes it, let through once; with nothing
 * unsaved, or one within the page, it is taken at once. Taken only from where it was asked (CODE-REVIEWER-902): a
 * Back the browser wouldn't hold, or a push, that moved the page while the ask was open leaves it as it is, with
 * nothing let through for a later step. A held step whose page is there already is none (history.go(0) reloads).
 */
function step(by: number, url?: string): void {
  if (!by) return
  const what = unsavedWhat()
  const at = nav?.currentEntry?.index
  const go = () => {
    if (nav?.currentEntry?.index !== at) return
    pass = true
    history.go(by)
  }
  if (!what || (url && stays(new URL(url)))) go()
  else ask(go)
}
