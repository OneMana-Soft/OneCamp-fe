import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { useRouter } from "next/navigation"

// THE GUARD COMES WITH THE FIRST UNSAVED WORK, AND WHAT IS TAKEN BEFORE IT WAITS (CR 4988, MAIN, 9 Dec 2026).
//
// The ask before a way off the page (components/ui/unsavedGuard: a link's press, a move in code, Back) cost every
// /app page's first load +664 gzip bytes, for what only a page with unsaved work needs. The first load now carries
// only the router seam's call to leaving.ask (lib/navigation/appRouter); the guard is one chunk, sent for by the
// first unsaved work (lib/unsavedChanges markUnsaved). A way out taken before the chunk comes is held, and given
// to it once it does: it asks, or lets it go. Each case here comes before the chunk (its arrival is the test's to
// say, through a mock that waits), then after it.

const state = vi.hoisted(() => ({ asked: [] as { title: string; onConfirm: () => void }[] }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (opts: (typeof state.asked)[number]) => void state.asked.push(opts) }))

const ASK = "Discard your unsaved changes to this release?"
const HERE = "/app/project/p1?tab=releases"

type Moves = { push: (href: string) => void; replace: (href: string) => void }
let fromNext: Moves
let fromApp: Moves

/** The Navigation API as Chrome has it, enough for a traverse from entry 3 to `to`; true when it was held. Its `navigation` is Chrome's. */
function withNavigation() {
  const navigation = Object.assign(new EventTarget(), { currentEntry: { index: 3 }, traverseTo: vi.fn() })
  ;(window as { navigation?: unknown }).navigation = navigation
  return Object.assign(
    (to: number, url = "/app/home", cancelable = true) => {
      const e = Object.assign(new Event("navigate", { cancelable }), { navigationType: "traverse", destination: { index: to, key: `k${to}`, url: new URL(url, location.href).href } })
      navigation.dispatchEvent(e)
      return e.defaultPrevented
    },
    { navigation },
  )
}

/**
 * A page drawn on modules of its own, its guard's chunk held back until come() (or, come(false), never), with a
 * form's edits unsaved (`what`) when they are drawn.
 */
async function fresh(what: string | null = "changes to this release", confirm = true) {
  vi.resetModules()
  let open!: (ok: boolean) => void
  const comes = new Promise<boolean>((r) => (open = r))
  vi.doMock("@/components/ui/unsavedGuard", async (actual) => ((await comes) ? actual() : Promise.reject(new Error("the chunk didn't come"))))
  const [{ AppRouterProvider, useAppRouter, leaving, fromAway }, { useUnsavedClose }, { markUnsaved }, { renderAtAddress }] = await Promise.all([
    import("@/lib/navigation/appRouter"),
    import("@/components/ui/unsavedClose"),
    import("@/lib/unsavedChanges"),
    import("@/lib/testing/nextAddress"),
  ])
  // The confirm the app's pages hand the guard (app/app/ClientProviders: the store's).
  if (confirm) leaving.confirm = (opts) => void state.asked.push(opts)
  function Page() {
    useUnsavedClose(what)
    fromNext = useRouter()
    fromApp = useAppRouter()
    return null
  }
  history.replaceState(null, "", HERE)
  const at = renderAtAddress(
    <AppRouterProvider>
      <Page />
    </AppRouterProvider>,
    HERE,
  )
  const come = async (ok = true) => {
    open(ok)
    await act(async () => {
      await import("@/components/ui/unsavedGuard").catch(() => {})
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    })
  }
  return { at, come, leaving, fromAway, markUnsaved }
}

/** `ms` of the shell's clock passed, and what they set off settled. */
const wait = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms)
    for (let i = 0; i < 5; i++) await Promise.resolve()
  })

const go = vi.spyOn(history, "go").mockImplementation(() => {})
beforeEach(() => {
  state.asked.length = 0
  go.mockClear()
})
afterEach(() => {
  vi.useRealTimers()
  cleanup()
  delete (window as { navigation?: unknown }).navigation
})

describe("a way out taken before the guard comes", () => {
  it("a move in code waits for it, by either router, then asks; Discard moves once", async () => {
    const { at, come } = await fresh()
    act(() => fromNext.push("/app/home"))
    act(() => fromApp.replace("/app/inbox"))
    expect(at.router.push).not.toHaveBeenCalled()
    expect(at.router.replace).not.toHaveBeenCalled()
    expect(state.asked).toHaveLength(0)
    await come()
    expect(state.asked.map((a) => a.title)).toEqual([ASK, ASK])
    expect(at.router.push).not.toHaveBeenCalled()
    act(() => state.asked[0].onConfirm())
    expect(at.router.push).toHaveBeenCalledTimes(1)
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
    expect(at.router.replace).not.toHaveBeenCalled()
  })

  it("a move the page makes to its own query waits, then goes with no ask; one from away asks, as away as it was made", async () => {
    const { at, come, leaving, fromAway } = await fresh()
    act(() => fromNext.replace("/app/project/p1?tab=list"))
    act(() => fromAway(() => fromNext.replace("/app/project/p1?tab=kanban")))
    expect(leaving.away).toBe(false)
    await come()
    expect(at.router.replace.mock.calls).toEqual([["/app/project/p1?tab=list"]])
    expect(state.asked.map((a) => a.title)).toEqual([ASK])
  })

  it("a link's press is held, and pressed again once the guard comes, which asks; Discard moves once", async () => {
    const { at, come } = await fresh()
    const link = Object.assign(document.createElement("a"), { href: "/app/home" })
    const reached = vi.fn((e: MouseEvent) => e.preventDefault())
    link.addEventListener("click", reached)
    document.body.append(link)
    const press = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
    act(() => void link.dispatchEvent(press))
    expect(press.defaultPrevented).toBe(true)
    expect(reached).not.toHaveBeenCalled()
    await come()
    link.remove()
    expect(reached).not.toHaveBeenCalled()
    expect(state.asked.map((a) => a.title)).toEqual([ASK])
    act(() => state.asked[0].onConfirm())
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
  })

  it("Back is held, then asked about; Discard takes the same step, let through once", async () => {
    const traverse = withNavigation()
    const { come } = await fresh()
    expect(traverse(2)).toBe(true)
    expect(go).not.toHaveBeenCalled()
    await come()
    expect(state.asked.map((a) => a.title)).toEqual([ASK])
    act(() => state.asked[0].onConfirm())
    expect(go).toHaveBeenCalledWith(-1)
    expect(traverse(2)).toBe(false)
    expect(traverse(2)).toBe(true)
  })

  it("a held Back whose page got there meanwhile (a second Back the browser wouldn't hold) is no step: nothing asks, nothing reloads", async () => {
    const traverse = withNavigation()
    const { come } = await fresh()
    expect(traverse(2)).toBe(true)
    expect(traverse(2, "/app/home", false)).toBe(false)
    traverse.navigation.currentEntry.index = 2
    await come()
    expect(state.asked).toHaveLength(0)
    expect(go).not.toHaveBeenCalled()
  })

  it("a step within the page (only its #part moves), held, goes once the guard comes, with no ask", async () => {
    const traverse = withNavigation()
    const { come } = await fresh()
    expect(traverse(2, `${HERE}#notes`)).toBe(true)
    await come()
    expect(go).toHaveBeenCalledWith(-1)
    expect(state.asked).toHaveLength(0)
  })

  it("with the work gone by the time it comes (saved, or its dialog closed), each held way goes and nothing asks", async () => {
    const traverse = withNavigation()
    const { at, come } = await fresh()
    act(() => fromNext.push("/app/home"))
    expect(traverse(1)).toBe(true)
    cleanup()
    await come()
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
    expect(go).toHaveBeenCalledWith(-2)
    expect(state.asked).toHaveLength(0)
  })

  it("Backs the browser won't let be cancelled, made before it comes, are not held: they went, so nothing steps or asks after", async () => {
    const traverse = withNavigation()
    const { come } = await fresh()
    // Two Backs with no press between (the browser holds neither): Next moved the page to entry 2, then 1.
    expect(traverse(2, "/app/home", false)).toBe(false)
    traverse.navigation.currentEntry.index = 2
    expect(traverse(1, "/app/home", false)).toBe(false)
    traverse.navigation.currentEntry.index = 1
    await come()
    expect(go).not.toHaveBeenCalled()
    expect(state.asked).toHaveLength(0)
  })

  it("a Ctrl/Cmd/Shift press on a link before it comes is the browser's (a new tab or window): not held", async () => {
    const { at, come } = await fresh()
    const link = Object.assign(document.createElement("a"), { href: "/app/home" })
    const reached = vi.fn((e: MouseEvent) => e.preventDefault())
    link.addEventListener("click", reached)
    document.body.append(link)
    for (const key of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) act(() => void link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...key })))
    expect(reached).toHaveBeenCalledTimes(3)
    await come()
    link.remove()
    expect(reached).toHaveBeenCalledTimes(3)
    expect(state.asked).toHaveLength(0)
    expect(at.router.push).not.toHaveBeenCalled()
  })
})

// THE CHUNK FAILS OR STALLS (CR 4997, CR 4998): the shell asks for what it holds itself, in the house's words, and
// goes on Discard; Keep editing drops it. It has no rule for a move the page makes to its own query, so one held
// then asks once (over-asking beats losing work). Nothing waits more than 3 s.
describe("a guard that fails, or hasn't come in 3 s", () => {
  it("fails: the shell asks for each way out it holds; Discard goes, once, and Keep editing drops it; the next unsaved work sends again", async () => {
    const traverse = withNavigation()
    const { at, come, markUnsaved } = await fresh()
    act(() => fromNext.push("/app/home"))
    act(() => fromNext.replace("/app/project/p1?tab=list"))
    expect(traverse(1)).toBe(true)
    const link = Object.assign(document.createElement("a"), { href: "/app/inbox" })
    const reached = vi.fn((e: MouseEvent) => e.preventDefault())
    link.addEventListener("click", reached)
    document.body.append(link)
    act(() => link.click())
    await come(false)
    expect(state.asked.map((a) => a.title)).toEqual([ASK, ASK, ASK, ASK])
    expect(at.router.push).not.toHaveBeenCalled()
    expect(at.router.replace).not.toHaveBeenCalled()
    expect(traverse.navigation.traverseTo).not.toHaveBeenCalled()
    expect(reached).not.toHaveBeenCalled()
    act(() => state.asked[0].onConfirm())
    act(() => state.asked[2].onConfirm())
    act(() => state.asked[3].onConfirm())
    expect(at.router.push.mock.calls).toEqual([["/app/home"]])
    expect(traverse.navigation.traverseTo.mock.calls).toEqual([["k1"]])
    expect(reached).toHaveBeenCalledTimes(1)
    // Kept editing: the own move held asks once and is dropped.
    expect(at.router.replace).not.toHaveBeenCalled()
    // Nothing holds now: a press and a Back, made again, go.
    expect(traverse(1)).toBe(false)
    act(() => link.click())
    link.remove()
    expect(reached).toHaveBeenCalledTimes(2)
    expect(state.asked).toHaveLength(4)
    // Unarmed again: a move goes at once, until the next unsaved work holds it while it sends for the chunk.
    act(() => fromNext.push("/app/inbox"))
    expect(at.router.push).toHaveBeenLastCalledWith("/app/inbox")
    markUnsaved("again", "changes to this release")
    act(() => fromNext.push("/app/later"))
    expect(at.router.push).not.toHaveBeenCalledWith("/app/later")
    await come(false)
    expect(state.asked).toHaveLength(5)
    act(() => state.asked[4].onConfirm())
    expect(at.router.push).toHaveBeenLastCalledWith("/app/later")
  })

  it("a Back the shell asks about goes, on Discard, to the very entry it was for, wherever the page is by then", async () => {
    const traverse = withNavigation()
    const { come } = await fresh()
    expect(traverse(2)).toBe(true)
    await come(false)
    expect(state.asked).toHaveLength(1)
    // A second Back the browser wouldn't hold moved the page meanwhile: Discard takes no step of its own count.
    traverse.navigation.currentEntry.index = 2
    act(() => state.asked[0].onConfirm())
    expect(traverse.navigation.traverseTo.mock.calls).toEqual([["k2"]])
    expect(go).not.toHaveBeenCalled()
  })

  it("not come in 3 s: the shell asks for what it holds, and nothing is held after; a guard that comes later takes over", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    const traverse = withNavigation()
    const { at, come } = await fresh()
    act(() => fromNext.push("/app/home"))
    expect(traverse(2)).toBe(true)
    await wait(2999)
    expect(state.asked).toHaveLength(0)
    await wait(1)
    vi.useRealTimers()
    expect(state.asked.map((a) => a.title)).toEqual([ASK, ASK])
    act(() => state.asked[1].onConfirm())
    expect(traverse.navigation.traverseTo.mock.calls).toEqual([["k2"]])
    // Nothing held: Back goes, as before any guard, until the guard comes.
    expect(traverse(2)).toBe(false)
    await come()
    expect(at.router.push).not.toHaveBeenCalled()
    expect(traverse(2)).toBe(true)
    expect(state.asked).toHaveLength(3)
  })
})

describe("with nothing unsaved, or without the Navigation API", () => {
  it("where no confirm is handed (no page outside the app has unsaved work), the guard lets a move go, as no guard did there", async () => {
    const { at, come } = await fresh("changes to this release", false)
    act(() => fromNext.push("/app/home"))
    await come()
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
    expect(state.asked).toHaveLength(0)
  })

  it("with nothing unsaved, nothing is sent for and every move goes at once", async () => {
    const { at } = await fresh(null)
    act(() => fromNext.push("/app/home"))
    expect(at.router.push).toHaveBeenCalledWith("/app/home")
  })

  it("without the Navigation API, Back is left to Next as before: nothing held, nothing asked", async () => {
    const nextHeard = vi.fn()
    window.addEventListener("popstate", nextHeard)
    const { come } = await fresh()
    await come()
    act(() => void window.dispatchEvent(new PopStateEvent("popstate", { state: { __NA: true } })))
    window.removeEventListener("popstate", nextHeard)
    expect(nextHeard).toHaveBeenCalledTimes(1)
    expect(go).not.toHaveBeenCalled()
    expect(state.asked).toHaveLength(0)
  })
})

describe("the first load carries the seam alone (CR 4988)", () => {
  const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8")
  it("no layout's providers draw a guard, and the router's seam imports none of it", () => {
    for (const f of ["app/app/ClientProviders.tsx", "components/providers/ClientProviders.tsx"]) expect(read(f)).not.toMatch(/UnsavedChangesGuard|unsavedGuard"/)
    // A type alone (the ask's words' shape), which carries no code.
    expect(read("lib/navigation/appRouter.tsx").match(/^import .*"@\/(lib\/unsavedChanges|components\/ui\/unsavedGuard)"/gm)).toEqual(['import type { discardAsk } from "@/lib/unsavedChanges"'])
  })
  it("the app's pages hand the guard the store's confirm, so the guard's chunk never takes the store", () => {
    expect(read("app/app/ClientProviders.tsx")).toContain("askThrough((ask) => store.dispatch(confirmAction(ask)))")
    expect(read("components/ui/unsavedGuard.ts")).not.toMatch(/@\/store\/|@\/hooks\/useConfirm|react-redux/)
  })
  it("the guard is sent for by the first unsaved work, by a plain import()", () => {
    expect(read("lib/unsavedChanges.ts")).toMatch(/const guard = \(\) => import\("@\/components\/ui\/unsavedGuard"\)/)
  })
})
