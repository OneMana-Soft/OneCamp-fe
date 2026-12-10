import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

type Opts = { title: string; description: string; confirmText?: string; cancelText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, listed, remove } = vi.hoisted(() => ({ asked: [] as Opts[], listed: { views: [] as SavedTaskView[] }, remove: vi.fn(async () => ({})) }))
const save = vi.fn(async () => null)
vi.mock("@/hooks/useTaskViews", () => ({ useTaskViews: () => ({ views: listed.views, isLoading: false, save, remove, busy: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/components/dashboards/addViewToDashboard", () => ({ AddViewToDashboard: () => null }))

const { SavedTaskViewsPanel } = await import("./savedTaskViews")
import type { SavedTaskView, TaskViewState } from "@/lib/tasks/views"

afterEach(() => {
  cleanup()
  asked.length = 0
  listed.views = []
  remove.mockClear()
})

// The phone's filter sheets hold this panel inside their own form: naming a
// view submitted that one too, which applied the filters and closed the sheet.
describe("a saved view's name, inside a filter form", () => {
  it("saves the view and leaves the filter form alone", async () => {
    const filters = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={filters}>
        <SavedTaskViewsPanel scope="me" current={{} as TaskViewState} apply={() => {}} withColumns={false} />
      </form>,
    )
    fireEvent.change(screen.getByRole("textbox", { name: "View name" }), { target: { value: "Due this week" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith("Due this week", {}))
    expect(filters).not.toHaveBeenCalled()
  })
})

const DUE: TaskViewState = { filters: [{ id: "task_status", value: ["todo"] }], sort: [] }
const view = (over: Partial<SavedTaskView>): SavedTaskView => ({ id: "v1", scope: "project:p1", name: "Due soon", state: DUE, visibility: "project", rights: { read: true, change: true, delete: true, make_default: false }, ...over })

// UX review A20: the bin beside a saved view deleted it at one tap, for
// everyone it was shared with too. It asks, saying who loses it.
describe("a saved view's bin, on a phone", () => {
  it("asks, in red, naming the view and who loses it, and deletes only on yes", () => {
    listed.views = [view({})]
    render(<SavedTaskViewsPanel scope="project:p1" current={{ filters: [], sort: [] }} apply={() => {}} withColumns={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Delete view Due soon" }))
    expect(remove).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Delete the view “Due soon”?", confirmText: "Delete view", destructive: true })
    expect(asked[0].description).toBe("Everyone in the project loses it. The tasks it shows stay as they are.")
    asked[0].onConfirm()
    expect(remove).toHaveBeenCalledWith("v1")
  })

  it("says a personal view is the reader's alone", () => {
    listed.views = [view({ visibility: "personal" })]
    render(<SavedTaskViewsPanel scope="project:p1" current={{ filters: [], sort: [] }} apply={() => {}} withColumns={false} />)
    fireEvent.click(screen.getByRole("button", { name: "Delete view Due soon" }))
    expect(asked[0].description).toBe("It's yours alone, so no one else loses it. The tasks it shows stay as they are.")
  })

  // In the phone's filter sheets the bin, with no type, was the filters' form's submit: its tap applied the picks
  // not yet applied and closed the sheet under its own ask (sharedTaskViews.spec at 390, 9 Dec).
  it("asks inside a filter form and leaves the form alone, as every button of the panel but Save does", () => {
    listed.views = [view({})]
    const filters = vi.fn((e: React.FormEvent) => e.preventDefault())
    render(
      <form onSubmit={filters}>
        <SavedTaskViewsPanel scope="project:p1" current={{ filters: [], sort: [] }} apply={() => {}} withColumns={false} unapplied />
      </form>,
    )
    const saveButton = screen.getByRole("button", { name: "Save" })
    for (const button of screen.getAllByRole("button")) if (button !== saveButton) fireEvent.click(button)
    expect(asked.map((o) => o.title)).toEqual(["Use this view instead?", "Delete the view “Due soon”?"])
    expect(filters).not.toHaveBeenCalled()
  })
})

// UX review A19: in the phone's filter sheet, picking a view dropped the
// filters ticked and not yet applied, without a word.
describe("a saved view picked over picks not applied", () => {
  it("asks first, and applies the view only on yes", () => {
    listed.views = [view({})]
    const apply = vi.fn()
    render(<SavedTaskViewsPanel scope="project:p1" current={{ filters: [], sort: [] }} apply={apply} withColumns={false} unapplied />)
    fireEvent.click(screen.getByRole("button", { name: /^Due soon/ }))
    expect(apply).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Use this view instead?", confirmText: "Use this view", cancelText: "Keep my picks" })
    asked[0].onConfirm()
    expect(apply).toHaveBeenCalledWith(DUE)
  })

  it("applies at once with nothing unapplied", () => {
    listed.views = [view({})]
    const apply = vi.fn()
    render(<SavedTaskViewsPanel scope="project:p1" current={{ filters: [], sort: [] }} apply={apply} withColumns={false} />)
    fireEvent.click(screen.getByRole("button", { name: /^Due soon/ }))
    expect(asked).toEqual([])
    expect(apply).toHaveBeenCalledWith(DUE)
  })
})
