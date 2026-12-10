/**
 * What is unsaved on screen right now, so a way off the screen can ask first.
 *
 * SaveBar records its changes here while it shows them ("email changes") and
 * forgets them when they are saved, put back or the bar goes, as
 * useUnsavedClose does a dialog's work. The guard on every way off the page
 * (components/ui/unsavedGuard: a link, a move in code, Back) reads it, and comes with the first of them (markUnsaved). Module state, not React state: nothing renders from
 * it, it is only asked at the moment someone tries to leave. A reload the
 * page makes by itself for a new build waits while any are here
 * (lib/chunkRecovery holdReload).
 */

import { holdReload } from "@/lib/newBuild"
import { leaving } from "@/lib/navigation/appRouter"
import { isPlainLeftClick } from "@/lib/ui/linkClick"
import type { Navigation, Traverse } from "@/components/ui/unsavedGuard"

const unsaved = new Map<string, string>()
holdReload(() => unsaved.size > 0)
let armed = false

/** A bar with changes waiting, by the bar's id and what it calls them. */
export function markUnsaved(id: string, what: string): void {
  unsaved.set(id, what)
  if (!armed) arm()
}

/**
 * The guard on every way off the page (components/ui/unsavedGuard: a link's press, a move in code, Back) is a
 * chunk of its own, sent for by the first unsaved work, never in a page's first load (CR 4988). A way out taken
 * before it comes is held, and given to it once it does, which asks or lets it go: a move in code at the router's
 * seam (leaving.ask), a link's press and a Back or Forward the Navigation API lets be held (handed over whole:
 * the guard's again). Only this hold is in every /app page's shell: what to do with what it holds is the guard's.
 *
 * A chunk that fails, or hasn't come in 3 s, leaves nothing held for ever and nothing unasked (CR 4997, CR 4998):
 * the shell asks for each held way out itself, in the house's words (discardAsk, through the confirm the app's pages
 * hand it), and on Discard takes it: the move made, the link pressed again, the step taken to the entry it was
 * for. Keep editing drops it. It has none of the guard's rules, so a move the page
 * made to its own query, held then, asks once too. Then it lets go, and the next unsaved work sends again; a guard
 * that comes late takes over from then on.
 */
function arm() {
  armed = true
  const none = leaving.ask
  const nav = (window as { navigation?: Navigation }).navigation
  const guard = () => import("@/components/ui/unsavedGuard")
  const loading = guard()
  // What is held waits on `come`, in the order it came: the guard (which hears first, taking over from the holds
  // below), or nothing once it fails or is 3 s late.
  const come = Promise.race([loading, new Promise<void>((r) => setTimeout(r, 3000))]).catch(() => {})
  const off = () => {
    document.removeEventListener("click", hold, true)
    nav?.removeEventListener("navigate", hold)
  }
  loading.then((m) => (off(), m.guard(), (armed = true)), () => {})
  come.then((m) => m || (off(), (leaving.ask = none), (armed = false)))
  const ask = (go: () => void) => {
    const what = unsavedWhat()
    if (what && leaving.confirm) leaving.confirm(discardAsk(what, go))
    else go()
  }
  // A plain press on a link, or a Back or Forward that may be held (cancelable).
  const hold = (e: Event) => {
    if (e.type === "click" ? !(e.target as Element | null)?.closest?.("a[href]") || e.defaultPrevented || !isPlainLeftClick(e as MouseEvent) : (e as Traverse).navigationType !== "traverse" || !e.cancelable) return
    e.preventDefault()
    e.stopPropagation()
    // Pressed again, or to the very entry the step was for (none if the page is there already).
    const again = () => (e.type === "click" ? (e.target as Element).closest<HTMLElement>("a[href]")?.click() : nav?.traverseTo((e as Traverse).destination!.key!))
    come.then((m) => (m ? m.again(e) : ask(again)))
  }
  leaving.ask = (href, go) => {
    const away = leaving.away
    come.then((m) => (m ? m.leave(href, go, away) : ask(go)))
  }
  document.addEventListener("click", hold, true)
  nav?.addEventListener("navigate", hold)
}

export function clearUnsaved(id: string): void {
  unsaved.delete(id)
}

/**
 * How the guard asks (components/ui/unsavedGuard): through the house's confirm, which the app's pages hand it from
 * the store (app/app/ClientProviders), so neither this nor the guard's chunk takes the store (a SaveBar is on pages
 * whose chunks keep it off: app/firstLoad.test, the task templates' manager).
 */
export function askThrough(confirm: NonNullable<typeof leaving.confirm>): void {
  leaving.confirm = confirm
}

/** What would be lost by leaving now ("email changes"), or null. */
export function unsavedWhat(): string | null {
  const first = unsaved.values().next()
  return first.done ? null : first.value
}

/** Every piece of work unsaved, each SaveBar's and each dialog's: the guard names them all, and nudges a dock only when docks hold them all. */
export const unsavedAll = () => [...unsaved.values()]

/**
 * The house's ask before unsaved work goes, in the same words for every way
 * out: a close, Back, a link or a move in code (components/ui/unsavedClose,
 * components/ui/unsavedGuard; DESIGN-REVIEWER-4, 9 Dec 2026).
 */
export function discardAsk(what: string, onConfirm: () => void) {
  return { title: `Discard your unsaved ${what}?`, description: "There's no other copy.", confirmText: "Discard", cancelText: "Keep editing", destructive: true, onConfirm }
}

/**
 * The event a way off the page sends first, so a SaveBar's dock nudges before
 * the confirm (components/ui/settingsSection). Here rather than beside the dock
 * so the guard on every page (components/ui/unsavedGuard) needn't bring the settings UI.
 */
export const SAVE_NUDGE_EVENT = "onecamp:save-nudge"
