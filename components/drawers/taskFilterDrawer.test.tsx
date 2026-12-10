import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// UX review A19: My Tasks' phone filter sheet. A view picked over statuses or
// priorities ticked and not applied dropped them without a word: the views
// panel is told, and asks (savedTaskViews.test).

// The store's answer, the same object each render, as Redux's is.
const { panel, store, sheet } = vi.hoisted(() => ({ panel: { unapplied: undefined as boolean | undefined }, store: { taskFilter: { myTaskSortingAndFilter: { sort: [], filters: [] } } }, sheet: { onOpenChange: undefined as ((open: boolean) => void) | undefined } }))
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
vi.mock("react-redux", () => ({
  useSelector: (pick: (s: unknown) => unknown) => pick(store),
  useDispatch: () => vi.fn(),
}))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: { user_projects: [] } } }) }))
vi.mock("@/components/task/savedTaskViews", () => ({
  SavedTaskViewsPanel: (p: { unapplied?: boolean }) => {
    panel.unapplied = p.unapplied
    return null
  },
}))

const { TaskFilterDrawer } = await import("@/components/drawers/taskFilterDrawer")

afterEach(() => {
  cleanup()
  panel.unapplied = undefined
})

describe("My Tasks' filter sheet with ticks not applied", () => {
  it("tells the views that a view picked now drops them", async () => {
    render(<TaskFilterDrawer drawerOpenState setOpenState={vi.fn()} />)
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(false))
    fireEvent.click(screen.getByText("Status"))
    fireEvent.click(await screen.findByRole("checkbox", { name: "To do" }))
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(true))
  })

  // CR-893: a sort picked and not applied is dropped by a view as a tick is.
  it("tells the views of a sort picked and not applied", async () => {
    render(<TaskFilterDrawer drawerOpenState setOpenState={vi.fn()} />)
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(false))
    fireEvent.click(screen.getByText("Sort"))
    const other = (await screen.findAllByRole("radio")).find((r) => r.getAttribute("aria-checked") !== "true")!
    fireEvent.click(other)
    fireEvent.click(screen.getByText("Views"))
    await waitFor(() => expect(panel.unapplied).toBe(true))
  })
})

// The sheet's onOpenChange closed it whatever it said (MAIN, 9 Dec): only a close closes it.
describe("My Tasks' filter sheet told by its sheet", () => {
  it("stays when told it is open, and closes when told it is closed", () => {
    const close = vi.fn()
    render(<TaskFilterDrawer drawerOpenState setOpenState={close} />)
    act(() => sheet.onOpenChange?.(true))
    expect(close).not.toHaveBeenCalled()
    act(() => sheet.onOpenChange?.(false))
    expect(close).toHaveBeenCalledWith(false)
  })
})
