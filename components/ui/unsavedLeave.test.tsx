import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup } from "@testing-library/react"
import type { ReactNode } from "react"
import { useRouter } from "next/navigation"
import { renderAtAddress } from "@/lib/testing/nextAddress"

// EVERY WAY OUT ASKS FIRST (UX review 7 Dec, CR-893 / DR-4 / BUTTONTYPE-1, 9 Dec 2026).
//
// Unsaved work (a SaveBar's changes, a form's edits, a release's notes, a clip:
// lib/unsavedChanges) was asked about before a link inside the app, a close and
// a reload, and nowhere else: the browser's Back, and a move made in code (a
// menu's, the command palette's, a notification's router.push or replace),
// dropped it without a word. One guard (components/ui/unsavedGuard)
// now asks before every one, in the house's words: a move in code at the
// router's one seam (lib/navigation/appRouter, which also hands its moves to
// every caller of Next's own useRouter), Back and Forward before they happen
// (the Navigation API's navigate event, cancelled), and a link's press as before.
//
// CR 4980 (MAIN, 9 Dec): the ask, and only the ask, is added to a caller of
// Next's own useRouter: its moves are Next's own as before (no address writes
// that wait, no takers in place). A move the page makes to its own query never
// asks; one to the same page from away (a link's press, the command palette)
// asks as a link always did. Without the Navigation API, Back is left to Next
// (components/ui/unsavedHeld.test.tsx).
//
// CR 4988 (MAIN, 9 Dec): the guard is a chunk the first unsaved work sends for
// (lib/unsavedChanges), never in a page's first load; each page here is drawn
// and the chunk let come (draw) before a way out is taken. What is taken
// before it comes waits for it (components/ui/unsavedHeld.test.tsx).

const state = vi.hoisted(() => ({ asked: [] as { title: string; description: string; confirmText?: string; cancelText?: string; onConfirm: () => void }[] }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (opts: (typeof state.asked)[number]) => void state.asked.push(opts) }))

/**
 * The Navigation API as Chrome has it, enough for the guard, there before the guard comes (it listens from then
 * on): a traverse from the current entry (withNavigation's `at`) to `to`, told before it happens, cancellable
 * unless said; true when the guard held it (cancelled it).
 */
const navigation = Object.assign(new EventTarget(), { currentEntry: { index: 3 } })
;(window as { navigation?: unknown }).navigation = navigation

const { AppRouterProvider, useAppRouter, waiting, inPlace, fromAway } = await import("@/lib/navigation/appRouter")
const { useAwayRouter } = await import("@/lib/navigation/awayRouter")
// The confirm the app's pages hand the guard (app/app/ClientProviders: the store's).
;(await import("@/lib/navigation/appRouter")).leaving.confirm = (opts) => void state.asked.push(opts)
const { useUnsavedClose } = await import("@/components/ui/unsavedClose")
const { SaveBar } = await import("@/components/ui/settingsSection")

type Moves = { push: (href: string) => void; replace: (href: string) => void }
let fromNext: ReturnType<typeof useRouter>
let fromApp: Moves
let fromPalette: Moves

function Holds({ what }: { what: string | null }) {
  useUnsavedClose(what)
  return null
}
function Navigates() {
  fromNext = useRouter()
  fromApp = useAppRouter()
  fromPalette = useAwayRouter()
  return null
}

/** The guard's chunk, come: the first unsaved work sent for it (lib/unsavedChanges). */
const settle = () =>
  act(async () => {
    await import("@/components/ui/unsavedGuard")
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
  })

const HERE = "/app/project/p1?tab=releases"
async function draw(what: string | null = "changes to this release") {
  history.replaceState(null, "", HERE)
  const at = renderAtAddress(
    <AppRouterProvider>
      <Holds what={what} />
      <Navigates />
    </AppRouterProvider>,
    HERE,
  )
  await settle()
  return at
}

/** A SaveBar's page (Admin > Email) with its changes unsaved, and what else is drawn on it. */
async function drawDock(also?: ReactNode) {
  history.replaceState(null, "", "/app/admin?tab=email")
  const at = renderAtAddress(
    <AppRouterProvider>
      <SaveBar dirty saving={false} onSave={() => {}} onDiscard={() => {}} what="email changes" />
      {also}
      <Navigates />
    </AppRouterProvider>,
    "/app/admin?tab=email",
  )
  await settle()
  return at
}
const nudged = vi.fn()

/** Next's own listener, as app-router.js adds it: on the window, bubbling. */
const nextHeard = vi.fn()
const go = vi.spyOn(history, "go").mockImplementation(() => {})
const pop = () => window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } }))

function withNavigation(at = 3) {
  navigation.currentEntry.index = at
  return (to: number, url = "/app/home", cancelable = true) => {
    const e = Object.assign(new Event("navigate", { cancelable }), { navigationType: "traverse", destination: { index: to, url: new URL(url, location.href).href } })
    navigation.dispatchEvent(e)
    return e.defaultPrevented
  }
}

beforeEach(() => {
  state.asked.length = 0
  nextHeard.mockClear()
  go.mockClear()
  nudged.mockClear()
  window.addEventListener("popstate", nextHeard)
  window.addEventListener("onecamp:save-nudge", nudged)
})
afterEach(() => {
  cleanup()
  window.removeEventListener("popstate", nextHeard)
  window.removeEventListener("onecamp:save-nudge", nudged)
})

describe("a move in code with work unsaved", () => {
  it("asks first in the house's words, from Next's own useRouter too, and moves once on Discard", async () => {
    const at = await draw()
    act(() => fromNext.push("/app/home"))
    expect(at.router.push).not.toHaveBeenCalled()
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0]).toMatchObject({ title: "Discard your unsaved changes to this release?", description: "There's no other copy.", confirmText: "Discard", cancelText: "Keep editing" })
    act(() => state.asked[0].onConfirm())
    expect(at.router.push).toHaveBeenCalledTimes(1)
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
  })

  it("asks before useAppRouter's push and replace, and Keep editing (no answer) moves nothing", async () => {
    const at = await draw()
    act(() => fromApp.replace("/app/project/p2"))
    act(() => fromApp.push("/app/inbox"))
    expect(state.asked.map((a) => a.title)).toEqual(["Discard your unsaved changes to this release?", "Discard your unsaved changes to this release?"])
    expect(at.router.replace).not.toHaveBeenCalled()
    expect(at.router.push).not.toHaveBeenCalled()
  })

  it("never asks with nothing unsaved, nor for a move that stays at this address", async () => {
    const at = await draw(null)
    act(() => fromNext.push("/app/home"))
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
    cleanup()
    const held = await draw()
    act(() => fromApp.replace(HERE))
    act(() => fromApp.push(`${HERE}#notes`))
    expect(held.router.replace).toHaveBeenCalledWith(HERE)
    expect(held.router.push).toHaveBeenCalledWith(`${HERE}#notes`)
    expect(state.asked).toHaveLength(0)
  })

  it("a move the page makes to its own query never asks, by either router: its work is still on screen", async () => {
    const at = await draw()
    act(() => fromNext.replace("/app/project/p1?tab=list", { scroll: false }))
    act(() => fromApp.push("/app/project/p1?tab=releases&release=r1"))
    act(() => fromNext.push("?tab=kanban"))
    expect(state.asked).toHaveLength(0)
    expect(at.router.replace).toHaveBeenCalledWith("/app/project/p1?tab=list", { scroll: false })
    expect(at.router.push.mock.calls).toEqual([["/app/project/p1?tab=releases&release=r1"], ["?tab=kanban"]])
  })

  it("one to the same page from away asks, as a link's press did: a link, the command palette's router, fromAway", async () => {
    const at = await draw()
    const link = Object.assign(document.createElement("a"), { href: "/app/project/p1?tab=list" })
    document.body.append(link)
    act(() => link.click())
    link.remove()
    act(() => fromPalette.push("/app/project/p1?tab=kanban"))
    act(() => fromAway(() => fromNext.replace("/app/project/p1?tool=time")))
    expect(state.asked.map((a) => a.title)).toEqual(Array(3).fill("Discard your unsaved changes to this release?"))
    expect(at.router.push).not.toHaveBeenCalled()
    expect(at.router.replace).not.toHaveBeenCalled()
    act(() => state.asked[0].onConfirm())
    act(() => state.asked[2].onConfirm())
    expect(at.router.push).toHaveBeenCalledWith("/app/project/p1?tab=list")
    expect(at.router.replace).toHaveBeenCalledWith("/app/project/p1?tool=time")
    // Away is only while its move is made: the page's own next move doesn't ask.
    act(() => fromNext.replace("/app/project/p1?tab=list"))
    expect(state.asked).toHaveLength(3)
  })

  it("on a SaveBar's page asks at once: only a link's press nudges the dock (DESIGN-REVIEWER-9, CR 4997)", async () => {
    const at = await drawDock()
    act(() => fromNext.push("/app/home"))
    expect(nudged).not.toHaveBeenCalled()
    expect(state.asked.map((a) => a.title)).toEqual(["Discard your unsaved email changes?"])
    act(() => state.asked[0].onConfirm())
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
  })

  it("with a sheet's work over a SaveBar's page, a link's press asks at once and names both pieces of work", async () => {
    await drawDock(<Holds what="changes to this form" />)
    const link = Object.assign(document.createElement("a"), { href: "/app/home" })
    document.body.append(link)
    act(() => link.click())
    link.remove()
    expect(nudged).not.toHaveBeenCalled()
    expect(state.asked.map((a) => a.title)).toEqual(["Discard your unsaved email changes and changes to this form?"])
  })
})

describe("Back or Forward with work unsaved", () => {
  it("Back is held before it happens and asks: Keep editing leaves everything as it was; Discard takes the step, once", async () => {
    const traverse = withNavigation()
    await draw()
    expect(traverse(2)).toBe(true)
    expect(state.asked).toHaveLength(1)
    expect(state.asked[0].title).toBe("Discard your unsaved changes to this release?")
    // Keep editing is no answer: nothing moved, nothing to put back.
    expect(go).not.toHaveBeenCalled()
    act(() => state.asked[0].onConfirm())
    expect(go).toHaveBeenCalledWith(-1)
    // The step Discard takes goes through; the next one is held again.
    expect(traverse(2)).toBe(false)
    expect(traverse(2)).toBe(true)
    expect(state.asked).toHaveLength(2)
  })

  it("on a SaveBar's page Back asks at once, with no nudge: a cancelled Back spends the hold the next Back needs", async () => {
    // HTML spec (nav-history-apis, the inner navigate event firing algorithm): a Back from the browser's own UI may be
    // cancelled only while the page has history-action activation, and cancelling it spends that. A nudge here
    // would leave a second Back, with no press between, that can't be held (CODE-REVIEWER-902).
    const traverse = withNavigation()
    await drawDock()
    // A minute after any nudge before it: no window of seconds lets a Back ask (CR 4997).
    const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000)
    expect(traverse(2)).toBe(true)
    later.mockRestore()
    expect(nudged).not.toHaveBeenCalled()
    expect(state.asked.map((a) => a.title)).toEqual(["Discard your unsaved email changes?"])
  })

  it("a Back let through while the ask is open (the browser wouldn't hold it) moves the page: Discard takes no second step, and the next Back is held", async () => {
    const traverse = withNavigation()
    await draw()
    expect(traverse(2)).toBe(true)
    expect(state.asked).toHaveLength(1)
    // A second Back with no press between can't be cancelled (the first cancel spent the activation): Next moves the page to entry 2.
    expect(traverse(2, "/app/home", false)).toBe(false)
    navigation.currentEntry.index = 2
    act(() => state.asked[0].onConfirm())
    expect(go).not.toHaveBeenCalled()
    // Nothing is left let through: the next Back is held, and asked about.
    expect(traverse(1)).toBe(true)
    expect(state.asked).toHaveLength(2)
  })

  it("Forward, and a Back of several entries, are held too, and Discard takes the same step", async () => {
    const traverse = withNavigation()
    await draw()
    expect(traverse(4)).toBe(true)
    act(() => state.asked[0].onConfirm())
    expect(go).toHaveBeenLastCalledWith(1)
    expect(traverse(4)).toBe(false)
    expect(traverse(1)).toBe(true)
    act(() => state.asked[1].onConfirm())
    expect(go).toHaveBeenLastCalledWith(-2)
    // The step Discard takes goes through (history.go is held here, so it is told by hand): nothing is left let through.
    expect(traverse(1)).toBe(false)
  })

  it("lets a step within the page through (only its #part moves), as it does a link within the page", async () => {
    const traverse = withNavigation()
    await draw()
    expect(traverse(2, `${HERE}#notes`)).toBe(false)
    expect(state.asked).toHaveLength(0)
    expect(traverse(1, "/app/home")).toBe(true)
    expect(state.asked).toHaveLength(1)
  })

  it("Next's own popstate listener hears a step the guard let through, as before", async () => {
    // Without the Navigation API nothing is held: components/ui/unsavedHeld.test.tsx, on a page drawn without it.
    await draw()
    act(() => void pop())
    expect(nextHeard).toHaveBeenCalledTimes(1)
    expect(go).not.toHaveBeenCalled()
    expect(state.asked).toHaveLength(0)
  })

  it("a step the browser won't let be cancelled goes as before, and so does one with nothing unsaved", async () => {
    const traverse = withNavigation()
    await draw()
    expect(traverse(2, "/app/home", false)).toBe(false)
    expect(state.asked).toHaveLength(0)
    cleanup()
    await draw(null)
    expect(traverse(2)).toBe(false)
    expect(state.asked).toHaveLength(0)
  })
})

describe("Next's own useRouter's callers get the ask alone (CR 4980)", () => {
  const takes = vi.fn((href: string) => href.startsWith("/app/task/"))
  const writes = vi.fn()

  /** Every move a plain useRouter() caller makes, as Next is asked for them, in order, with nothing unsaved. */
  function plainMoves(inProvider: boolean) {
    const log: unknown[][] = []
    history.replaceState(null, "", HERE)
    const at = renderAtAddress(
      inProvider ? (
        <AppRouterProvider>
          <Navigates />
        </AppRouterProvider>
      ) : (
        <Navigates />
      ),
      HERE,
    )
    for (const [name, move] of Object.entries(at.router)) if (typeof move === "function") vi.mocked(move).mockImplementation((...a: unknown[]) => void log.push([name, ...a]))
    const scroll = { scroll: false }
    act(() => {
      fromNext.push("/app/home", scroll)
      fromNext.replace("/app/project/p1?tab=list", scroll)
      fromNext.push("/app/task/t1")
      fromNext.prefetch("/app/inbox")
      fromNext.back()
      fromNext.forward()
      fromNext.refresh()
    })
    const own = { prefetch: fromNext.prefetch === at.router.prefetch, back: fromNext.back === at.router.back, options: log[0][2] === scroll }
    cleanup()
    return { log, own }
  }

  beforeEach(() => {
    takes.mockClear()
    writes.mockClear()
    inPlace.add(takes)
    waiting.add(writes)
  })
  afterEach(() => {
    inPlace.delete(takes)
    waiting.delete(writes)
  })

  it("a plain useRouter() caller's moves reach Next byte for byte as before: no address writes that wait, no takers in place", async () => {
    // With the guard come (a page's unsaved work sent for it, then went), as on any page after one: it lets each go.
    await draw()
    cleanup()
    const before = plainMoves(false)
    const now = plainMoves(true)
    expect(now.log).toEqual(before.log)
    expect(now.log.map((m) => m[0])).toEqual(["push", "replace", "push", "prefetch", "back", "forward", "refresh"])
    expect(now.own).toEqual({ prefetch: true, back: true, options: true })
    expect(takes).not.toHaveBeenCalled()
    expect(writes).not.toHaveBeenCalled()
  })

  it("useAppRouter's moves still write what waits first and let a taker take a move, as before", async () => {
    const at = await draw(null)
    act(() => fromApp.push("/app/task/t1"))
    expect(takes).toHaveBeenCalledWith("/app/task/t1")
    expect(at.router.push).not.toHaveBeenCalled()
    act(() => fromApp.push("/app/home"))
    expect(writes).toHaveBeenCalledTimes(1)
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
  })
})
