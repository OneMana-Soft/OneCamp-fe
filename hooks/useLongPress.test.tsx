import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react"
import { useLongPress } from "./useLongPress"

// Holding a message opens its menu; tapping it opens the thread. On a phone
// slowed 4x, a plain tap on "2 replies" opened the menu instead: the hold
// timer and the finger's touchend were both queued behind a long render, and
// the timer ran first.

function Row({ onLongPress }: { onLongPress: () => void }) {
  const press = useLongPress(onLongPress, { threshold: 500 })
  return (
    <div data-testid="row" {...press}>
      message
    </div>
  )
}

const at = (x = 120, y = 200) => ({ touches: [{ clientX: x, clientY: y }] })

/** A row that opens on a tap (a message opens its thread) and has a menu on a hold. */
function TapRow({ onLongPress, onTap }: { onLongPress: () => void; onTap: () => void }) {
  const press = useLongPress(onLongPress, { threshold: 500 })
  return (
    <div data-testid="row" {...press} onClick={onTap}>
      message
    </div>
  )
}

// The page's clock, moved by hand: a busy main thread is time passing while
// no timer gets to run.
let clock = 0
const busyFor = (ms: number) => {
  clock += ms
}

/**
 * A touch as a phone stamps it: its timeStamp is when the finger did it, on
 * the page's clock, which on a busy page is before the page gets to handle it.
 * It lands at (120, 200); a lift or a cancel is at `point` (where it landed
 * unless said), in changedTouches, as a lifted finger is in no `touches`.
 */
const finger = (row: Element, type: "touchStart" | "touchEnd" | "touchCancel", at: number, point = { clientX: 120, clientY: 200 }) => {
  const event = createEvent[type](row, type === "touchStart" ? { touches: [point], changedTouches: [point] } : { touches: [], changedTouches: [point] })
  Object.defineProperty(event, "timeStamp", { value: at })
  fireEvent(row, event)
}

beforeEach(() => {
  clock = 0
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "Date"] })
  vi.spyOn(performance, "now").mockImplementation(() => clock)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("useLongPress", () => {
  it("swallows the click that releasing a hold sends, and keeps the next tap's", () => {
    const open = vi.fn()
    const tap = vi.fn()
    render(<TapRow onLongPress={open} onTap={tap} />)
    const row = screen.getByTestId("row")
    fireEvent.touchStart(row, at())
    act(() => vi.advanceTimersByTime(520))
    expect(open).toHaveBeenCalledTimes(1)
    busyFor(300)
    fireEvent.touchEnd(row)
    // The phone's click for the lifted finger lands on the row when the menu
    // has not drawn over it yet: it opened the thread behind the menu.
    fireEvent.click(row, { detail: 1 })
    expect(tap, "releasing the hold also opened the row").not.toHaveBeenCalled()
    // A tap after it is a tap.
    fireEvent.touchStart(row, at())
    busyFor(80)
    fireEvent.touchEnd(row)
    fireEvent.click(row, { detail: 1 })
    expect(tap).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("still swallows the release's click when the row is left or a scroll runs while the finger is down", () => {
    // At 390 a tap on a reaction left the page's mouse over the message; the
    // sheet the hold opened rose under it, the row got a mouseleave before the
    // finger lifted, and the release's click pressed the sheet's "Make a task".
    for (const meanwhile of ["mouseleave", "scroll"] as const) {
      const open = vi.fn()
      const tap = vi.fn()
      render(<TapRow onLongPress={open} onTap={tap} />)
      const row = screen.getByTestId("row")
      fireEvent.touchStart(row, at())
      act(() => vi.advanceTimersByTime(520))
      expect(open).toHaveBeenCalledTimes(1)
      if (meanwhile === "mouseleave") fireEvent.mouseLeave(row)
      else fireEvent.scroll(window)
      fireEvent.touchEnd(row)
      fireEvent.click(row, { detail: 1 })
      expect(tap, `after a ${meanwhile}, releasing the hold also pressed what was under the finger`).not.toHaveBeenCalled()
      // A tap after it is a tap.
      fireEvent.touchStart(row, at())
      busyFor(80)
      fireEvent.touchEnd(row)
      fireEvent.click(row, { detail: 1 })
      expect(tap).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })

  it("forgets a mouse hold the pointer leaves, so a later click is the user's", () => {
    const open = vi.fn()
    const tap = vi.fn()
    render(<TapRow onLongPress={open} onTap={tap} />)
    const row = screen.getByTestId("row")
    fireEvent.mouseDown(row)
    act(() => vi.advanceTimersByTime(520))
    expect(open).toHaveBeenCalledTimes(1)
    fireEvent.mouseLeave(row)
    fireEvent.mouseUp(row)
    fireEvent.click(row, { detail: 1 })
    expect(tap).toHaveBeenCalledTimes(1)
  })

  it("lets a tap's click through", () => {
    const open = vi.fn()
    const tap = vi.fn()
    render(<TapRow onLongPress={open} onTap={tap} />)
    const row = screen.getByTestId("row")
    fireEvent.touchStart(row, at())
    act(() => vi.advanceTimersByTime(80))
    busyFor(80)
    fireEvent.touchEnd(row)
    fireEvent.click(row, { detail: 1 })
    expect(open).not.toHaveBeenCalled()
    expect(tap).toHaveBeenCalledTimes(1)
  })

  it("opens after a still hold", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    fireEvent.touchStart(screen.getByTestId("row"), at())
    act(() => vi.advanceTimersByTime(520))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("does not open for a tap", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    const row = screen.getByTestId("row")
    fireEvent.touchStart(row, at())
    act(() => vi.advanceTimersByTime(80))
    busyFor(80)
    fireEvent.touchEnd(row)
    // The phone's compatibility mousedown after the tap must not start a press.
    fireEvent.mouseDown(row)
    act(() => vi.advanceTimersByTime(1000))
    expect(open).not.toHaveBeenCalled()
  })

  it("does not open for a tap whose touchend was held up by a busy page", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    const row = screen.getByTestId("row")
    finger(row, "touchStart", 0)
    // The main thread is busy for 900ms: time passes, nothing runs...
    busyFor(900)
    // ...then the overdue hold timer runs first,
    act(() => vi.advanceTimersByTime(500))
    // ...and only then the touchend that was waiting behind it: the finger lifted 80ms in.
    finger(row, "touchEnd", 80)
    act(() => vi.advanceTimersByTime(100))
    expect(open, "a tap during a long render opened the menu").not.toHaveBeenCalled()
  })

  it("does not open when the system takes the touch, or the finger scrolls", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    const row = screen.getByTestId("row")
    fireEvent.touchStart(row, at())
    fireEvent(row, new Event("touchcancel"))
    act(() => vi.advanceTimersByTime(600))
    fireEvent.touchStart(row, at(120, 200))
    fireEvent.touchMove(row, at(120, 260))
    act(() => vi.advanceTimersByTime(600))
    expect(open).not.toHaveBeenCalled()
  })

  it("does not open when the list scrolls under the finger, even with no touchmove", () => {
    // A fling, as Chrome delivered it to the page: a touchstart, a scroll, and
    // a touchend 600ms later with no touchmove between.
    const open = vi.fn()
    render(
      <div data-testid="scroller" style={{ overflow: "auto" }}>
        <Row onLongPress={open} />
      </div>,
    )
    fireEvent.touchStart(screen.getByTestId("row"), at())
    fireEvent.scroll(screen.getByTestId("scroller"))
    act(() => vi.advanceTimersByTime(600))
    fireEvent.touchEnd(screen.getByTestId("row"))
    expect(open, "a fling opened the menu").not.toHaveBeenCalled()
  })

  it("leaves the screen's edges to the back gesture", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    fireEvent.touchStart(screen.getByTestId("row"), at(10, 200))
    act(() => vi.advanceTimersByTime(600))
    expect(open).not.toHaveBeenCalled()
  })

  it("takes a touch at the side for a control that asks to (the phone list's task check sits there)", () => {
    const open = vi.fn()
    function Side() {
      const press = useLongPress(open, { threshold: 500, takeEdges: true })
      return <div data-testid="row" ref={press.ref} />
    }
    render(<Side />)
    fireEvent.touchStart(screen.getByTestId("row"), at(10, 200))
    act(() => vi.advanceTimersByTime(600))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("still opens on a slow phone when the finger really is held", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    fireEvent.touchStart(screen.getByTestId("row"), at())
    busyFor(900)
    act(() => vi.advanceTimersByTime(500))
    act(() => vi.advanceTimersByTime(100))
    expect(open).toHaveBeenCalledTimes(1)
  })

  it("holds when the finger lifts after the threshold by the touches' own times, though the timer ran late (V-1824)", () => {
    // A 900ms hold on Send sent the message on a busy phone: the page was
    // busy through the hold's 500ms mark, the late timer put its check off a
    // frame, and the finger's lift, queued meanwhile, ended the press first.
    for (const liftedAt of [900, 500]) {
      const open = vi.fn()
      const tap = vi.fn()
      render(<TapRow onLongPress={open} onTap={tap} />)
      const row = screen.getByTestId("row")
      finger(row, "touchStart", 0)
      busyFor(liftedAt + 100)
      act(() => vi.advanceTimersByTime(500))
      // A still finger wobbles a little: 6 and 10 px off where it landed.
      finger(row, "touchEnd", liftedAt, { clientX: 126, clientY: 210 })
      fireEvent.click(row, { detail: 1 })
      expect(open, `a hold lifted at ${liftedAt}ms read as a tap`).toHaveBeenCalledTimes(1)
      expect(tap, `releasing a hold lifted at ${liftedAt}ms also pressed the row`).not.toHaveBeenCalled()
      // The late timer's own check finds the press done: the hold fires once.
      act(() => vi.advanceTimersByTime(100))
      expect(open).toHaveBeenCalledTimes(1)
      // A tap after it is a tap.
      finger(row, "touchStart", clock)
      busyFor(80)
      finger(row, "touchEnd", clock)
      fireEvent.click(row, { detail: 1 })
      expect(tap).toHaveBeenCalledTimes(1)
      expect(open).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })

  it("stays a tap when the finger lifts before the threshold, or the system takes the touch, though the timer ran late", () => {
    for (const end of [
      { type: "touchEnd", at: 499 },
      { type: "touchCancel", at: 900 },
    ] as const) {
      const open = vi.fn()
      const tap = vi.fn()
      render(<TapRow onLongPress={open} onTap={tap} />)
      const row = screen.getByTestId("row")
      finger(row, "touchStart", 0)
      busyFor(1000)
      act(() => vi.advanceTimersByTime(500))
      finger(row, end.type, end.at)
      act(() => vi.advanceTimersByTime(100))
      expect(open, `a ${end.type} at ${end.at}ms opened the menu`).not.toHaveBeenCalled()
      if (end.type === "touchEnd") {
        fireEvent.click(row, { detail: 1 })
        expect(tap, "the tap's click was swallowed").toHaveBeenCalledTimes(1)
      }
      cleanup()
    }
  })

  it("is no hold when a busy phone's fling lifts away from where it landed, though its scroll comes after the lift", () => {
    // The fling the scroll listener is for (a touchstart, and a touchend
    // 600ms later with no touchmove between) on a busy page: the queued
    // touchend can be handled before the scroll event, which waits for a
    // rendering step. Where the finger lifted says it was a fling.
    const open = vi.fn()
    render(<TapRow onLongPress={open} onTap={vi.fn()} />)
    const row = screen.getByTestId("row")
    finger(row, "touchStart", 0)
    busyFor(1000)
    act(() => vi.advanceTimersByTime(500))
    finger(row, "touchEnd", 600, { clientX: 120, clientY: 500 })
    fireEvent.scroll(window)
    act(() => vi.advanceTimersByTime(100))
    expect(open, "a fling read as a hold").not.toHaveBeenCalled()
  })

  it("is no hold when the finger scrolled before it lifted, whatever the touches' times", () => {
    const open = vi.fn()
    render(<Row onLongPress={open} />)
    const row = screen.getByTestId("row")
    finger(row, "touchStart", 0)
    fireEvent.touchMove(row, at(120, 260))
    busyFor(1000)
    act(() => vi.advanceTimersByTime(500))
    finger(row, "touchEnd", 900)
    act(() => vi.advanceTimersByTime(100))
    expect(open).not.toHaveBeenCalled()
  })
})
