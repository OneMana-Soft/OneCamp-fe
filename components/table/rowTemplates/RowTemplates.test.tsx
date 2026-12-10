import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { RowTemplatesSheet, SaveRowTemplate, type TemplateCalls } from "./RowTemplates"
import type { TableRow } from "@/services/tableService"

// Record templates (airtable-17): editors make rows from them, managers keep
// them, a viewer's refused list hides the button. The server decides
// (business/DataTable rowTemplates.go); the sheet mirrors it.
const T = "t-1"
const tpl = (id: string, name: string, position: number) => ({ id, table_id: T, name, cells: { f1: "Open" }, position, created_by: "", created_at: "", updated_at: "" })
const refused = (status: number, data: unknown) => Object.assign(new Error("refused"), { response: { status, data } })
const row = { id: "r-9", table_id: T, values: JSON.stringify({ f1: "Open", f2: 3 }), position: 1, created_at: "", updated_at: "" } as TableRow

function calls(get: () => unknown, post: (url: string, body?: unknown) => unknown = () => ({ data: { data: {} } })) {
  const p = vi.fn(async (url: string, body?: unknown) => post(url, body))
  const c: TemplateCalls = { call: { get: vi.fn(async () => get()) as TemplateCalls["call"]["get"], post: p as TemplateCalls["call"]["post"] }, own: {} }
  return { c, post: p }
}
const write = (async (_what: string, send: () => Promise<unknown>) => send()) as never

afterEach(cleanup)

describe("new row from a template", () => {
  it("makes a row from the template pressed, through the grid's own write, and hands it to the grid", async () => {
    const made = { id: "r-1", table_id: T, values: "{}", position: 9, created_at: "", updated_at: "" }
    const { c, post } = calls(() => ({ data: { data: [tpl("b", "Second", 2), tpl("a", "First", 1)] } }), () => ({ data: { data: made } }))
    const onMade = vi.fn()
    const onClose = vi.fn()
    render(<RowTemplatesSheet tableId={T} canManage={false} calls={c} write={write} onMade={onMade} onRefused={vi.fn()} onClose={onClose} />)
    const items = await screen.findAllByRole("button", { name: /cells/ })
    expect(items.map((b) => b.textContent)).toEqual([expect.stringContaining("First"), expect.stringContaining("Second")])
    fireEvent.click(items[0])
    await waitFor(() => expect(onMade).toHaveBeenCalledWith(made))
    expect(post).toHaveBeenCalledWith(`/tables/${T}/row-templates/a/use`, {}, {})
    expect(onClose).toHaveBeenCalled()
  })

  it("offers Manage only to the table's managers", async () => {
    const { c } = calls(() => ({ data: { data: [tpl("a", "First", 1)] } }))
    render(<RowTemplatesSheet tableId={T} canManage={false} calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    await screen.findByRole("button", { name: /First/ })
    expect(screen.queryByRole("button", { name: "Manage templates" })).toBeNull()
    cleanup()
    render(<RowTemplatesSheet tableId={T} canManage calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: "Manage templates" }))
    expect(screen.getByRole("button", { name: "Delete First" })).toBeTruthy()
  })

  it("a list refused to a viewer hides the button and closes", async () => {
    const { c } = calls(() => Promise.reject(refused(403, { msg: "read only", read_only: true })))
    const onRefused = vi.fn()
    const onClose = vi.fn()
    render(<RowTemplatesSheet tableId={T} canManage={false} calls={c} write={write} onMade={vi.fn()} onRefused={onRefused} onClose={onClose} />)
    await waitFor(() => expect(onRefused).toHaveBeenCalled())
    expect(onClose).toHaveBeenCalled()
  })

  it("moves a template up to a place before the one above it", async () => {
    const { c, post } = calls(() => ({ data: { data: [tpl("a", "First", 1), tpl("b", "Second", 2)] } }))
    render(<RowTemplatesSheet tableId={T} canManage calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    fireEvent.click(await screen.findByRole("button", { name: "Manage templates" }))
    fireEvent.click(screen.getByRole("button", { name: "Move Second up" }))
    await waitFor(() => expect(post).toHaveBeenCalledWith(`/tables/${T}/row-templates/b/update`, { position: 0 }, {}))
  })

  // DESIGN-REVIEWER-3 (CR 4947): the rows a finger presses, and the footer's dismissal.
  const classes = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/)

  it("draws its rows 44px tall on a touch screen (item 3)", async () => {
    const { c } = calls(() => ({ data: { data: [tpl("a", "First", 1), tpl("b", "Second", 2)] } }))
    render(<RowTemplatesSheet tableId={T} canManage={false} calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    const rows = await screen.findAllByRole("button", { name: /cells/ })
    expect(rows).toHaveLength(2)
    for (const r of rows) expect(classes(r)).toContain("pointer-coarse:min-h-11")
  })

  it("sets Manage's Up, Down and Delete apart as a touch group, so a tap at one's edge never takes its neighbour (item 5)", async () => {
    const { c } = calls(() => ({ data: { data: [tpl("a", "First", 1), tpl("b", "Second", 2)] } }))
    render(<RowTemplatesSheet tableId={T} canManage calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    await screen.findAllByRole("button", { name: /cells/ })
    expect(document.querySelector("[data-row-templates] li[data-touch-group]")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Manage templates" }))
    const li = screen.getByRole("button", { name: "Delete First" }).closest("li")
    expect(li?.hasAttribute("data-touch-group")).toBe(true)
  })

  it("draws Close as a dismissal beside Manage, not the primary (item 6)", async () => {
    const { c } = calls(() => ({ data: { data: [tpl("a", "First", 1)] } }))
    render(<RowTemplatesSheet tableId={T} canManage calls={c} write={write} onMade={vi.fn()} onRefused={vi.fn()} onClose={vi.fn()} />)
    const footer = (await screen.findByRole("button", { name: "Manage templates" })).parentElement!
    const close = [...footer.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Close")
    expect(close, "the footer's Close").toBeTruthy()
    expect(close?.getAttribute("data-tone")).toBeNull()
    expect(classes(close ?? null)).not.toContain("bg-brand")
  })
})

describe("save as a template", () => {
  it("sends the row's cells under the name, and shows a refusal in the server's words", async () => {
    const { c, post } = calls(
      () => ({}),
      () => Promise.reject(refused(400, { msg: "Another template of this table has that name" })),
    )
    render(<SaveRowTemplate tableId={T} row={row} calls={c} onClose={vi.fn()} onSaved={vi.fn()} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Template name" }), { target: { value: "Weekly" } })
    fireEvent.click(screen.getByRole("button", { name: "Save template" }))
    expect(await screen.findByText("Another template of this table has that name")).toBeTruthy()
    expect(post).toHaveBeenCalledWith(`/tables/${T}/row-templates`, { name: "Weekly", cells: { f1: "Open", f2: 3 } }, {})
  })
})
