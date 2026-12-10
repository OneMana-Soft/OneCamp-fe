import { describe, expect, it } from "vitest"
import { sameView, type SavedTaskView } from "./views"
import { applyView, openingView } from "./viewOpening"

// The view a list opens on (linear-30): the address's, else the person's own
// last choice there, else the project's default; never over a shared link.
const view = (id: string, more: Partial<SavedTaskView> = {}): SavedTaskView => ({ id, scope: "project:p", name: id, state: { filters: [], sort: [] }, ...more })

describe("openingView", () => {
  const views = [view("a"), view("b", { is_default: true }), view("c")]
  it("opens on the view the address names, even over a person's own", () => {
    expect(openingView(views, { asked: "c", last: "a" })?.id).toBe("c")
  })
  it("opens on the person's last view, else the project's default", () => {
    expect(openingView(views, { last: "a" })?.id).toBe("a")
    expect(openingView(views, {})?.id).toBe("b")
    expect(openingView(views, { last: "gone" })?.id).toBe("b")
  })
  it("leaves a shared link's list as it is, and opens nothing it can't read", () => {
    expect(openingView(views, { addressed: true, last: "a" })).toBeUndefined()
    expect(openingView(views, { asked: "not-mine" })).toBeUndefined()
  })
})

describe("applyView", () => {
  // A table and display that only record what they're told.
  const target = () => {
    const told: Record<string, unknown> = {}
    const table = { setColumnFilters: (f: unknown) => (told.filters = f), setSorting: (s: unknown) => (told.sort = s), setColumnVisibility: (c: unknown) => (told.columns = c) }
    return { told, to: { table: table as never, setDisplay: (d: unknown) => (told.display = d), layout: "list" as const, onLayout: (l: unknown) => (told.layout = l) } }
  }
  it("applies a view's filters and arrangement, and keeps the view in the list's display as the person's last", () => {
    const { told, to } = target()
    applyView(view("a", { state: { filters: [{ id: "status", value: ["todo"] }], sort: [], display: { grouping: "labels", layout: "kanban" } } }), to)
    expect(told.filters).toEqual([{ id: "status", value: ["todo"] }])
    expect(told.display).toEqual({ view: "a", grouping: "labels", subGrouping: undefined })
    expect(told.layout).toBe("kanban")
  })
  it("keeps a view of filters alone as the person's last, the list's arrangement left as it is", () => {
    const { told, to } = target()
    applyView(view("b"), to)
    expect(told.display).toEqual({ view: "b" })
    expect(told.layout).toBeUndefined()
  })
})

describe("sameView with arrangement", () => {
  it("counts grouping only when both keep one", () => {
    const old = { filters: [], sort: [] }
    const grouped = { filters: [], sort: [], display: { grouping: "labels", subGrouping: "assignee" } }
    expect(sameView(old, grouped)).toBe(true)
    expect(sameView(grouped, { ...grouped, display: { grouping: "labels" } })).toBe(false)
  })
})
