import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { warmBursts } from "@/lib/celebrateSoon"

// The celebrations' bursts are a chunk fetched when the page is idle
// (lib/celebrateSoon): here they are in before anything finishes.
beforeAll(async () => {
  await warmBursts()
})

const celebrateTask = vi.fn()
vi.mock("@/lib/celebrate", () => ({ celebrateTask: (el: Element) => celebrateTask(el), prefersReducedMotion: () => false }))
vi.mock("@/lib/reducedMotion", () => ({ prefersReducedMotion: () => false }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(), isSubmitting: false }) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: false, isMobile: true }) }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))

const { RightPanelTaskHeader } = await import("@/components/rightPanel/RightPanelTaskHeader")

afterEach(() => {
  cleanup()
  celebrateTask.mockClear()
})

/** A pointer event of a kind (jsdom has no PointerEvent: a mouse event that says what pointed). */
function pointer(type: string, pointerType: "mouse" | "touch") {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true })
  Object.defineProperty(e, "pointerType", { value: pointerType })
  return e
}

/** A finger's tap as Chromium sends it: down, up, the pointer leaves (it can't hover), then the click. */
function tap(el: HTMLElement) {
  for (const type of ["pointerdown", "pointerup", "pointerout"]) fireEvent(el, pointer(type, "touch"))
  fireEvent.click(el)
}

describe("Mark complete in the task panel", () => {
  it("bursts from the button, completes the task, and springs its moss check as it lands", () => {
    const onMarkComplete = vi.fn()
    const { rerender } = render(<RightPanelTaskHeader isAdmin canMarkComplete onMarkComplete={onMarkComplete} taskUUID="t" taskName="Ship it" />)
    const button = screen.getByRole("button", { name: "Mark task as complete" })
    act(() => void fireEvent.click(button))
    expect(celebrateTask).toHaveBeenCalledWith(button)
    expect(onMarkComplete).toHaveBeenCalledTimes(1)
    // The task is done now: the button reads "Completed", its moss disc springing in.
    rerender(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={onMarkComplete} taskUUID="t" taskName="Ship it" />)
    const done = screen.getByRole("button", { name: "Task completed" })
    expect(done.querySelector("[data-anim='fill']")).toBeTruthy()
  })

  // A done task is reopened only by a press on a button that says so: a tap
  // on "Completed" reopened it silently (UX review 7 Dec, A9). The first press
  // says "Mark as not done"; the second does it.
  it("never celebrates a task that is already done, and reopens it only on a press that says so", () => {
    const onReopen = vi.fn()
    render(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={() => {}} onReopen={onReopen} taskUUID="t" taskName="Ship it" />)
    const done = screen.getByRole("button", { name: "Task completed" })
    expect(done.querySelector("[data-anim]")).toBeNull()
    fireEvent.click(done)
    expect(onReopen).not.toHaveBeenCalled()
    expect(screen.getByRole("status").textContent).toBe("Press again to mark as not done")
    fireEvent.click(screen.getByRole("button", { name: "Mark as not done" }))
    expect(onReopen).toHaveBeenCalledTimes(1)
    expect(celebrateTask).not.toHaveBeenCalled()
  })

  it("lets a done task's armed press go when the focus leaves", () => {
    const onReopen = vi.fn()
    render(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={() => {}} onReopen={onReopen} taskUUID="t" taskName="Ship it" />)
    fireEvent.click(screen.getByRole("button", { name: "Task completed" }))
    fireEvent.blur(screen.getByRole("button", { name: "Mark as not done" }))
    fireEvent.click(screen.getByRole("button", { name: "Task completed" }))
    expect(onReopen).not.toHaveBeenCalled()
  })

  // A finger can't hover: after it lifts, the pointer leaves the button
  // (pointerout, pointerleave) BEFORE the click, as Chromium sends a tap. Every
  // leave disarmed it, so the second tap's click found it unarmed and armed it
  // again: a done task never reopened on a phone (CODE-REVIEWER-889, 2).
  it("reopens a done task on a finger's second tap", () => {
    const onReopen = vi.fn()
    render(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={() => {}} onReopen={onReopen} taskUUID="t" taskName="Ship it" />)
    tap(screen.getByRole("button", { name: "Task completed" }))
    expect(onReopen).not.toHaveBeenCalled()
    expect(screen.getByRole("status").textContent).toBe("Press again to mark as not done")
    tap(screen.getByRole("button", { name: "Mark as not done" }))
    expect(onReopen).toHaveBeenCalledTimes(1)
  })

  // A finger landing on it is no hover: only a mouse resting on it arms it,
  // so one tap never reopens a done task (UX review 7 Dec, A9; mutant W9).
  it("is never armed by a finger coming onto it, so one tap doesn't reopen", () => {
    const onReopen = vi.fn()
    render(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={() => {}} onReopen={onReopen} taskUUID="t" taskName="Ship it" />)
    const done = screen.getByRole("button", { name: "Task completed" })
    fireEvent(done, pointer("pointerover", "touch"))
    expect(screen.queryByRole("button", { name: "Mark as not done" })).toBeNull()
    fireEvent.click(done)
    expect(onReopen).not.toHaveBeenCalled()
  })

  // A mouse that moves off lets the armed press go, as before.
  it("lets go of the armed press when a mouse leaves it", () => {
    const onReopen = vi.fn()
    render(<RightPanelTaskHeader isAdmin canMarkComplete={false} onMarkComplete={() => {}} onReopen={onReopen} taskUUID="t" taskName="Ship it" />)
    fireEvent(screen.getByRole("button", { name: "Task completed" }), pointer("pointerover", "mouse"))
    const armed = screen.getByRole("button", { name: "Mark as not done" })
    fireEvent(armed, pointer("pointerout", "mouse"))
    fireEvent.click(screen.getByRole("button", { name: "Task completed" }))
    expect(onReopen).not.toHaveBeenCalled()
  })

  it("is the secondary action, never an outline", () => {
    render(<RightPanelTaskHeader isAdmin canMarkComplete onMarkComplete={() => {}} taskUUID="t" taskName="Ship it" />)
    const button = screen.getByRole("button", { name: "Mark task as complete" })
    expect(button.className).not.toMatch(/\bborder-input\b|variant-outline/)
  })
})
