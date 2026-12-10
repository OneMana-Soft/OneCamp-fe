import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

// UX review A27 (CODE-REVIEWER-888 item 6): a widget's goal and saved view pickers drew their empty copy on a failed
// read ("No open goals", "None yet", "No saved views in this list yet."), as if there were none. Each says the failure,
// with Try again, and its empty copy only for a real empty answer.

const goals = vi.fn()
const views = vi.fn()
vi.mock("@/hooks/useGoals", () => ({ useGoals: () => goals() }))
vi.mock("@/hooks/useTaskViews", () => ({ useTaskViews: () => views() }))
vi.mock("@/hooks/useProjectsOverview", () => ({ useProjectsOverview: () => ({ projects: [], isLoading: false }) }))
vi.mock("@/hooks/useProjectFields", () => ({ useProjectFields: () => ({ fields: [], canEdit: false }) }))

import { WidgetDialog } from "@/components/dashboards/WidgetDialog"

afterEach(() => {
  cleanup()
  goals.mockReset()
  views.mockReset()
})

function choose(box: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: box }))
  fireEvent.click(screen.getByRole("option", { name: option }))
}

const goalWidget = () => render(<WidgetDialog others={false} preset={{ kind: "goal", query: {} }} onSave={vi.fn()} onClose={() => {}} />)

describe("a widget's goal picker", () => {
  it("says the goals didn't load, with Try again, never 'No open goals'", () => {
    const refresh = vi.fn()
    goals.mockReturnValue({ goals: undefined, isLoading: false, isError: true, refresh })
    goalWidget()
    expect(screen.getByText("Couldn't load goals")).toBeTruthy()
    expect(screen.queryByText("No open goals")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("says there are none for an empty answer", () => {
    goals.mockReturnValue({ goals: [], isLoading: false, isError: false, refresh: vi.fn() })
    goalWidget()
    expect(screen.getByText("No open goals")).toBeTruthy()
    expect(screen.queryByText("Couldn't load goals")).toBeNull()
  })
})

describe("a widget's saved view picker", () => {
  it("says the views didn't load, with Try again, never 'No saved views in this list yet.'", () => {
    const refresh = vi.fn()
    views.mockReturnValue({ views: [], isLoading: false, isError: true, refresh })
    render(<WidgetDialog others={false} onSave={vi.fn()} onClose={() => {}} />)
    choose("Reads", "A saved view")
    expect(screen.getByText("Couldn't load the saved views")).toBeTruthy()
    expect(screen.queryByText(/No saved views in this list yet/)).toBeNull()
    expect(screen.queryByText("None yet")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("says there are none for an empty answer", () => {
    views.mockReturnValue({ views: [], isLoading: false, isError: false, refresh: vi.fn() })
    render(<WidgetDialog others={false} onSave={vi.fn()} onClose={() => {}} />)
    choose("Reads", "A saved view")
    expect(screen.getByText(/No saved views in this list yet/)).toBeTruthy()
    expect(screen.queryByText("Couldn't load the saved views")).toBeNull()
  })
})
