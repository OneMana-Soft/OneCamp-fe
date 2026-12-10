import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

/**
 * A project with no tasks yet and requests waiting in its Triage (V-1156): the
 * line under its name says what waits, and takes the reader to the queue,
 * rather than "No tasks yet". From the count the page already holds (the
 * info's project_triage, as the Triage tab's own count): no read of its own.
 */
const asked: string[] = []
const board = vi.hoisted(() => ({ tasks: 0 }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    if (key) asked.push(key)
    // The line's one read: the project's four counts (V-1242 C, lib/work/glance).
    if (key.includes("/glance")) return { data: { data: { open: board.tasks, done: 0, overdue: 0, due_this_week: 0 } }, mutate: () => {} }
    return { data: undefined }
  },
}))

const { ProjectGlanceLine } = await import("@/components/project/ProjectGlanceLine")

pinTestClock()
afterEach(() => {
  cleanup()
  asked.length = 0
  board.tasks = 0
})

describe("a project's glance with requests waiting in Triage", () => {
  it("says how many wait, as a link to the Triage tab, and not 'No tasks yet'", () => {
    const onOpen = vi.fn()
    render(<ProjectGlanceLine projectId="p" triage={{ count: 2, onOpen }} />)
    expect(screen.queryByText("No tasks yet")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "2 waiting in Triage" }))
    expect(onOpen).toHaveBeenCalledTimes(1)
    // The count is the page's: nothing more is asked for it.
    expect(asked.every((k) => k.includes("/glance"))).toBe(true)
  })

  it("says one waits in the singular", () => {
    render(<ProjectGlanceLine projectId="p" triage={{ count: 1, onOpen: () => {} }} />)
    expect(screen.getByRole("button", { name: "1 waiting in Triage" })).toBeTruthy()
  })

  it("says 'No tasks yet' when nothing waits, and to a reader who has no Triage tab (a guest, triage off)", () => {
    render(<ProjectGlanceLine projectId="p" triage={{ count: 0, onOpen: () => {} }} />)
    expect(screen.getByText("No tasks yet")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
    cleanup()
    render(<ProjectGlanceLine projectId="p" />)
    expect(screen.getByText("No tasks yet")).toBeTruthy()
    expect(screen.queryByText(/waiting in Triage/)).toBeNull()
  })

  it("keeps its counts once the project has tasks", () => {
    board.tasks = 3
    render(<ProjectGlanceLine projectId="p" triage={{ count: 2, onOpen: () => {} }} />)
    expect(screen.queryByText(/waiting in Triage/)).toBeNull()
    expect(screen.queryByText("No tasks yet")).toBeNull()
  })
})
