import { afterEach, describe, expect, it, vi } from "vitest"
import { fireEvent } from "@testing-library/react"

const opened = vi.hoisted(() => [] as unknown[])
vi.mock("@/lib/ui/palette", () => ({ openPalette: (o: unknown) => void opened.push(o) }))

import { taskPanelKeys } from "./taskPanelKeys"

// CODE-REVIEWER-849 item 5: the task panel answers the keys of its "This task" offer only. Its M arm waited for a
// second key no panel entry has, and ate the next key for the sequence's window: M, then S, dropped the S.

afterEach(() => {
  opened.length = 0
  document.body.innerHTML = ""
})

/** A task panel with a button in it, its keys heard on it; `press` types on the button. */
function panel() {
  document.body.innerHTML = '<div data-task-panel=""><button type="button">Status</button></div>'
  const root = document.querySelector<HTMLElement>("[data-task-panel]")!
  root.addEventListener("keydown", taskPanelKeys(root))
  const button = root.querySelector("button")!
  return (key: string, code: string, extra: Record<string, unknown> = {}) => fireEvent.keyDown(button, { key, code, ...extra })
}

describe("a task panel's keys", () => {
  it("opens its offer's entry for each of its keys", () => {
    const press = panel()
    press("s", "KeyS")
    press("C", "KeyC", { shiftKey: true })
    press("Backspace", "Backspace", { ctrlKey: true })
    expect(opened).toEqual([{ entry: "task:status" }, { entry: "task:cycle" }, { entry: "task:delete" }])
  })

  it("leaves the key after M its own, as no entry of the panel's starts with M", () => {
    const press = panel()
    press("m", "KeyM")
    press("s", "KeyS")
    expect(opened).toEqual([{ entry: "task:status" }])
  })

  it("leaves D, H and M then B alone: the panel's offer has no due date, reminder or relation", () => {
    const press = panel()
    press("d", "KeyD")
    press("h", "KeyH")
    press("m", "KeyM")
    press("b", "KeyB")
    expect(opened).toEqual([])
  })
})
