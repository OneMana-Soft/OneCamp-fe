import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The widget dialog drawn inside another form (CODE-REVIEWER-894, 9 Dec): the phone's filter sheet draws a
// saved view's Add to dashboard, and React carries a submit through the dialog's portal to the sheet's form,
// so Add widget also applied the picks not yet applied and closed the sheet. The dialog's edge stops it.
const views = vi.fn()
vi.mock("@/hooks/useTaskViews", () => ({ useTaskViews: (...a: unknown[]) => views(...a) }))
vi.mock("@/hooks/useProjectsOverview", () => ({ useProjectsOverview: () => ({ projects: [{ project_uuid: "p1", project_name: "Spring fair" }], isLoading: false }) }))
vi.mock("@/hooks/useGoals", () => ({ useGoals: () => ({ goals: [], isLoading: false }) }))
vi.mock("@/hooks/useProjectFields", () => ({ useProjectFields: () => ({ fields: [], canEdit: false }) }))
const lists = vi.fn()
const addWidgetTo = vi.fn()
vi.mock("@/hooks/useDashboards", () => ({ useDashboardLists: (...a: unknown[]) => lists(...a), addWidgetTo: (...a: unknown[]) => addWidgetTo(...a) }))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => toast(...a), useToast: () => ({ toast }) }))

import { WidgetDialog } from "@/components/dashboards/WidgetDialog"

beforeEach(() => {
  views.mockReturnValue({ views: [], isLoading: false })
  lists.mockReturnValue({ lists: [], isLoading: false })
})
afterEach(cleanup)

describe("a widget dialog drawn inside another form", () => {
  it("Add widget saves the widget and never sends the form that draws the dialog", async () => {
    const outer = vi.fn((e: React.FormEvent) => e.preventDefault())
    const onSave = vi.fn(async () => undefined)
    render(
      <form onSubmit={outer}>
        <WidgetDialog others={false} onSave={onSave} onClose={() => {}} />
      </form>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Add widget" }))
    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(outer).not.toHaveBeenCalled()
  })
})
