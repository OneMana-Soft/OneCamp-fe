import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import type { WorkloadData, WorkloadPerson, WorkloadTask } from "@/lib/workload"
import type { ProjectOverview } from "@/lib/projectsOverview"
import { resetGrowForTests } from "@/hooks/useGrow"

// UX review A20: a week's "A week later" moved the task at one tap, and with
// it every task waiting on it (useWorkload moveLater sends shift_dependents),
// so other people's dates moved too. It asks first, naming the task and who
// sees new dates; the move goes only on yes.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, moveLater } = vi.hoisted(() => ({ asked: [] as Opts[], moveLater: vi.fn() }))
let data: WorkloadData
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
// The app's confirm opens through the UI slice (openUI's confirmAlert): what it asks is recorded.
vi.mock("react-redux", () => ({ useDispatch: () => (a: { type: string; payload?: { key?: string; data?: unknown } }) => void (a.type === "ui/openUI" && a.payload?.key === "confirmAlert" && asked.push(a.payload.data as Opts)) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: true, isMobile: false }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useWorkload", () => ({
  useWorkload: () => ({ data, isLoading: false, isError: false, mutate: vi.fn(), moveLater, giveTo: vi.fn(), setCapacity: vi.fn() }),
}))

import { ProjectsWorkload } from "@/components/project/ProjectsWorkload"

const person = (id: string): WorkloadPerson => ({ user_uuid: id, user_name: id, capacity: 4, capacity_set: true, hours: 40, hours_set: false, can_edit_capacity: false, project_uuids: ["p1"] })
const now = new Date()
const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12).toISOString()
const task = (id: string, name: string): WorkloadTask => ({
  task_uuid: id,
  task_name: name,
  task_status: "todo",
  task_start_date: day(now),
  task_due_date: day(now),
  assignee_uuid: "maya",
  project_uuid: "p1",
  project_name: "Q4 launch",
  can_edit: true,
})
const projects = [{ project_uuid: "p1", project_name: "Q4 launch", is_admin: 1, open: 1, done: 0, overdue: 0, due_soon: 0 }] as ProjectOverview[]

beforeEach(() => {
  resetGrowForTests()
  window.localStorage.clear()
})
afterEach(() => {
  cleanup()
  asked.length = 0
  moveLater.mockReset()
})

describe("a workload week's A week later", () => {
  it("asks first, naming the task and that the tasks waiting on it move too", () => {
    data = { people: [person("maya")], tasks: [task("t1", "Launch plan")], undated: [], default_capacity: 5, default_hours: 40, truncated: false }
    const { container } = render(<ProjectsWorkload projects={projects} />)
    fireEvent.click(container.querySelector<HTMLElement>("[data-load='room']")!)
    fireEvent.click(screen.getByRole("button", { name: "A week later: Launch plan" }))
    expect(moveLater).not.toHaveBeenCalled()
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ title: "Move “Launch plan” a week later?", confirmText: "Move it" })
    expect(asked[0].description).toBe("Its dates move by a week, and the tasks waiting on it move along as far as they must. Everyone on those tasks sees the new dates.")
    asked[0].onConfirm()
    expect(moveLater).toHaveBeenCalledWith(expect.objectContaining({ task_uuid: "t1" }), 1)
  })

  // CR-893 M4: an overdue task's Bring it to next week moves it more than a
  // week, and the ask says by how many.
  it("says how many weeks an overdue task moves to reach next week", () => {
    const weeksAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 21)
    const late = { ...task("t2", "Old plan"), task_start_date: day(weeksAgo), task_due_date: day(weeksAgo) }
    data = { people: [person("maya")], tasks: [late], undated: [], default_capacity: 5, default_hours: 40, truncated: false }
    const { container } = render(<ProjectsWorkload projects={projects} />)
    fireEvent.click(container.querySelector<HTMLElement>("[data-load='overdue']")!)
    fireEvent.click(screen.getByRole("button", { name: "Bring it to next week: Old plan" }))
    expect(moveLater).not.toHaveBeenCalled()
    asked[0].onConfirm()
    const n = moveLater.mock.calls[0][1] as number
    expect(n).toBeGreaterThan(1)
    expect(asked[0].title).toBe(`Move “Old plan” ${n} weeks later?`)
    expect(asked[0].description).toMatch(new RegExp(`^Its dates move by ${n} weeks, `))
  })
})
