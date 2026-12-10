import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { useEffect, useState, type FC } from "react"

const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ toast: (t: unknown) => toast(t) }))

import { lazyDialog } from "@/lib/lazy/lazyDialog"

afterEach(() => {
  cleanup()
  toast.mockClear()
})

const unmounted = vi.fn()

/** A dialog drawn only while it's open, as the backlog draws Estimates. */
function Feed({ onClose }: { onClose: () => void }) {
  return (
    <div role="dialog">
      Show cycles in your calendar
      <button type="button" onClick={onClose}>
        Done
      </button>
    </div>
  )
}

function Backlog({ load }: { load: () => Promise<typeof Feed> }) {
  const [Lazy] = useState(() => lazyDialog(load, "the calendar feed"))
  const [open, setOpen] = useState(false)
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>
        Add to calendar
      </button>
      {open && <Lazy onClose={() => setOpen(false)} />}
    </main>
  )
}

function Picker({ open }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  useEffect(() => unmounted, [])
  return open ? <div role="dialog">Insert a table</div> : <div data-closing="" />
}

function Doc({ load }: { load: () => Promise<typeof Picker> }) {
  const [Lazy] = useState(() => lazyDialog(load, "the table picker"))
  const [open, setOpen] = useState(false)
  return (
    <main>
      <button type="button" onClick={() => setOpen((o) => !o)}>
        Table
      </button>
      <Lazy open={open} onOpenChange={setOpen} />
    </main>
  )
}

describe("a dialog fetched when it first opens", () => {
  it("fetches nothing until it opens, then stays mounted when it closes, to close with its own animation", async () => {
    const load = vi.fn(() => Promise.resolve(Picker))
    const { container } = render(<Doc load={load} />)
    await act(async () => {})
    expect(load).not.toHaveBeenCalled()

    act(() => screen.getByRole("button", { name: "Table" }).click())
    expect((await screen.findByRole("dialog")).textContent).toBe("Insert a table")
    expect(load).toHaveBeenCalledTimes(1)

    act(() => screen.getByRole("button", { name: "Table" }).click())
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(container.querySelector("[data-closing]")).not.toBeNull()
    expect(unmounted).not.toHaveBeenCalled()

    act(() => screen.getByRole("button", { name: "Table" }).click())
    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("keeps the screen as it was while the code of one drawn only while open comes, then draws it as it lands", async () => {
    let land: (feed: typeof Feed) => void = () => {}
    const load = vi.fn(() => new Promise<typeof Feed>((resolve) => (land = resolve)))
    render(<Backlog load={load} />)
    act(() => screen.getByRole("button", { name: "Add to calendar" }).click())
    expect(load).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("button", { name: "Add to calendar" })).toBeTruthy()
    expect(screen.queryByRole("dialog")).toBeNull()

    await act(async () => land(Feed))
    expect(screen.getByRole("dialog").textContent).toContain("Show cycles in your calendar")
    act(() => screen.getByRole("button", { name: "Done" }).click())
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("says so and closes, through onClose, when the code of one drawn only while open can't come", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const load = vi.fn(() => Promise.reject(new Error("offline")))
    render(<Backlog load={load} />)
    await act(async () => screen.getByRole("button", { name: "Add to calendar" }).click())
    expect(toast).toHaveBeenCalledWith({ title: "Couldn't open the calendar feed", description: "Check your connection, then try again.", variant: "destructive" })
    expect(screen.queryByRole("dialog")).toBeNull()
    // Closed, so the next open asks for the code again.
    await act(async () => screen.getByRole("button", { name: "Add to calendar" }).click())
    expect(load).toHaveBeenCalledTimes(2)
    warn.mockRestore()
  })
})

/** A screen that opens a dialog made outside it, as the app's own confirm is made once for every page. */
function Opener({ Lazy }: { Lazy: FC<{ open: boolean; onOpenChange: (open: boolean) => void }> }) {
  const [open, setOpen] = useState(false)
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>
        Table
      </button>
      <Lazy open={open} onOpenChange={setOpen} />
    </main>
  )
}

describe("a dialog warmed before its first open", () => {
  it("fetches its code once however often it's warmed, so the first open draws it at once", async () => {
    const load = vi.fn(() => Promise.resolve(Picker))
    const Lazy = lazyDialog(load, "the table picker")
    Lazy.warm()
    Lazy.warm()
    expect(load).toHaveBeenCalledTimes(1)
    await act(async () => {})

    render(<Opener Lazy={Lazy} />)
    act(() => screen.getByRole("button", { name: "Table" }).click())
    // No wait: the code is already in.
    expect(screen.getByRole("dialog").textContent).toBe("Insert a table")
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("says nothing when a warm fails, and the next open asks for the code again and opens", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    let offline = true
    const load = vi.fn(() => (offline ? Promise.reject(new Error("offline")) : Promise.resolve(Picker)))
    const Lazy = lazyDialog(load, "the table picker")
    // It resolves (false: not in), never rejects: an opener's pointer or focus calls it, and nothing catches (CR-311 m1a).
    await act(() => expect(Lazy.warm()).resolves.toBe(false))
    expect(load).toHaveBeenCalledTimes(1)
    expect(toast).not.toHaveBeenCalled()

    offline = false
    render(<Opener Lazy={Lazy} />)
    await act(async () => screen.getByRole("button", { name: "Table" }).click())
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByRole("dialog").textContent).toBe("Insert a table")
    expect(toast).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

/** An older dialog's props (the shell's New channel, New task): dialogOpenState and setOpenState. */
function Older({ dialogOpenState }: { dialogOpenState: boolean; setOpenState: (open: boolean) => void }) {
  return dialogOpenState ? <div role="dialog">New channel</div> : null
}

describe("a dialog whose open props have the app's older names (UX review A33)", () => {
  it("fetches nothing while dialogOpenState is false, and draws it once it's true", async () => {
    const load = vi.fn(() => Promise.resolve(Older))
    const Lazy = lazyDialog(load, "the new channel form")
    const { rerender } = render(<Lazy dialogOpenState={false} setOpenState={() => {}} />)
    await act(async () => {})
    expect(load).not.toHaveBeenCalled()
    rerender(<Lazy dialogOpenState setOpenState={() => {}} />)
    await act(async () => {})
    expect(screen.getByRole("dialog").textContent).toBe("New channel")
  })

  it("says so and closes through setOpenState(false) when its code can't come", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const setOpenState = vi.fn()
    const Lazy = lazyDialog(() => Promise.reject(new Error("offline")), "the new channel form")
    render(<Lazy dialogOpenState setOpenState={setOpenState} />)
    await act(async () => {})
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't open the new channel form" }))
    expect(setOpenState).toHaveBeenCalledWith(false)
    warn.mockRestore()
  })
})

/**
 * Every pair of open and close props the shell's overlays are given (components/ui/UnifiedUIManager:
 * open/onOpenChange, dialogOpenState/setOpenState, drawerOpenState/setOpenState, isOpen/onOpenChange, the emoji
 * drawer's reactionDrawerOpenState/setReactionDrawerOpenState, and onClose alone for one drawn only while open).
 * A close name lazyDialog doesn't read leaves the slot open after a failed fetch: the toast shows once, and the
 * next open says nothing (CR-887 m2).
 */
const PAIRS = [
  ["open", "onOpenChange"],
  ["dialogOpenState", "setOpenState"],
  ["drawerOpenState", "setOpenState"],
  ["isOpen", "onOpenChange"],
  ["reactionDrawerOpenState", "setReactionDrawerOpenState"],
  [null, "onClose"],
] as const

describe("each pair of open and close props the shell passes", () => {
  for (const [openName, closeName] of PAIRS) {
    const pair = openName ? `${openName} and ${closeName}` : `${closeName} alone`
    const props = (open: boolean, close: () => void) => (openName ? { [openName]: open, [closeName]: close } : { [closeName]: close })
    type Loose = FC<Record<string, unknown>>

    it(`${pair}: fetches nothing while closed, draws once open, and closes through ${closeName} when its code can't come`, async () => {
      const Shown = (p: Record<string, unknown>) => (!openName || p[openName] ? <div role="dialog">{pair}</div> : null)
      const load = vi.fn(() => Promise.resolve(Shown))
      const Lazy = lazyDialog(load as never, `the ${pair} overlay`) as unknown as Loose
      const { rerender, unmount } = render(openName ? <Lazy {...props(false, () => {})} /> : <main />)
      await act(async () => {})
      expect(load).not.toHaveBeenCalled()
      rerender(<Lazy {...props(true, () => {})} />)
      await act(async () => {})
      expect(screen.getByRole("dialog").textContent).toBe(pair)
      unmount()

      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      const close = vi.fn()
      const Failing = lazyDialog(() => Promise.reject(new Error("offline")), `the failing ${pair} overlay`) as unknown as Loose
      render(<Failing {...props(true, close)} />)
      await act(async () => {})
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: `Couldn't open the failing ${pair} overlay` }))
      expect(close).toHaveBeenCalledTimes(1)
      warn.mockRestore()
    })
  }
})
