import "@/components/project/timeline/timelineTestKit"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { DueAwayLabel } from "@/components/task/DueAwayLabel"
import { TaskDue, TaskDueSlot } from "@/components/task/TaskDueSlot"
import { TimelineBar } from "@/components/project/timeline/TimelineBar"
import { pinTestClock } from "@/lib/testing/testClock"

afterEach(cleanup)

// A task due while its assignee is away (calendar basecamp-37 W): the server
// sends due_while_away only then, and only to members; the due date (list,
// table, board card) and the Timeline's bar carry one small calm mark that
// says so to a screen reader. A payload without it (a guest's, a token's)
// shows no mark anywhere.
const maya = { user_uuid: "maya", user_name: "Maya Chen" }
const base = { left: 40, width: 300, label: "8 Oct to 12 Oct", late: false, done: false, canEdit: true, stickAt: 264, blocked: 0, onPointerDown: () => {}, onKeyDown: () => {}, onClick: () => {} }
const task = { task_uuid: "a", task_name: "Write the launch announcement", task_status: "inProgress", task_assignee: maya }
// The Timeline passes the server's task through as it came, due_while_away and all.
const marked = { ...task, due_while_away: true } as typeof task

describe("due while away", () => {
  pinTestClock()
  it("marks a due date, and says whose time off it falls in, to a screen reader and a pointer", () => {
    const { container } = render(<DueAwayLabel date={new Date(2026, 11, 2)} now={new Date(2026, 10, 26)} task={marked} />)
    expect(screen.getByRole("img", { name: "Due while Maya is away" })).toBeTruthy()
    // The size-3 sun has words for a sighted pointer too: the svg's own title (CR-686 F3).
    expect(container.querySelector("[data-due-away] > title")?.textContent).toBe("Due while Maya is away")
    expect(container.textContent).toContain("2 Dec")
  })

  it("draws no mark, and nothing else, for a due date the server didn't mark", () => {
    const plain = render(<DueAwayLabel date={new Date(2026, 11, 2)} now={new Date(2026, 10, 26)} task={task} />)
    expect(plain.container.querySelector("[data-due-away]")).toBeNull()
    expect(plain.container.firstElementChild?.getAttribute("data-due")).toBe("upcoming")
  })

  it("marks the Timeline's bar and says it in the bar's label", () => {
    const { container } = render(<TimelineBar {...base} task={marked} hue="sun" />)
    const bar = container.querySelector("[data-bar]")
    expect(bar?.getAttribute("aria-label")).toContain("due while Maya is away")
    expect(container.querySelector("[data-due-away]")).not.toBeNull()
    expect(bar?.getAttribute("data-tip")).toContain("Due while Maya is away")
  })

  it("shows no away on a bar whose payload carries none (a guest, a token)", () => {
    const { container } = render(<TimelineBar {...base} task={task} hue="sun" />)
    expect(container.querySelector("[data-due-away]")).toBeNull()
    expect(container.querySelector("[data-bar]")?.getAttribute("aria-label")).not.toMatch(/away/i)
  })
})

// My Tasks never gets due_while_away (the server marks the project's list,
// board and Timeline alone; CR-686 NB1), so the shared rows (the grouped list,
// the phone row, the board's card) draw a plain due date through TaskDue and
// carry none of the away code; the project's views hand down DueAwayLabel.
describe("the shared rows' due date", () => {
  pinTestClock()
  const date = new Date(2026, 11, 2)
  const now = new Date(2026, 10, 26)

  it("is the plain due date where no view hands down the away mark (My Tasks)", () => {
    const { container } = render(<TaskDue date={date} now={now} task={marked} />)
    expect(container.querySelector("[data-due-away]")).toBeNull()
    expect(container.firstElementChild?.getAttribute("data-due")).toBe("upcoming")
  })

  it("carries the mark inside a project view that hands down DueAwayLabel", () => {
    render(<TaskDueSlot.Provider value={DueAwayLabel}><TaskDue date={date} now={now} task={marked} /></TaskDueSlot.Provider>)
    expect(screen.getByRole("img", { name: "Due while Maya is away" })).toBeTruthy()
  })

  it.each([
    "components/task/GroupedTaskList.tsx",
    "components/task/taskListTask.tsx",
    "components/kanbanComponents/Item/Item.tsx",
  ])("%s imports none of the away code", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/DueAwayLabel|AwayMark|dueWhileAwayWords/)
  })

  // One provider, where the project page hosts its views (the phone's tabs and
  // the desktop's), hands it to the list, the board and the table alike.
  it("is handed down once, by the project page that hosts its views", () => {
    expect(readFileSync("components/views/ProjectView.tsx", "utf8")).toMatch(/<TaskDueSlot\.Provider value=\{DueAwayLabel\}>/)
  })

  it.each([
    "components/project/projectTaskTable.tsx",
    "components/project/projectTaskList.tsx",
    "components/project/projectTaskKanban.tsx",
  ])("%s takes it from the page rather than a provider of its own", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/TaskDueSlot|DueAwayLabel/)
  })
})
