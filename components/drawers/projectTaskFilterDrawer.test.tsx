import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

// A cycle's days are written below: the clock is pinned (app/testClock.test).
pinTestClock()

/**
 * L-1: a phone's sort sheet offers Manual, the project's one order (the
 * board's too), as the desktop's Display menu does: picking it stores no sort,
 * which the list reads as Manual. A list with no sort shows Manual picked.
 */

type Sort = { id: string; desc: boolean }
let stored: { sort: Sort[]; filters: { id: string; value: string[] }[] } | undefined
const dispatched: { type: string; payload: { sort: Sort[] } }[] = []
vi.mock("react-redux", () => ({
  useSelector: (pick: (s: unknown) => unknown) => pick({ taskFilter: { projectsSortingAndFilter: { p: stored } } }),
  useDispatch: () => (a: (typeof dispatched)[number]) => dispatched.push(a),
}))
// The project's members, for its Assignee tab, when a test lists some.
const { team } = vi.hoisted(() => ({ team: { members: [] as { uid: string; user_uuid: string; user_name: string }[] } }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: team.members.length ? { data: { project_members: team.members } } : undefined, isLoading: false, isError: undefined, mutate: vi.fn() }) }))
vi.mock("@/components/navigationBar/desktop/desktopNavigationChatAvatar", () => ({ DesktopNavigationChatAvatar: () => null }))
vi.mock("@/hooks/useProjectStatuses", () => ({ useProjectStatuses: () => ({ options: [] }) }))
const { listed, panel, sheet } = vi.hoisted(() => ({ listed: { cycles: [] as unknown[] }, panel: { unapplied: undefined as boolean | undefined }, sheet: { onOpenChange: undefined as ((open: boolean) => void) | undefined } }))
// The real sheet, its onOpenChange kept for the test that calls it.
vi.mock("@/components/ui/drawer", async (actual) => {
  const real = await actual<typeof import("@/components/ui/drawer")>()
  return {
    ...real,
    Drawer: (p: Parameters<typeof real.Drawer>[0]) => {
      sheet.onOpenChange = p.onOpenChange
      return <real.Drawer {...p} />
    },
  }
})
vi.mock("@/hooks/useProjectCycles", () => ({ useProjectCycles: () => ({ cycles: listed.cycles }) }))
vi.mock("@/components/task/releaseFacet", () => ({ useReleaseList: () => ({ releases: [], loading: false, failed: false }) }))
vi.mock("@/components/task/savedTaskViews", () => ({
  SavedTaskViewsPanel: (p: { unapplied?: boolean }) => {
    panel.unapplied = p.unapplied
    return null
  },
}))

const { ProjectTaskFilterDrawer } = await import("@/components/drawers/projectTaskFilterDrawer")

afterEach(() => {
  cleanup()
  dispatched.length = 0
  stored = undefined
  listed.cycles = []
  panel.unapplied = undefined
  team.members = []
})

const open = () => render(<ProjectTaskFilterDrawer drawerOpenState setOpenState={vi.fn()} projectId="p" />)
const radio = (name: string) => screen.getByRole("radio", { name })

describe("a phone's sort sheet", () => {
  it("offers Manual first, picked when the list has no sort", async () => {
    open()
    const manual = await waitFor(() => radio("Manual"))
    expect(manual.getAttribute("aria-checked")).toBe("true")
    expect(screen.getAllByRole("radio")[0]).toBe(manual)
  })

  it("stores no sort when Manual is applied, so the list reads the project's order", async () => {
    stored = { sort: [{ id: "task_due_date", desc: false }], filters: [] }
    open()
    await waitFor(() => expect(radio("Due date, earliest first").getAttribute("aria-checked")).toBe("true"))
    fireEvent.click(radio("Manual"))
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    await waitFor(() => expect(dispatched.at(-1)?.payload.sort).toEqual([]))
  })

  it("names each order in sentence case, by its date and what comes first", async () => {
    open()
    await waitFor(() => radio("Manual"))
    const names = ["Manual", "Start date, earliest first", "Start date, latest first", "Due date, earliest first", "Due date, latest first", "Created, oldest first", "Created, newest first"]
    const radios = screen.getAllByRole("radio")
    expect(radios).toHaveLength(names.length)
    names.forEach((name, i) => expect(radio(name)).toBe(radios[i]))
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument()
  })

  it("keeps another sort as it was chosen", async () => {
    open()
    await waitFor(() => radio("Manual"))
    fireEvent.click(radio("Due date, latest first"))
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    await waitFor(() => expect(dispatched.at(-1)?.payload.sort).toEqual([{ id: "task_due_date", desc: true }]))
  })

  it("opens the project's insights with the filters the list reads by, and closes (B9-b1)", () => {
    stored = { sort: [], filters: [{ id: "task_priority", value: ["high"] }] }
    const close = vi.fn()
    render(<ProjectTaskFilterDrawer drawerOpenState setOpenState={close} projectId="p" />)
    const link = screen.getByRole("link", { name: "Insights" })
    const href = new URL(link.getAttribute("href")!, "http://x")
    expect(href.searchParams.get("projects")).toBe("p")
    expect(JSON.parse(href.searchParams.get("filters")!)).toEqual([{ id: "task_priority", value: ["high"] }])
    link.addEventListener("click", (e) => e.preventDefault()) // jsdom doesn't navigate
    fireEvent.click(link)
    expect(close).toHaveBeenCalled()
  })
})

// UX review A19: on a phone, picking a cycle or a view dropped the filters
// ticked in the sheet and not yet applied, without a word.
describe("a phone's filter sheet with ticks not applied", () => {
  const tick = async (tab: string, name: string) => {
    fireEvent.click(screen.getByText(tab))
    fireEvent.click(await screen.findByRole("checkbox", { name }))
  }

  it("applies them with a cycle picked, beside a filter the sheet doesn't offer", async () => {
    stored = { sort: [], filters: [{ id: "field:region", value: ["emea"] }] }
    listed.cycles = [{ id: "c3", project_uuid: "p", number: 3, name: "", starts_at: "2026-12-07T00:00:00Z", ends_at: "2026-12-21T00:00:00Z" }]
    open()
    await tick("Priority", "High")
    fireEvent.click(screen.getByText("Cycle"))
    fireEvent.click(await screen.findByRole("button", { name: /^Cycle 3/ }))
    expect(dispatched.at(-1)?.payload).toMatchObject({
      filters: [{ id: "field:region", value: ["emea"] }, { id: "task_priority", value: ["high"] }, { id: "task_cycle", value: ["c3"] }],
      sort: [],
    })
  })

  it("tells the views that a view picked now drops them", async () => {
    open()
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(false))
    await tick("Priority", "High")
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(true))
  })

  // CR-893 M3/M6: a sort picked, or an assignee ticked, is a pick not applied
  // too; and Apply keeps the cycle applied, once.
  it("tells the views of a sort picked and not applied", async () => {
    open()
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(false))
    fireEvent.click(screen.getByText("Sort"))
    fireEvent.click(await waitFor(() => radio("Due date, latest first")))
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(true))
  })

  it("tells the views of an assignee ticked and not applied", async () => {
    team.members = [{ uid: "u-maya", user_uuid: "u-maya", user_name: "Maya" }]
    open()
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(false))
    await tick("Assignee", "Maya")
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(true))
  })

  it("keeps the cycle applied when Apply applies the ticks, once", async () => {
    stored = { sort: [], filters: [{ id: "task_cycle", value: ["c3"] }] }
    open()
    await tick("Priority", "High")
    fireEvent.click(screen.getByRole("button", { name: "Apply" }))
    await waitFor(() =>
      expect(dispatched.at(-1)?.payload).toMatchObject({ filters: [{ id: "task_priority", value: ["high"] }, { id: "task_cycle", value: ["c3"] }] }),
    )
  })
})

// The sheet's onOpenChange closed it whatever it said (MAIN, 9 Dec): only a close closes it.
describe("a phone's filter sheet told by its sheet", () => {
  it("stays when told it is open, and closes when told it is closed", () => {
    const close = vi.fn()
    render(<ProjectTaskFilterDrawer drawerOpenState setOpenState={close} projectId="p" />)
    act(() => sheet.onOpenChange?.(true))
    expect(close).not.toHaveBeenCalled()
    act(() => sheet.onOpenChange?.(false))
    expect(close).toHaveBeenCalledWith(false)
  })
})
