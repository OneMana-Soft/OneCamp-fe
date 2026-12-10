import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import type { Rule, RuleDraft, RuleRun } from "@/lib/rules/types"
import { optionsOf, type TableField } from "@/services/tableService"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// A table's automations (#83, rules83; airtable-09): the project's rules dialog and its one builder, on rows.
const save = vi.fn(async (d: RuleDraft) => d)
const setActive = vi.fn(async () => {})
const remove = vi.fn(async () => {})
const runsAsked = vi.fn()
let rules: Rule[] = []
let runs: RuleRun[] = []
vi.mock("@/hooks/useTableRules", () => ({
  useTableRules: (id: string) => ({ rules, isLoading: false, error: undefined, save, setActive, remove, refresh: vi.fn(), url: `/tables/${id}/rules` }),
}))
vi.mock("@/hooks/useRuleRuns", () => ({
  useRuleRuns: (url: string, rule?: string) => {
    runsAsked(url, rule)
    return { runs, isLoading: false, error: undefined, undo: vi.fn(), refresh: vi.fn() }
  },
}))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: { onConfirm: () => unknown }) => o.onConfirm() }))

const field = (id: string, name: string, type: TableField["type"], position: number, config = "{}", over: Partial<TableField> = {}): TableField => ({ id, table_id: "t1", name, type, config, position, ...over })
const STATUS = "11111111-1111-4111-8111-111111111111"
const NOTES = "22222222-2222-4222-8222-222222222222"
const PAID = "33333333-3333-4333-8333-333333333333"
const fields: TableField[] = [
  field(NOTES, "Notes", "text", 2),
  field(STATUS, "Status", "select", 1, JSON.stringify({ options: [{ id: "o1", label: "New" }, { id: "o2", label: "Done" }] })),
  field(PAID, "Paid", "checkbox", 3),
  field("44444444-4444-4444-8444-444444444444", "Total", "formula", 4, JSON.stringify({ formula: "1" })),
  field("55555555-5555-4555-8555-555555555555", "Owner", "person", 5),
  field("66666666-6666-4666-8666-666666666666", "Old", "text", 6, "{}", { deleted_at: "2026-12-01T00:00:00Z" }),
]
const rule = (over: Partial<Rule> = {}): Rule => ({
  id: "r1", name: "Close paid rows", is_active: true, created_by: "u", trigger_type: "row_changed", trigger_config: { fields: [PAID] },
  conditions: { match: "all", items: [{ field: `cell:${PAID}`, op: "is", value: "true" }] }, actions: [{ type: "set_cells", cells: { [STATUS]: "Done" } }],
  else_actions: [], run_count: 3, updated_at: "", ...over,
})
/** A sentence's words with the spaces its chips sit between. */
const words = (el: Element) => Array.from(el.querySelectorAll("[data-workflow-sentence] > *")).map((c) => c.textContent).join(" ")
const choose = async (scope: HTMLElement, label: string, option: string) => {
  const box = within(scope).getByRole("combobox", { name: label })
  await act(async () => {
    box.focus()
    fireEvent.keyDown(box, { key: "Enter" })
  })
  await act(async () => fireEvent.keyDown(await screen.findByRole("option", { name: option }), { key: "Enter" }))
}

const { TableRulesDialog } = await import("@/components/table/rules/TableRulesDialog")

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  rules = []
  runs = []
})

describe("a table's automations", () => {
  it("reads each rule as a sentence about the row's cells, by the fields' names", async () => {
    rules = [rule()]
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage onClose={() => {}} />)
    expect(screen.getByRole("heading", { name: "Automations" })).toBeTruthy()
    expect(words(screen.getByText("Close paid rows").closest("li")!)).toBe("When a row's Paid changes if Paid is ticked →thenset Status to ‘Done’")
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Turn off Close paid rows" })))
    expect(setActive).toHaveBeenCalledWith("r1", false)
  })

  it("shows someone who can't keep the table the rules and their runs, never the controls that change them", async () => {
    rules = [rule()]
    runs = [{ id: "x", workflow_id: "r1", trigger: "row_changed", subject_id: "row9", subject: "Acme invoice", status: "ok", branch: "then", steps: [{ type: "set_cells", status: "ok" }], started_at: new Date().toISOString() }]
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage={false} onClose={() => {}} />)
    expect(screen.queryByRole("switch")).toBeNull()
    expect(screen.queryByRole("button", { name: /New rule/ })).toBeNull()
    await act(async () => fireEvent.click(screen.getByText("Close paid rows")))
    // Its own history, read from the table's rules, its row a link into the table's record; nothing to undo.
    expect(runsAsked).toHaveBeenLastCalledWith("/tables/t1/rules", "r1")
    const row = screen.getByRole("link", { name: "Acme invoice" })
    expect(row.getAttribute("href")).toBe("/app/tables/t1?row=row9")
    expect(screen.queryByRole("button", { name: /Undo/ })).toBeNull()
  })

  it("offers rows' triggers, the table's fields and setting cells: nothing of a task's", async () => {
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /New rule/ }))
    const builder = document.querySelector("[data-rule-builder]") as HTMLElement
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("A row is added: set Status to ‘New’")
    expect(builder.querySelector("[data-rule-variables]")).toBeNull()
    await act(async () => {
      const box = within(builder).getByRole("combobox", { name: "Trigger" })
      box.focus()
      fireEvent.keyDown(box, { key: "Enter" })
    })
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["A row is added", "A row changes"])
    await act(async () => fireEvent.keyDown(screen.getByRole("option", { name: "A row changes" }), { key: "Enter" }))
    // The fields it can watch: the table's, in its order, none deleted, no person's or link's.
    const watch = within(builder).getByRole("group", { name: "Which fields" })
    expect(within(watch).getAllByRole("button").map((b) => b.textContent)).toEqual(["Status", "Notes", "Paid", "Total"])
  })

  it("makes a rule as the keeper built it: a watched field, a cell condition, an otherwise, the cells it sets", async () => {
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /New rule/ }))
    const builder = document.querySelector("[data-rule-builder]") as HTMLElement
    await choose(builder, "Trigger", "A row changes")
    fireEvent.click(within(within(builder).getByRole("group", { name: "Which fields" })).getByRole("button", { name: /Paid/ }))
    fireEvent.click(screen.getByRole("button", { name: /Add a condition/ }))
    const cond = builder.querySelector("[data-rule-condition]") as HTMLElement
    await choose(cond, "Field", "Paid")
    expect(within(cond).getByRole("combobox", { name: "Value" }).textContent).toBe("Ticked")
    const then = builder.querySelector("[data-rule-action]") as HTMLElement
    await choose(then, "Status's new value", "Done")
    fireEvent.click(within(then).getByRole("button", { name: /Set another cell/ }))
    fireEvent.change(within(then).getByRole("textbox", { name: "Notes's new value" }), { target: { value: "Paid in full" } })
    fireEvent.click(screen.getByRole("button", { name: /Add what happens otherwise/ }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make rule" })))
    expect(save).toHaveBeenCalledTimes(1)
    const [draft, id] = save.mock.calls[0] as unknown as [RuleDraft, string | undefined]
    expect(id).toBeUndefined()
    expect(draft.trigger_type).toBe("row_changed")
    expect(draft.trigger_config).toEqual({ fields: [PAID] })
    expect(draft.conditions.items).toEqual([{ field: `cell:${PAID}`, op: "is", value: "true" }])
    expect(draft.actions).toEqual([{ type: "set_cells", cells: { [STATUS]: "Done", [NOTES]: "Paid in full" } }])
    expect(draft.else_actions).toEqual([{ type: "set_cells", cells: { [STATUS]: "New" } }])
    expect(draft.name).toBe("A row's Paid changes: set Status and Notes")
  })

  it("asks for a row added by a form, and says it back", async () => {
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage onClose={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /New rule/ }))
    const builder = document.querySelector("[data-rule-builder]") as HTMLElement
    await choose(builder, "Added by", "A form")
    expect(words(builder)).toBe("When a row is added from a form →thenset Status to ‘New’")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make rule" })))
    const [draft] = save.mock.calls[0] as unknown as [RuleDraft]
    expect(draft.trigger_config).toEqual({ source: "form" })
  })

  it("drops a notice's ?rules=1 when closed, in words the app's router hears", async () => {
    // The router's own entry (__NA): Next's replaceState passes such a state through without reading its address.
    window.history.replaceState({ __NA: true }, "", "/app/tables/t1?rules=1&view=board")
    const replace = vi.spyOn(window.history, "replaceState")
    const onClose = vi.fn()
    render(<TableRulesDialog tableId="t1" fields={fields} optionsOf={optionsOf} canManage onClose={onClose} />)
    await act(async () => fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(window.location.search).toBe("?view=board")
    // A null state: the router reads the new address, so the page's ?rules=1 no longer holds the dialog open.
    expect(replace).toHaveBeenCalledTimes(1)
    expect(replace.mock.calls[0][0]).toBeNull()
    replace.mockRestore()
    window.history.replaceState(null, "", "/")
  })
})
