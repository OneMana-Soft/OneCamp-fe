import { Component, type ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"

// UX review 7 Dec, A33: the shell's overlays (New task, Forward, the
// long-press sheets) were bare next/dynamic imports, and a chunk that couldn't
// come (offline, or a deploy that took the old build's file away) was thrown
// to the shell's error boundary: one tap on "New task" took the whole app to
// its crash screen. Now each comes through lazyDialog: the toast says it
// couldn't open, the overlay closes (its slot in the ui slice too, so the
// next tap tries again), and the app stays.

const toast = vi.fn((t: unknown) => (void t, { dismiss: () => {} }))
vi.mock("@/hooks/use-toast", () => ({ toast: (t: unknown) => toast(t) }))

// The new task form's chunk can't come.
vi.mock("@/components/dialog/createTaskDialog", () => {
  throw new Error("Failed to fetch dynamically imported module")
})
// The task options drawer's (phone, the older drawerOpenState shape) can't either.
vi.mock("@/components/drawers/taskDrawer", () => {
  throw new Error("Failed to fetch dynamically imported module")
})
vi.mock("@/components/drawers/userProfileDrawer", () => ({ UserProfileDrawer: () => null }))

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
    dispatched: [] as unknown[],
  }
})
vi.mock("react-redux", async () => {
  const { useSyncExternalStore } = await import("react")
  return {
    useSelector: (pick: (state: unknown) => unknown) => useSyncExternalStore(shell.subscribe, () => pick(shell.get())),
    useDispatch: () => (action: unknown) => void shell.dispatched.push(action),
  }
})

import { UnifiedUIManager } from "@/components/ui/UnifiedUIManager"

/** The shell's error boundary: what drew the crash screen. */
class Shell extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false }
  static getDerivedStateFromError() {
    return { crashed: true }
  }
  render() {
    return this.state.crashed ? <p>Something broke on this page</p> : <main>{this.props.children}<p>The app</p></main>
  }
}

const settle = () => act(async () => { for (let i = 0; i < 10; i++) await Promise.resolve() })

afterEach(() => {
  cleanup()
  toast.mockClear()
  shell.dispatched.length = 0
  shell.set([])
})

describe("an overlay of the shell whose code can't come", () => {
  it("says it couldn't open, closes its slot, and leaves the app on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(<Shell><UnifiedUIManager /></Shell>)
    act(() => shell.set(["createTask"]))
    await settle()
    expect(screen.queryByText("Something broke on this page")).toBeNull()
    expect(screen.getByText("The app")).toBeTruthy()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't open the new task form", variant: "destructive" }))
    expect(shell.dispatched).toContainEqual(expect.objectContaining({ payload: "createTask" }))
  })

  it("does the same for a drawer that says it's open as drawerOpenState", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    render(<Shell><UnifiedUIManager /></Shell>)
    act(() => shell.set(["taskOptionDrawer"]))
    await settle()
    expect(screen.getByText("The app")).toBeTruthy()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't open the task's options" }))
    expect(shell.dispatched).toContainEqual(expect.objectContaining({ payload: "taskOptionDrawer" }))
  })
})
