import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// A subtask's name, renamed in its row (work.md W30): each change goes up as
// it is made, and the panel saves the last one half a second after
// (taskInfoPanel's saveName). UXA2-2, MAIN's ruling (8 Dec): Escape undoes the
// edit, as it does on the task's title. The name as saved comes back, and the
// rename waiting for that subtask is dropped (onDropRename), so it is never
// sent.

vi.mock("@/components/task/taskSubTaskAssignee", () => ({ default: () => null }))

const { SubtasksSection } = await import("@/components/task/subtasksSection")

afterEach(cleanup)

const sub = (id: string) => ({ task_uuid: id, task_name: `Step ${id}`, task_status: "todo", task_due_date: "" }) as never
const noop = () => {}

function section(onRename = vi.fn(), onDropRename = vi.fn()) {
  render(
    <SubtasksSection
      isAdmin
      subtasks={[sub("1"), sub("2")]}
      projectMembers={[]}
      onToggleStatus={noop}
      onRename={onRename}
      onDropRename={onDropRename}
      onUpdateStart={noop}
      onUpdateDue={noop}
      onUpdateAssignee={noop}
      onOpen={noop}
      onCreateSubtask={noop}
    />,
  )
  return { onRename, onDropRename }
}

describe("a subtask's name", () => {
  it("goes back to its name as saved on Escape, its rename dropped, and the panel keeps the press", () => {
    const { onRename, onDropRename } = section()
    const name = screen.getByDisplayValue("Step 1") as HTMLTextAreaElement
    name.focus()
    fireEvent.change(name, { target: { value: "Step 1, done right" } })
    expect(onRename).toHaveBeenLastCalledWith("1", "Step 1, done right")
    const press = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => void name.dispatchEvent(press))
    expect(name.value).toBe("Step 1")
    expect(onDropRename.mock.calls).toEqual([["1"]])
    expect(press.defaultPrevented).toBe(true)
    expect(document.activeElement).not.toBe(name)
  })

  it("still renames on Enter", () => {
    const { onRename, onDropRename } = section()
    const name = screen.getByDisplayValue("Step 2") as HTMLTextAreaElement
    name.focus()
    fireEvent.change(name, { target: { value: "Step 2 " } })
    fireEvent.keyDown(name, { key: "Enter" })
    expect(onRename).toHaveBeenLastCalledWith("2", "Step 2")
    expect(onDropRename).not.toHaveBeenCalled()
  })
})
