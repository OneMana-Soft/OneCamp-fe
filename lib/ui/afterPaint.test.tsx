import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, renderHook, screen } from "@testing-library/react"
import { AfterPaint, useAfterPaint } from "@/lib/ui/afterPaint"

// Frames and tasks by hand: a frame's callbacks run before it paints, a task queued from one after.
const fake = () => vi.useFakeTimers({ now: new Date("2026-10-15T12:00:00Z"), toFake: ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout"] })

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("useAfterPaint", () => {
  it("stays false while it is not armed, however many frames pass", () => {
    fake()
    const { result } = renderHook(() => useAfterPaint(false))
    act(() => vi.advanceTimersByTime(100))
    expect(result.current).toBe(false)
  })

  it("turns true only after the frame that follows its arming has painted, and stays true", () => {
    fake()
    const { result, rerender } = renderHook(({ armed }) => useAfterPaint(armed), { initialProps: { armed: false } })
    rerender({ armed: true })
    expect(result.current).toBe(false)
    // The frame's callback: still before the paint.
    act(() => vi.advanceTimersToNextFrame())
    expect(result.current).toBe(false)
    // The task after it: the frame has painted.
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(true)
    rerender({ armed: false })
    expect(result.current).toBe(true)
  })

  it("leaves nothing behind when it unmounts before the frame", () => {
    fake()
    const { result, unmount } = renderHook(() => useAfterPaint(true))
    unmount()
    act(() => vi.advanceTimersByTime(100))
    expect(result.current).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe("AfterPaint", () => {
  const page = (holds?: string[]) =>
    render(
      <AfterPaint room={<p>room</p>} holds={holds}>
        <p id="held">held</p>
      </AfterPaint>,
    )

  it("draws its room until the frame has painted, then its children", () => {
    fake()
    page(["held"])
    expect(screen.queryByText("held")).toBeNull()
    act(() => vi.advanceTimersToNextFrame())
    act(() => vi.advanceTimersByTime(1))
    expect(screen.getByText("held")).toBeInTheDocument()
    expect(screen.queryByText("room")).toBeNull()
  })

  // A link to a part below the first screen: it is drawn with the page, before any frame, for that open; a link
  // to anything else, or one it can't read, waits like every other open.
  it("draws its children at once when the link names an id they hold, and waits for the paint otherwise", () => {
    fake()
    try {
      window.history.replaceState(null, "", "#held")
      page(["held"])
      expect(screen.getByText("held"), "linked").toBeInTheDocument()
      expect(screen.queryByText("room")).toBeNull()
      cleanup()
      for (const [hash, holds] of [["#held", undefined], ["#held", ["other"]], ["#other", ["held"]], ["#%E0%A4%A", ["held"]]] as const) {
        window.history.replaceState(null, "", hash)
        page(holds ? [...holds] : undefined)
        expect(screen.getByText("room"), `${hash} with ${holds}`).toBeInTheDocument()
        expect(screen.queryByText("held")).toBeNull()
        cleanup()
      }
    } finally {
      window.history.replaceState(null, "", window.location.pathname)
    }
  })
})
