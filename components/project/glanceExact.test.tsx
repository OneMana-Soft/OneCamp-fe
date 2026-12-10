import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { GLANCE_BURST_MS } from "@/lib/work/glance"
import { PROJECT_TASKS_EVENT, tellProjectTasks } from "@/hooks/useWorkChanges"

const asked: string[] = []
let counts: { open: number; done: number; overdue: number; due_this_week: number } | undefined
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    if (key) asked.push(key)
    // The board list answers what a small board would: one open task, none done.
    if (key.includes("taskListForKanban"))
      return { data: { data: { project_tasks_todo: [{ task_uuid: "t1", task_status: "todo" }], project_column_counts: { todo: 1 }, project_tasks_done_count: 0 } } }
    if (key.includes("/glance")) return { data: counts ? { data: counts } : undefined, mutate: () => reads.push(key) }
    return { data: undefined }
  },
}))
// What the line read again.
const reads: string[] = []
vi.mock("@/hooks/useProjectStatuses", () => ({ useProjectStatuses: () => ({ options: [{ value: "todo", label: "To do", category: "todo" }] }) }))
// Loaded as the file is collected, not in a test (a busy machine's transform
// time counted against one test's 5 s, sweep s6).
const { ProjectGlanceLine } = await import("@/components/project/ProjectGlanceLine")

afterEach(() => {
  cleanup()
  asked.length = 0
  reads.length = 0
  counts = undefined
})

const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")

// V-1242 C: a project's glance line read the whole board list (1.6 MB on a big
// project, on every open) for four numbers. It asks the server for the four
// numbers, counted over what that list shows the reader, in the reader's day.
describe("the glance line's read", () => {
  it("asks the project's counts in the reader's zone, and never the board list", () => {
    counts = { open: 1500, done: 4, overdue: 37, due_this_week: 12 }
    render(<ProjectGlanceLine projectId="p" />)
    expect(asked.some((k) => k.includes("taskListForKanban"))).toBe(false)
    expect([...new Set(asked)]).toEqual([`/project/p/glance?tz=${zone}`])
  })

  it("says the server's four numbers, exactly", () => {
    counts = { open: 1500, done: 4, overdue: 37, due_this_week: 12 }
    const told = vi.fn()
    const { container } = render(<ProjectGlanceLine projectId="p" onGlance={told} />)
    const line = container.textContent ?? ""
    for (const part of ["1,500 open", "37 overdue", "12 due this week", "4 done"]) expect(line.replace(/\s+/g, " ")).toContain(part)
    expect(line).not.toContain("+")
    expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ open: 1500, done: 4, overdue: 37, dueSoon: 12 }))
  })

  it("leaves out a count at zero, and says so when there are no tasks", () => {
    counts = { open: 3, done: 0, overdue: 0, due_this_week: 0 }
    const { container, unmount } = render(<ProjectGlanceLine projectId="p" />)
    expect(container.textContent?.replace(/\s+/g, " ").trim()).toBe("3 open")
    unmount()
    counts = { open: 0, done: 0, overdue: 0, due_this_week: 0 }
    expect(render(<ProjectGlanceLine projectId="p" />).container.textContent).toBe("No tasks yet")
  })

  it("holds its line while the counts are read, and asks nothing without a project", () => {
    const { container } = render(<ProjectGlanceLine projectId="p" />)
    expect(container.querySelector("p[aria-hidden]")).not.toBeNull()
    expect(container.textContent).toBe("")
    cleanup()
    asked.length = 0
    render(<ProjectGlanceLine projectId="" />)
    expect(asked).toEqual([])
  })
})

// Its liveness stays with the line (MAIN 21:3x), with no ears of its own: the
// realtime engine hears the project's topic on every view (the member's
// settings name it, so the connection holds it from the start) and tells of
// each change to a project's tasks by a window event (hooks/useWorkChanges
// tellProjectTasks): anyone's change, the reader's own once the server has
// it, live or caught up after the connection was away. The line, on whichever
// view shows it, reads its counts again once for a burst (lib/work/glance).
describe("the glance line's liveness", () => {
  const glance = `/project/p/glance?tz=${zone}`
  afterEach(() => {
    if (vi.isFakeTimers()) vi.runOnlyPendingTimers()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it("reads the counts again once for a burst of its project's task changes", () => {
    counts = { open: 3, done: 1, overdue: 0, due_this_week: 0 }
    render(<ProjectGlanceLine projectId="p" />)
    vi.useFakeTimers()
    act(() => {
      tellProjectTasks("p")
      tellProjectTasks("p")
      vi.advanceTimersByTime(GLANCE_BURST_MS - 50)
      tellProjectTasks("p")
    })
    expect(reads).toEqual([])
    act(() => void vi.advanceTimersByTime(50))
    expect(reads).toEqual([glance])
    act(() => {
      tellProjectTasks("p")
      vi.advanceTimersByTime(GLANCE_BURST_MS)
    })
    expect(reads).toEqual([glance, glance])
  })

  it("reads once for two lines of one project, and again for a catch-up that read every project again", () => {
    counts = { open: 3, done: 1, overdue: 0, due_this_week: 0 }
    render(<><ProjectGlanceLine projectId="p" /><ProjectGlanceLine projectId="p" /></>)
    vi.useFakeTimers()
    act(() => {
      tellProjectTasks("p")
      vi.advanceTimersByTime(GLANCE_BURST_MS)
    })
    expect(reads).toEqual([glance])
    act(() => {
      tellProjectTasks()
      vi.advanceTimersByTime(GLANCE_BURST_MS)
    })
    expect(reads).toEqual([glance, glance])
  })

  it("hears nothing of another project's tasks, nor once it is gone, and listens for nothing without a project", () => {
    counts = { open: 3, done: 1, overdue: 0, due_this_week: 0 }
    const { unmount } = render(<ProjectGlanceLine projectId="p" />)
    vi.useFakeTimers()
    act(() => {
      tellProjectTasks("q")
      vi.advanceTimersByTime(GLANCE_BURST_MS)
    })
    expect(reads).toEqual([])
    unmount()
    act(() => {
      tellProjectTasks("p")
      vi.advanceTimersByTime(GLANCE_BURST_MS)
    })
    expect(reads).toEqual([])
    const listens = vi.spyOn(window, "addEventListener")
    render(<ProjectGlanceLine projectId="" />)
    expect(listens.mock.calls.filter(([name]) => name === PROJECT_TASKS_EVENT)).toEqual([])
  })
})
