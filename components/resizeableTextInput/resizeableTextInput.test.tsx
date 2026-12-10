import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import ResizeableTextInput from "@/components/resizeableTextInput/resizeableTextInput"

// A name edited in place: one line, every change handed up as it is made
// (the caller decides when to save), Enter ends the edit, and Escape undoes it.

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function field(props: Partial<Parameters<typeof ResizeableTextInput>[0]> = {}) {
  const textUpdate = vi.fn()
  const onCommit = vi.fn()
  const restore = vi.fn(() => "Launch plan")
  const view = render(<ResizeableTextInput content="Launch plan" aria-label="Task name" textUpdate={textUpdate} onCommit={onCommit} restore={restore} {...props} />)
  const box = screen.getByRole("textbox", { name: "Task name" }) as HTMLTextAreaElement
  return { view, box, textUpdate, onCommit, restore }
}

describe("a name edited in place", () => {
  it("hands every change up as it is made, the first keystroke never alone", () => {
    vi.useFakeTimers()
    const { box, textUpdate } = field()
    act(() => void vi.advanceTimersByTime(5000))
    for (const v of ["F", "Fi", "Fix"]) fireEvent.change(box, { target: { value: v } })
    expect(textUpdate.mock.calls).toEqual([["F"], ["Fi"], ["Fix"]])
  })

  it("ends the edit on Enter without a line break in the name", () => {
    const textUpdateOnEnter = vi.fn()
    const { box, onCommit } = field({ textUpdateOnEnter })
    box.focus()
    fireEvent.change(box, { target: { value: "Fix the bug " } })
    const kept = fireEvent.keyDown(box, { key: "Enter" })
    expect(kept).toBe(false)
    expect(box.value).not.toContain("\n")
    expect(textUpdateOnEnter).toHaveBeenCalledWith("Fix the bug")
    expect(document.activeElement).not.toBe(box)
    expect(onCommit).toHaveBeenCalledWith("Fix the bug ")
  })

  it("ends the edit on Enter with Shift too, and on a phone's return key", () => {
    const { box, textUpdate, onCommit } = field()
    box.focus()
    expect(fireEvent.keyDown(box, { key: "Enter", shiftKey: true })).toBe(false)
    expect(onCommit).toHaveBeenCalledTimes(1)
    // A phone's keyboard can send its return as an input, with no keydown Enter.
    box.focus()
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
    act(() => {
      setValue.call(box, "Launch plan\n")
      box.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertLineBreak" }))
    })
    expect(box.value).toBe("Launch plan")
    expect(textUpdate).not.toHaveBeenCalled()
    expect(onCommit).toHaveBeenCalledTimes(2)
  })

  it("makes a pasted line break a space", () => {
    const { box, textUpdate } = field()
    fireEvent.change(box, { target: { value: "Fix the\nbug" } })
    expect(box.value).toBe("Fix the bug")
    expect(textUpdate).toHaveBeenLastCalledWith("Fix the bug")
  })

  // A textarea reads a pasted "\r\n" or "\r" out as "\n" already (HTML's API
  // value, jsdom's too), so the field's own rule for them is held here by a
  // value handed to it as it was pasted (CODE-REVIEWER-889, mutant W6).
  it("makes a Windows or an old Mac line break a space too, never keeping a \\r", () => {
    const { box, textUpdate } = field()
    fireEvent.change(box, { target: { value: "Fix the\r\nbug" } })
    expect(textUpdate).toHaveBeenLastCalledWith("Fix the bug")
    let pasted = ""
    Object.defineProperty(box, "value", { configurable: true, get: () => pasted, set: (v: string) => void (pasted = v) })
    for (const raw of ["Fix the\r\nbug", "Fix the\rbug"]) {
      pasted = raw
      fireEvent.input(box)
      expect(textUpdate, JSON.stringify(raw)).toHaveBeenLastCalledWith("Fix the bug")
    }
  })

  it("keeps what is being typed when the saved name comes in behind it", () => {
    const { view, box } = field()
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plan, phase two" } })
    view.rerender(<ResizeableTextInput content="Launch plan, phase" aria-label="Task name" textUpdate={() => {}} restore={() => ""} />)
    expect(box.value).toBe("Launch plan, phase two")
    fireEvent.blur(box)
    view.rerender(<ResizeableTextInput content="Renamed by Maya" aria-label="Task name" textUpdate={() => {}} restore={() => ""} />)
    expect(box.value).toBe("Renamed by Maya")
  })
  // UXA2-2, MAIN's ruling (8 Dec): Escape undoes an edit to a task's title, putting back the name as last saved.
  // What waits is the caller's to drop (restore: hooks/useAutosave, the panel's subtask names); the press is the
  // field's, so the panel round it stays open, and the edit ends with nothing saved.
  const escape = (box: HTMLElement, init: KeyboardEventInit = {}, keyCode?: number) => {
    const press = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true, ...init })
    // jsdom takes no keyCode in the init: Safari's press after a word is 229.
    if (keyCode !== undefined) Object.defineProperty(press, "keyCode", { value: keyCode })
    act(() => void box.dispatchEvent(press))
    return press
  }

  it("puts back the name as last saved on Escape, saving nothing, and leaves the field with the press used", () => {
    const restore = vi.fn(() => "Launch plan, phase one")
    const { box, onCommit, textUpdate } = field({ restore })
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plan, phase two" } })
    expect(box.getAttribute("data-escape-own"), "the press is the field's while it has an edit to undo").toBe("")
    const press = escape(box)
    expect(restore).toHaveBeenCalledTimes(1)
    expect(box.value).toBe("Launch plan, phase one")
    expect(press.defaultPrevented).toBe(true)
    expect(document.activeElement).not.toBe(box)
    expect(onCommit, "an undone edit is not saved on the way out").not.toHaveBeenCalled()
    expect(textUpdate.mock.calls).toEqual([["Launch plan, phase two"]])
  })

  it("leaves Escape to the page while nothing was changed: nothing is put back", () => {
    const { box, restore } = field()
    box.focus()
    expect(box.getAttribute("data-escape-own")).toBeNull()
    const press = escape(box)
    expect(restore).not.toHaveBeenCalled()
    expect(press.defaultPrevented).toBe(false)
  })

  it("puts back the name as saved on Escape after a rename the server refused, the field left and come back to", () => {
    const restore = vi.fn(() => "Launch plan")
    const { box, onCommit } = field({ restore })
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plans" } })
    fireEvent.blur(box)
    expect(onCommit).toHaveBeenCalledWith("Launch plans")
    // Refused: the field keeps what was typed, the name it was given unchanged.
    box.focus()
    expect(box.getAttribute("data-escape-own")).toBe("")
    expect(escape(box).defaultPrevented).toBe(true)
    expect(restore).toHaveBeenCalledTimes(1)
    expect(box.value).toBe("Launch plan")
  })

  it("leaves an input method's Escape to it: the word being made is dropped, never the edit", () => {
    const { box, restore } = field()
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plan 二" } })
    escape(box, { isComposing: true })
    escape(box, {}, 229)
    expect(restore).not.toHaveBeenCalled()
    expect(box.value).toBe("Launch plan 二")
    // Its Enter picks the word: Safari's comes after the word as 229, isComposing false. The edit goes on.
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
    Object.defineProperty(enter, "keyCode", { value: 229 })
    act(() => void box.dispatchEvent(enter))
    expect(document.activeElement).toBe(box)
  })

  it("after an Escape, a new edit is an edit again: Enter saves it", () => {
    const textUpdateOnEnter = vi.fn()
    const { box, onCommit, restore } = field({ textUpdateOnEnter })
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plan, phase two" } })
    escape(box)
    box.focus()
    fireEvent.change(box, { target: { value: "Launch plan, phase three" } })
    fireEvent.keyDown(box, { key: "Enter" })
    expect(restore).toHaveBeenCalledTimes(1)
    expect(textUpdateOnEnter).toHaveBeenCalledWith("Launch plan, phase three")
    expect(onCommit).toHaveBeenCalledWith("Launch plan, phase three")
  })
})
