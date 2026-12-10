import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react"

const celebrateTask = vi.fn((_el: Element) => 8)
let reduced = false
vi.mock("@/lib/celebrate", () => ({ celebrateTask: (el: Element) => celebrateTask(el) }))
vi.mock("@/lib/reducedMotion", () => ({ prefersReducedMotion: () => reduced }))

import { TaskCheck, TaskTitle } from "@/components/task/TaskCheck"
import { warmBursts } from "@/lib/celebrateSoon"

// The sparks are a chunk the page fetches when idle (lib/celebrateSoon): in
// these tests it is in before the first click.
beforeAll(async () => {
  await warmBursts()
})

afterEach(() => {
  cleanup()
  celebrateTask.mockClear()
  reduced = false
  vi.unstubAllGlobals()
})

const todo = { value: "todo", label: "To do", category: "todo" as const }

/** The completable check (work.md W03): the status glyph made pressable. */
describe("the task check", () => {
  it("completes once per click, bursting from itself, and says what it does", () => {
    const onToggle = vi.fn()
    render(<TaskCheck done={false} status={todo} taskName="Write the launch announcement" onToggle={onToggle} />)
    const check = screen.getByRole("button", { name: "Mark Write the launch announcement complete" })
    expect(check).toHaveAttribute("aria-pressed", "false")
    fireEvent.click(check)
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledWith(true, check)
    expect(celebrateTask).toHaveBeenCalledTimes(1)
  })

  it("plays the fill on the click that completes it, and reopens with no sparks", () => {
    const onToggle = vi.fn()
    const { rerender, container } = render(<TaskCheck done={false} status={todo} taskName="T" onToggle={onToggle} />)
    fireEvent.click(screen.getByRole("button"))
    rerender(<TaskCheck done status={todo} taskName="T" onToggle={onToggle} />)
    expect(container.querySelector("[data-anim='fill']")).not.toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Mark T as not done" }))
    expect(onToggle).toHaveBeenLastCalledWith(false, expect.anything())
    expect(celebrateTask).toHaveBeenCalledTimes(1)
  })

  it("asks for the picker on Alt-click instead of completing", () => {
    const onToggle = vi.fn()
    const onPicker = vi.fn()
    render(<TaskCheck done={false} status={todo} taskName="T" onToggle={onToggle} onPicker={onPicker} />)
    fireEvent.click(screen.getByRole("button"), { altKey: true })
    expect(onPicker).toHaveBeenCalledTimes(1)
    expect(onToggle).not.toHaveBeenCalled()
  })

  it("does nothing without the right to, and previews nothing", () => {
    const onToggle = vi.fn()
    const { container } = render(<TaskCheck done={false} status={todo} taskName="T" onToggle={onToggle} disabled />)
    fireEvent.click(screen.getByRole("button"))
    expect(onToggle).not.toHaveBeenCalled()
    expect(container.querySelector("[data-check-preview]")).toBeNull()
  })

  it("strikes a finished title", () => {
    const { container } = render(<TaskTitle done>Plan the load test</TaskTitle>)
    expect(container.querySelector("[data-strike]")).not.toBeNull()
  })
})

/**
 * The long press for the status picker (hooks/useLongPress, 400 ms): a phone
 * held on a check. On a phone in landscape the computer's list passes the
 * picker and the picker is a sheet rising from the bottom; the finger's point
 * was then over its "Cancelled" row, and the release's click pressed it (POST
 * /task/bulk, V-1826). A phone sends what a finger does: pointerdown and
 * touchstart, then pointerup and touchend, then a click on whatever is under
 * the finger by then.
 */
describe("the task check's long press", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] })
  })
  afterEach(() => {
    // A swallow still armed ends by its own bound, before the next test's clicks.
    act(() => vi.advanceTimersByTime(3_000))
    vi.useRealTimers()
  })

  const finger = (x: number) => ({ clientX: x, clientY: 300, touches: [{ clientX: x, clientY: 300 }] })
  // jsdom has no PointerEvent, so a pointer event carries its pointerType by hand.
  const pointer = (type: "pointerDown" | "pointerUp" | "pointerLeave", el: Element, pointerType: "touch" | "mouse", x = 120) => {
    const event = createEvent[type](el, { clientX: x, clientY: 300 })
    Object.defineProperty(event, "pointerType", { value: pointerType })
    fireEvent(el, event)
  }
  const touchDown = (el: Element, x = 120) => {
    pointer("pointerDown", el, "touch", x)
    fireEvent.touchStart(el, finger(x))
  }
  const touchUp = (el: Element, x = 120) => {
    pointer("pointerUp", el, "touch", x)
    fireEvent.touchEnd(el, { touches: [] })
  }
  /** The check, and a button standing in for the sheet's row that rises under the finger. */
  const drawn = (props: { onPicker?: (el: HTMLElement) => void; onToggle: () => void; sheet: () => void }) => {
    render(
      <>
        <TaskCheck done={false} status={todo} taskName="T" onToggle={props.onToggle} onPicker={props.onPicker} size={20} hit={44} />
        <button onClick={props.sheet}>Cancelled</button>
      </>,
    )
    return { check: screen.getByRole("button", { name: "Mark T complete" }), row: screen.getByRole("button", { name: "Cancelled" }) }
  }

  it("opens the picker once on a touch hold, and its release presses nothing, also after a mouseleave or a scroll", () => {
    for (const meanwhile of ["nothing", "mouseleave", "scroll"] as const) {
      const onPicker = vi.fn()
      const onToggle = vi.fn()
      const sheet = vi.fn()
      const { check, row } = drawn({ onPicker, onToggle, sheet })
      touchDown(check)
      act(() => vi.advanceTimersByTime(420))
      expect(onPicker, `a touch hold (then ${meanwhile})`).toHaveBeenCalledTimes(1)
      expect(onPicker).toHaveBeenCalledWith(check)
      if (meanwhile === "mouseleave") {
        pointer("pointerLeave", check, "touch")
        fireEvent.mouseLeave(check)
      } else if (meanwhile === "scroll") fireEvent.scroll(window)
      touchUp(check)
      fireEvent.click(row, { detail: 1 })
      expect(sheet, `after ${meanwhile}, the release pressed the sheet's row that rose under the finger`).not.toHaveBeenCalled()
      expect(onToggle).not.toHaveBeenCalled()
      expect(onPicker).toHaveBeenCalledTimes(1)
      // A tap after it is a tap: it completes the task.
      touchDown(check)
      act(() => vi.advanceTimersByTime(80))
      touchUp(check)
      fireEvent.click(check, { detail: 1 })
      expect(onToggle).toHaveBeenCalledTimes(1)
      expect(onPicker).toHaveBeenCalledTimes(1)
      cleanup()
    }
  })

  it("opens nothing on a mouse hold, whose click completes the task; Alt-click still asks for the picker", () => {
    const onPicker = vi.fn()
    const onToggle = vi.fn()
    const sheet = vi.fn()
    const { check } = drawn({ onPicker, onToggle, sheet })
    pointer("pointerDown", check, "mouse")
    fireEvent.mouseDown(check)
    act(() => vi.advanceTimersByTime(800))
    expect(onPicker).not.toHaveBeenCalled()
    pointer("pointerUp", check, "mouse")
    fireEvent.mouseUp(check)
    fireEvent.click(check, { detail: 1 })
    expect(onToggle).toHaveBeenCalledTimes(1)
    fireEvent.click(check, { detail: 1, altKey: true })
    expect(onPicker).toHaveBeenCalledTimes(1)
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  // The 390 phone list's check is at x 4..48 (centre 26), inside the band the
  // back gesture keeps (useLongPress, EDGE_PX 30). The check takes its holds
  // there all the same: the release never completes the task, with or without
  // a picker (the phone list passes none).
  it("takes a hold at the screen's side, where the phone list draws it", () => {
    for (const picker of [true, false]) {
      const onPicker = vi.fn()
      const onToggle = vi.fn()
      const sheet = vi.fn()
      const { check } = drawn({ onPicker: picker ? onPicker : undefined, onToggle, sheet })
      touchDown(check, 26)
      act(() => vi.advanceTimersByTime(420))
      expect(onPicker).toHaveBeenCalledTimes(picker ? 1 : 0)
      touchUp(check, 26)
      fireEvent.click(check, { detail: 1 })
      expect(onToggle, `a hold at x 26 ${picker ? "with" : "without"} a picker completed the task on its release`).not.toHaveBeenCalled()
      cleanup()
    }
  })
})

describe("the task check, before its sparks are in", () => {
  // A page whose sparks haven't loaded: a fresh lib/celebrateSoon, nothing fetched.
  const fresh = async () => {
    vi.resetModules()
    return { ...(await import("@/components/task/TaskCheck")), ...(await import("@/lib/celebrateSoon")) }
  }

  it("completes at once and skips the sparks, which the next finish has", async () => {
    const { TaskCheck, sparkedRecently, warmBursts } = await fresh()
    const onToggle = vi.fn()
    render(<TaskCheck done={false} status={todo} taskName="T" onToggle={onToggle} />)
    fireEvent.click(screen.getByRole("button"))
    expect(onToggle).toHaveBeenCalledWith(true, screen.getByRole("button"))
    expect(celebrateTask).not.toHaveBeenCalled()
    // The finish is noted all the same: a project's Camp moment that follows is this person's.
    expect(sparkedRecently()).toBe(true)
    await act(async () => {
      await warmBursts()
    })
    fireEvent.click(screen.getByRole("button"))
    expect(celebrateTask).toHaveBeenCalledTimes(1)
  })

  it("fetches them when the page is idle, once, so the first finish after a load bursts", async () => {
    const idle: (() => void)[] = []
    vi.stubGlobal("requestIdleCallback", (cb: () => void) => idle.push(cb))
    const { TaskCheck } = await fresh()
    render(
      <>
        <TaskCheck done={false} status={todo} taskName="A" onToggle={vi.fn()} />
        <TaskCheck done={false} status={todo} taskName="B" onToggle={vi.fn()} />
      </>,
    )
    expect(idle).toHaveLength(1)
    await act(async () => {
      idle[0]()
      await vi.dynamicImportSettled()
    })
    fireEvent.click(screen.getByRole("button", { name: "Mark A complete" }))
    expect(celebrateTask).toHaveBeenCalledTimes(1)
  })
})

describe("the task check, under reduced motion", () => {
  it("shows the filled disc at once, with no animation", () => {
    reduced = true
    const onToggle = vi.fn()
    const { rerender, container } = render(<TaskCheck done={false} status={todo} taskName="T" onToggle={onToggle} />)
    fireEvent.click(screen.getByRole("button"))
    rerender(<TaskCheck done status={todo} taskName="T" onToggle={onToggle} />)
    expect(container.querySelector("[data-status-glyph='done']")).not.toBeNull()
    expect(container.querySelector("[data-anim]")).toBeNull()
  })
})
