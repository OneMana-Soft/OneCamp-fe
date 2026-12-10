import { useEffect } from "react"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"

// UX review 7 Dec, A33: the shell drew each overlay as `{ui.X.isOpen && <X />}`, so a close took it out at once:
// no fade, and a sheet swiped half down snapped away. Kept draws it closed, with what it opened with (closeUI has
// reset the slot's data by then), through its exit, then takes it away; a reopen is a fresh overlay.

const mounts = vi.fn()

/** An overlay as the shell's are: told it's open, Radix's data-state on its content. */
function Overlay({ open, who }: { open: boolean; who?: string }) {
  useEffect(() => void mounts(), [])
  return (
    <div role="dialog" aria-label="The overlay" data-state={open ? "open" : "closed"}>
      {who}
    </div>
  )
}

type Slot = { isOpen: boolean; data: { who?: string } }
const closed: Slot = { isOpen: false, data: {} }

import { EXIT_MS, Kept } from "./keptOverlay"
import { UnifiedUIManager } from "./UnifiedUIManager"

const draw = (slot: Slot) => (
  <Kept slot={slot}>{(s) => <Overlay open={s.isOpen} who={s.data.who} />}</Kept>
)

afterEach(() => {
  cleanup()
  mounts.mockClear()
  vi.useRealTimers()
})

describe("an overlay kept through its exit", () => {
  it("is drawn closed, with what it opened with, until its exit is over, then goes", () => {
    vi.useFakeTimers()
    const { rerender } = render(draw(closed))
    expect(screen.queryByRole("dialog")).toBeNull()
    rerender(draw({ isOpen: true, data: { who: "Ada" } }))
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("open")
    rerender(draw(closed))
    const overlay = screen.getByRole("dialog")
    expect(overlay.getAttribute("data-state")).toBe("closed")
    expect(overlay.textContent).toBe("Ada")
    act(() => void vi.advanceTimersByTime(EXIT_MS - 1))
    expect(screen.queryByRole("dialog")).not.toBeNull()
    act(() => void vi.advanceTimersByTime(1))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(mounts).toHaveBeenCalledTimes(1)
  })

  it("draws a fresh overlay when it's opened again, even mid-exit", () => {
    vi.useFakeTimers()
    const { rerender } = render(draw({ isOpen: true, data: { who: "Ada" } }))
    rerender(draw(closed))
    act(() => void vi.advanceTimersByTime(EXIT_MS / 2))
    rerender(draw({ isOpen: true, data: { who: "Grace" } }))
    expect(screen.getAllByRole("dialog")).toHaveLength(1)
    expect(screen.getByRole("dialog").textContent).toBe("Grace")
    expect(mounts).toHaveBeenCalledTimes(2)
    // The old exit's timer takes nothing away.
    act(() => void vi.advanceTimersByTime(EXIT_MS))
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("open")
  })
})

const shell = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  let open = new Set<string>()
  const state = () => ({ ui: new Proxy({}, { get: (_, key) => ({ isOpen: open.has(String(key)), data: {} }) }) })
  let now = state()
  return {
    get: () => now,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    set: (keys: string[]) => {
      open = new Set(keys)
      now = state()
      listeners.forEach((l) => l())
    },
  }
})
vi.mock("react-redux", async () => {
  const { useSyncExternalStore } = await import("react")
  return {
    useSelector: (pick: (state: unknown) => unknown) => useSyncExternalStore(shell.subscribe, () => pick(shell.get())),
    useDispatch: () => () => {},
  }
})
vi.mock("@/components/dialog/createTeamDialog", () => ({
  default: ({ dialogOpenState }: { dialogOpenState: boolean }) => <Overlay open={dialogOpenState} who="New team" />,
}))

describe("the shell's overlays", () => {
  it("play their exit: a closed one stays drawn closed, then goes", async () => {
    render(<UnifiedUIManager />)
    act(() => shell.set(["createTeam"]))
    const overlay = await screen.findByRole("dialog", { name: "The overlay" })
    expect(overlay.getAttribute("data-state")).toBe("open")
    act(() => shell.set([]))
    expect(screen.getByRole("dialog").getAttribute("data-state")).toBe("closed")
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), { timeout: EXIT_MS + 1000 })
    act(() => shell.set(["createTeam"]))
    expect((await screen.findByRole("dialog")).getAttribute("data-state")).toBe("open")
    expect(mounts).toHaveBeenCalledTimes(2)
  })
})

// A closing dialog or sheet takes no press while its exit plays: a double click on a confirm's Delete can't confirm
// twice (app/overlay.css). The e2e rows close a dialog; the confirm, an alertdialog, is the case the rule is for.
describe("an overlay's exit takes no press", () => {
  it("covers a closing dialog and a closing confirm, over Radix's inline pointer-events", () => {
    const css = readFileSync(resolve(__dirname, "../../app/overlay.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /pointer-events:\s*none\s*!important/.test(body))
    const selectors = rules.flatMap(([, sel]) => sel.split(",").map((s) => s.trim()))
    for (const role of ["dialog", "alertdialog"]) expect(selectors).toContain(`[role="${role}"][data-state="closed"]`)
  })

  // wZ40y (9 Dec): a closing sheet's scrim (vaul's overlay, which Radix draws with an inline pointer-events: auto)
  // still took every tap for the sheet's exit, so a tap on the page then did nothing: Cancel reply under a message's
  // sheet, at 390. The tap on the page itself is calendarEventForm.spec.ts's phone row.
  it("covers a closing sheet's scrim, so a tap on the page lands while the sheet goes", () => {
    const css = readFileSync(resolve(__dirname, "../../app/overlay.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /pointer-events:\s*none\s*!important/.test(body))
    expect(rules.flatMap(([, sel]) => sel.split(",").map((s) => s.trim()))).toContain(`[data-vaul-overlay][data-state="closed"]`)
  })
})
