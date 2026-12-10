import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { join } from "node:path"

// Unsaved changes were guarded only against closing the tab. A click on any
// link in the sidebar, or a switch of admin section (which unmounts the card),
// dropped them without a word.

const state = vi.hoisted(() => ({ confirms: [] as { title: string; description: string; onConfirm: () => void }[], pushed: [] as string[] }))
vi.mock("@/hooks/useConfirm", () => ({
  useConfirm: () => (opts: { title: string; description: string; onConfirm: () => void }) => state.confirms.push(opts),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: (href: string) => state.pushed.push(href) }) }))

const { SaveBar } = await import("@/components/ui/settingsSection")
const { AppRouterProvider, leaving } = await import("@/lib/navigation/appRouter")
// The confirm the app's pages hand the guard (app/app/ClientProviders: the store's).
leaving.confirm = (opts) => void state.confirms.push(opts)
const { unsavedWhat } = await import("@/lib/unsavedChanges")

beforeEach(() => {
  state.confirms.length = 0
  state.pushed.length = 0
})
afterEach(cleanup)

/** The guard's chunk, come: the bar's first changes sent for it (lib/unsavedChanges markUnsaved). */
const settle = () =>
  act(async () => {
    await import("@/components/ui/unsavedGuard")
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0))
  })

function Page({ dirty }: { dirty: boolean }) {
  // Under the router's moves, as every page is (components/providers/ClientProviders): the link's
  // move goes through them, and they ask (components/ui/unsavedLeave.test.tsx).
  return (
    <AppRouterProvider>
      <a href="/app/home">Home</a>
      <a href="https://example.com/docs">Elsewhere</a>
      <a href="#section">Section</a>
      <a href="/app/inbox" target="_blank">
        New tab
      </a>
      <SaveBar dirty={dirty} saving={false} onSave={() => {}} onDiscard={() => {}} what="email changes" />
    </AppRouterProvider>
  )
}

const click = (el: Element) => {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })
  el.dispatchEvent(event)
  return event
}
/** A press as a person makes it: the page draws what it does before the next one. */
const press = (el: Element) => {
  let event!: MouseEvent
  act(() => void (event = click(el)))
  return event
}

describe("unsaved changes", () => {
  it("are known while the bar shows, and forgotten when it goes", () => {
    const { rerender, unmount } = render(<Page dirty />)
    expect(unsavedWhat()).toBe("email changes")
    rerender(<Page dirty={false} />)
    expect(unsavedWhat()).toBeNull()
    rerender(<Page dirty />)
    unmount()
    expect(unsavedWhat()).toBeNull()
  })

  it("stop a link to another page, nudge the dock once, then ask, naming what would be lost", async () => {
    const { getByText, getByRole } = render(<Page dirty />)
    await settle()
    const nudged = vi.fn()
    window.addEventListener("onecamp:save-nudge", nudged)
    // Design v3 (admin §1.3): the dock holding the changes nudges first, and says why the press stopped.
    const first = press(getByText("Home"))
    expect(first.defaultPrevented).toBe(true)
    expect(nudged).toHaveBeenCalledTimes(1)
    expect(state.confirms).toHaveLength(0)
    expect(getByRole("region", { name: "Unsaved changes" }).querySelector("[aria-live]")?.textContent).toBe("Save or discard to leave: email changes")
    // A later try asks, however long after (no window of seconds: DESIGN-REVIEWER-9, CR 4997).
    const now = Date.now()
    const later = vi.spyOn(Date, "now").mockReturnValue(now + 60_000)
    const event = press(getByText("Home"))
    later.mockRestore()
    window.removeEventListener("onecamp:save-nudge", nudged)
    expect(event.defaultPrevented).toBe(true)
    expect(nudged).toHaveBeenCalledTimes(1)
    expect(state.confirms).toHaveLength(1)
    // The house's words, as every way out asks them (lib/unsavedChanges discardAsk).
    expect(state.confirms[0]).toMatchObject({ title: "Discard your unsaved email changes?", description: "There's no other copy." })
    state.confirms[0].onConfirm()
    expect(state.pushed).toEqual(["/app/home"])
  })

  it("nudge once for each stretch of unsaved work: saved or discarded, the dock says so no more, and the next work's first press nudges again", async () => {
    const { getByText, getByRole, rerender } = render(<Page dirty />)
    await settle()
    const nudged = vi.fn()
    window.addEventListener("onecamp:save-nudge", nudged)
    press(getByText("Home"))
    rerender(<Page dirty={false} />)
    rerender(<Page dirty />)
    expect(getByRole("region", { name: "Unsaved changes" }).querySelector("[aria-live]")?.textContent).toBe("Unsaved changes: email changes")
    press(getByText("Home"))
    window.removeEventListener("onecamp:save-nudge", nudged)
    expect(nudged).toHaveBeenCalledTimes(2)
    expect(state.confirms).toHaveLength(0)
  })

  it("leave links alone when nothing is unsaved, and never stop a link out of the app or within the page", async () => {
    const { getByText, rerender } = render(<Page dirty={false} />)
    expect(click(getByText("Home")).defaultPrevented).toBe(false)
    rerender(<Page dirty />)
    await settle()
    expect(click(getByText("Elsewhere")).defaultPrevented).toBe(false)
    expect(click(getByText("Section")).defaultPrevented).toBe(false)
    // A link into a new tab opens there: this tab's work stays (CODE-REVIEWER-902).
    expect(click(getByText("New tab")).defaultPrevented).toBe(false)
    expect(state.confirms).toHaveLength(0)
    expect(state.pushed).toEqual([])
  })

  it("are guarded on every page of the app, where the SaveBars and the dialog it asks with are: their first changes send for the guard", () => {
    // Not drawn by the app's layout since CR 4988: the guard is a chunk of its own (components/ui/unsavedGuard),
    // sent for by the first unsaved work, a SaveBar's or a dialog's (components/ui/unsavedHeld.test.tsx).
    const app = readFileSync(join(__dirname, "..", "..", "app", "app", "ClientProviders.tsx"), "utf8")
    expect(app).not.toMatch(/unsavedGuard|UnsavedChangesGuard/)
    const marks = readFileSync(join(__dirname, "..", "..", "lib", "unsavedChanges.ts"), "utf8")
    expect(marks).toMatch(/unsaved\.set\(id, what\)\n  if \(!armed\) arm\(\)/)
    expect(marks).toMatch(/import\("@\/components\/ui\/unsavedGuard"\)/)
  })

  it("are asked about before the settings nav moves to another admin section", () => {
    // The sections are links in the settings nav now (design v3, admin §1.1):
    // the same page with another ?tab=, which the guard treats as leaving.
    const guard = readFileSync(join(__dirname, "unsavedGuard.ts"), "utf8")
    expect(guard).toMatch(/url\.pathname === window\.location\.pathname && url\.search === window\.location\.search/)
    const nav = readFileSync(join(__dirname, "..", "navigationBar", "desktop", "SettingsNav.tsx"), "utf8")
    expect(nav).toMatch(/<IntentLink[\s\S]{0,80}href=\{place\.href\}/)
  })
})
