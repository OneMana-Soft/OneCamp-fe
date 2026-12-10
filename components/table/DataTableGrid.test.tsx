import { afterEach, describe, expect, it, vi, beforeAll } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

const patchRow = vi.fn()
const createRow = vi.fn()
const updateField = vi.fn()
const parsed = vi.fn()
// AI on, unless a test says otherwise (hooks/useClientConfig reads the server's config).
const ai = vi.hoisted(() => ({ on: true }))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => ai.on,
}))
vi.mock("@/services/tableService", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/services/tableService")>()
  return {
    ...real,
    patchRow: (...args: unknown[]) => patchRow(...args),
    createRow: (...args: unknown[]) => createRow(...args),
    // Counted: a row that renders reads its values.
    parseRowValues: (r: Parameters<typeof real.parseRowValues>[0]) => {
      parsed(r.id)
      return real.parseRowValues(r)
    },
  }
})
vi.mock("@/services/tableCalls", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableCalls")>()),
  updateField: (...args: unknown[]) => updateField(...args),
}))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
// The grid's toasts, seen and still raised.
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/hooks/use-toast")>()
  return { ...real, toast: (...a: Parameters<typeof real.toast>) => (toast(...a), real.toast(...a)) }
})
// The real batch request, unless a test sends it somewhere of its own.
const batch = vi.hoisted(() => ({ rows: null as null | ((...args: unknown[]) => unknown) }))
vi.mock("@/lib/tables/ledger", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/tables/ledger")>()
  return { ...real, batchRows: (...args: Parameters<typeof real.batchRows>) => (batch.rows ? batch.rows(...args) : real.batchRows(...args)) }
})

import { DataTableGrid, GroupPart, LiveCells, SelectionPart, SummaryPart, TableKeysPart, groupedNumber } from "@/components/table/DataTableGrid"
import { UnsavedPart } from "@/components/table/unsavedPart"
import { TableEditProvider } from "@/lib/tables/tableEdit"
import { cellLock, type TableEditRules } from "@/lib/tables/editLocks"
import { useCellCommit } from "@/lib/tables/useCellCommit"
import { useMemo } from "react"
import { optionColorClass } from "@/components/table/optionChip"
import type { TableField, TableRow } from "@/services/tableService"
import type { QuerySummaries } from "@/lib/querySpec/types"
import type { GroupRule } from "@/lib/tables/viewRules"
import { loadColumnMenus } from "@/components/table/ColumnMenu"
import { cellPickers } from "@/components/table/cellPickerPart"

// The column menus, the cell pickers are chunks of their own
// (lazyView): loaded once, before these tests, they draw at once.
beforeAll(() => Promise.all([loadColumnMenus(), cellPickers.warm(), SummaryPart.warm(), LiveCells.warm(), SelectionPart.warm(), TableKeysPart.warm(), UnsavedPart.warm(), import("@/components/table/columnOps")]))

const fields: TableField[] = [
  { id: "item", table_id: "t", name: "Item", type: "text", config: "{}", position: 0 },
  { id: "cost", table_id: "t", name: "Cost", type: "number", config: "{}", position: 1 },
  { id: "paid", table_id: "t", name: "Paid", type: "checkbox", config: "{}", position: 2 },
]
function rowsOf(n: number): TableRow[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `r${i}`,
    table_id: "t",
    position: i,
    created_at: "",
    updated_at: "",
    values: JSON.stringify({ item: `Line ${i}`, cost: 100 + i, paid: false }),
  }))
}

afterEach(() => {
  cleanup()
  patchRow.mockReset()
  createRow.mockReset()
  toast.mockReset()
  vi.useRealTimers()
})

/** A press on el by a mouse, a pen or a finger: jsdom has no PointerEvent to say which. */
function press(el: Element, pointerType: "mouse" | "pen" | "touch") {
  const down = new MouseEvent("pointerdown", { bubbles: true, cancelable: true })
  Object.defineProperty(down, "pointerType", { value: pointerType })
  el.dispatchEvent(down)
}

/**
 * A cell's control, live. The grid draws every cell at rest (restCell) but
 * the one in use, and brings a cell to life as a finger's press reaches it:
 * a test presses on it first, as a finger does.
 */
function live<T extends Element>(el: T): T {
  press(el, "touch")
  const id = el.getAttribute("data-cell")
  return ((id && document.querySelector(`[data-cell="${id}"]`)) || el) as T
}

// A fixed-layout table with every column a fixed width shares its spare
// room across all of them: a new table's one column began a third of the
// way across, behind a stretched row-number gutter. The last column (Add
// column, or nothing for a reader) takes the room instead.
describe("a narrow table's grid", () => {
  it.each([true, false])("gives its spare room to the last column (editor: %s)", (canManage) => {
    render(<DataTableGrid tableId="t" fields={fields.slice(0, 1)} rows={rowsOf(2)} canManage={canManage} onChange={() => {}} />)
    const cols = Array.from(document.querySelectorAll("colgroup col")) as HTMLElement[]
    expect(cols).toHaveLength(3)
    expect(cols.slice(0, -1).every((c) => c.style.width !== "")).toBe(true)
    expect(cols.at(-1)!.style.width).toBe("")
    // Every row reaches the last column, so its hairline and hover run edge to edge.
    for (const tr of Array.from(document.querySelectorAll("tbody tr:not([aria-hidden])"))) expect(tr.children).toHaveLength(3)
    expect(document.querySelector("thead tr")!.children).toHaveLength(3)
  })
})

describe("a table its reader may only view (V-170)", () => {
  it("never brings a cell to life, offers no New row, and clears or ticks nothing", () => {
    patchRow.mockClear()
    const rows = vi.fn()
    batch.rows = rows
    try {
      render(
        <TableEditProvider value={false}>
          <DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage={false} onChange={() => {}} />
        </TableEditProvider>,
      )
      const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
      expect(document.querySelector("tbody [data-rest]")).toBeNull()
      fireEvent.pointerOver(items()[0])
      expect(items()[0].readOnly).toBe(true)
      items()[1].focus()
      fireEvent.keyDown(items()[1], { key: "Z" })
      expect(items()[1].readOnly).toBe(true)
      fireEvent.keyDown(items()[1], { key: "Delete" })
      fireEvent.click(screen.getAllByRole("checkbox", { name: "Paid" })[0])
      expect(patchRow).not.toHaveBeenCalled()
      expect(rows).not.toHaveBeenCalled()
      expect(screen.queryByRole("button", { name: /New row/ })).toBeNull()
    } finally {
      batch.rows = null
    }
  })

  it("walks a reader's grid on Tab cell by cell, opening and saving nothing (V-1152)", () => {
    render(
      <TableEditProvider value={false}>
        <DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const costs = () => screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    items()[0].focus()
    fireEvent.keyDown(items()[0], { key: "Tab" })
    expect([document.activeElement, costs()[0].readOnly]).toEqual([costs()[0], true])
    // Past the reader's Paid box, which takes no focus (disabled), as the browser's Tab passes it, to the next row's first cell.
    fireEvent.keyDown(costs()[0], { key: "Tab" })
    expect([document.activeElement, items()[1].readOnly]).toEqual([items()[1], true])
    fireEvent.keyDown(items()[1], { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(costs()[0])
    expect(patchRow).not.toHaveBeenCalled()
  })

  it("still edits where the page says its reader may", () => {
    render(
      <TableEditProvider value>
        <DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    expect(document.querySelector("tbody [data-rest]")).not.toBeNull()
    expect(screen.getByRole("button", { name: /New row/ })).toBeTruthy()
  })

  // CR-164 F2: ⌘; (Ctrl+; off a Mac) saves a date cell's day from a cell at
  // rest, with no box brought to life to refuse it. A viewer's grid takes no
  // such key, saves nothing, and the cell keeps its day: one three years
  // before today, which the key's today never is, whatever day the suite runs.
  it("takes no Ctrl+; on a date cell: nothing is saved and the cell keeps its day", async () => {
    const then = new Date()
    then.setFullYear(then.getFullYear() - 3)
    const iso = `${then.getFullYear()}-${String(then.getMonth() + 1).padStart(2, "0")}-${String(then.getDate()).padStart(2, "0")}`
    const dated: TableField[] = [...fields, { id: "due", table_id: "t", name: "Due", type: "date", config: "{}", position: 3 }]
    const rows = rowsOf(2).map((r) => ({ ...r, values: JSON.stringify({ ...JSON.parse(r.values), due: iso }) }))
    patchRow.mockResolvedValue({})
    render(
      <TableEditProvider value={false}>
        <DataTableGrid tableId="t" fields={dated} rows={rows} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    const due = document.querySelector('tbody tr[data-row="r1"] td[data-field="due"] [data-cell]') as HTMLElement
    const day = due.closest("td")!.textContent
    expect(day).toContain(String(then.getFullYear()))
    due.focus()
    let taken = false
    await act(async () => {
      taken = !fireEvent.keyDown(due, { key: ";", ctrlKey: true })
    })
    expect(patchRow).not.toHaveBeenCalled()
    expect(due.closest("td")!.textContent).toBe(day)
    expect(taken).toBe(false)
  })
})

// DESIGN-REVIEWER-3 (CR 4947): the Templates button beside New row takes a
// finger's 44px (item 5) and wears the house's template icon, as FileText is
// the row page's mark in this grid (item 7).
describe("a grid's row templates button", () => {
  const templatesButton = () => {
    const templatesPart = { View: () => null, prefetch: () => undefined } as never
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage rowTemplates={templatesPart} onChange={() => {}} />)
    return screen.getByRole("button", { name: "Row templates" })
  }

  it("takes a finger's 44px reach (item 5)", () => {
    expect(templatesButton().hasAttribute("data-touch-target")).toBe(true)
  })

  it("wears the template icon, not the row page's (item 7)", () => {
    const templates = templatesButton()
    expect(templates.querySelector("svg.lucide-layout-template")).not.toBeNull()
    expect(templates.querySelector("svg.lucide-file-text")).toBeNull()
  })
})

describe("a big table's grid", () => {
  it("puts only a screenful of a thousand rows in the page", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(1000)} canManage onChange={() => {}} />)
    const shown = screen.getAllByRole("textbox", { name: "Item" })
    expect(shown.length).toBeGreaterThan(10)
    expect(shown.length).toBeLessThan(80)
    // The rows that are not in the page still take their space, so the
    // scrollbar is the length of the whole table.
    const spacer = document.querySelector("tbody tr[aria-hidden] td") as HTMLElement
    expect(parseInt(spacer.style.height, 10)).toBeGreaterThan(900 * 30)
  })

  // V-295 (main's 21:0x 1 Nov ruling): Enter on a selected cell opens it, the
  // caret at its text's end, as a sheet's does; Enter in it then saves it,
  // going down a row.
  it("moves down on ArrowDown, opens a selected cell on Enter and saves it on the next, going down, and goes left from the start of the text", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(20)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const costs = () => screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    items()[0].focus()
    fireEvent.keyDown(items()[0], { key: "ArrowDown" })
    expect(document.activeElement).toBe(items()[1])
    fireEvent.keyDown(items()[1], { key: "Enter" })
    const open = items()[1]
    expect(document.activeElement).toBe(open)
    expect(open.readOnly).toBe(false)
    expect([open.selectionStart, open.selectionEnd]).toEqual([6, 6])
    fireEvent.keyDown(open, { key: "Enter" })
    expect(document.activeElement).toBe(items()[2])
    costs()[2].focus()
    costs()[2].setSelectionRange(0, 0)
    fireEvent.keyDown(costs()[2], { key: "ArrowLeft" })
    expect(document.activeElement).toBe(items()[2])
  })

  // V-1152: Tab walks a row cell by cell and on to the next row, as Airtable's
  // does; in a cell being typed in it saves what was typed by Enter's own path
  // (the box's blur), once, and moves on.
  it("walks a row on Tab, saving a cell being typed in as it leaves it, once, and walks back across a row's start on Shift+Tab", () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const costs = () => screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    const paid = () => screen.getAllByRole("checkbox", { name: "Paid" }) as HTMLInputElement[]
    items()[0].focus()
    fireEvent.keyDown(items()[0], { key: "Enter" })
    fireEvent.change(items()[0], { target: { value: "Line 0, revised" } })
    expect(fireEvent.keyDown(items()[0], { key: "Tab" })).toBe(false)
    expect(document.activeElement).toBe(costs()[0])
    expect(patchRow.mock.calls).toEqual([["t", "r0", { item: "Line 0, revised" }]])
    fireEvent.keyDown(costs()[0], { key: "Tab" })
    expect(document.activeElement).toBe(paid()[0])
    fireEvent.keyDown(paid()[0], { key: "Tab" })
    expect(document.activeElement).toBe(items()[1])
    fireEvent.keyDown(items()[1], { key: "Tab", shiftKey: true })
    expect(document.activeElement).toBe(paid()[0])
    expect(patchRow).toHaveBeenCalledTimes(1)
  })

  // V-1152: a link cell's chips are not a Tab's stop (Tab from the Task cell
  // went into its own "Record the produ..." chip): Enter goes in to them,
  // Escape comes back out to the cell, and Tab goes on to the next cell.
  it("never stops a Tab in a link cell's chips, which Enter goes into and Escape comes back out of", () => {
    const linked: TableField[] = [fields[0], { id: "task", table_id: "t", name: "Task", type: "relation", config: JSON.stringify({ relation_target: "task" }), position: 1 }, fields[1]]
    const rows = rowsOf(2).map((r) => ({ ...r, values: JSON.stringify({ ...JSON.parse(r.values), task: [{ id: `k${r.id}`, type: "task", label: "Record the product video" }] }) }))
    render(<DataTableGrid tableId="t" fields={linked} rows={rows} canManage onChange={() => {}} />)
    const task = () => document.querySelector<HTMLElement>('tbody tr[data-row="r0"] [data-cell="0:1"]')!
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    items()[0].focus()
    fireEvent.keyDown(items()[0], { key: "Tab" })
    expect(document.activeElement).toBe(task())
    fireEvent.keyDown(task(), { key: "Enter" })
    const chip = within(task()).getByRole("link", { name: "Record the product video" })
    expect(document.activeElement).toBe(chip)
    fireEvent.keyDown(chip, { key: "Escape" })
    expect(document.activeElement).toBe(task())
    fireEvent.keyDown(task(), { key: "Tab" })
    expect(document.activeElement).toBe(screen.getAllByRole("textbox", { name: "Cost" })[0])
  })

  // A box at rest (a cell the keys reached) is read-only with all of it
  // selected: there is no caret to move, so the arrows go across from it, as
  // from a spreadsheet's selected cell. A box in use keeps them for its caret.
  it("goes across from a box at rest whatever it has selected, and keeps the caret's arrows in a box in use", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const costs = () => screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    items()[1].focus()
    items()[1].select()
    fireEvent.keyDown(items()[1], { key: "ArrowRight" })
    expect(document.activeElement).toBe(costs()[1])
    costs()[1].select()
    fireEvent.keyDown(costs()[1], { key: "ArrowLeft" })
    expect(document.activeElement).toBe(items()[1])
    const box = live(items()[1])
    box.focus()
    box.setSelectionRange(2, 2)
    fireEvent.keyDown(box, { key: "ArrowRight" })
    expect(document.activeElement).toBe(box)
  })

  // A click, the keys down a row, and a word typed there: the mouse, resting
  // on the clicked cell, saw it drawn anew as the typed-in cell came to life
  // and brought it back to life, so the typed-in cell went to rest and took
  // the focus with it, and every key after the first was lost.
  it("keeps the cell being typed in when the mouse rests on another, which a press then opens", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    fireEvent.pointerOver(items()[0])
    expect(items()[0].readOnly).toBe(false)
    items()[1].focus()
    fireEvent.keyDown(items()[1], { key: "Z" })
    const typing = items()[1]
    expect(typing.readOnly).toBe(false)
    expect(document.activeElement).toBe(typing)
    fireEvent.pointerOver(items()[0])
    expect(document.activeElement).toBe(typing)
    expect(items()[1].readOnly).toBe(false)
    expect(live(items()[0]).readOnly).toBe(false)
  })

  // A mouse's press is aimed as it goes down, and so is a pen's at a computer:
  // a cell it brought to life then was drawn anew under it, and the click went
  // nowhere (a status's picker never opened while another cell held the
  // focus). A cell the pointer left at rest opens by its click.
  it.each(["mouse", "pen"] as const)("opens by its click a cell a %s pressed while another held the focus", (pointerType) => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    live(items()[0]).focus()
    const pressed = items()[1]
    fireEvent.pointerOver(pressed, { pointerType })
    press(pressed, pointerType)
    expect(items()[1]).toBe(pressed)
    fireEvent.click(pressed)
    expect(items()[1].readOnly).toBe(false)
    expect(document.activeElement).toBe(items()[1])
  })

  // V-295 (main's 21:0x 1 Nov ruling): a mouse's or a pen's click selects a
  // cell it finds unfocused, its whole text, so a word typed replaces it, as a
  // sheet's click does; a drag's selection stays. A double-click puts the
  // caret where it was pressed. jsdom puts no caret on a press: each test
  // puts the one a browser's press would.
  it.each(["mouse", "pen"] as const)("selects the whole text of a cell at rest a %s clicks while another holds the focus, and keeps a drag's selection", (pointerType) => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    live(items()[0]).focus()
    const pressed = items()[1]
    fireEvent.pointerOver(pressed, { pointerType })
    press(pressed, pointerType)
    pressed.setSelectionRange(2, 2)
    fireEvent.click(pressed, { detail: 1 })
    const opened = items()[1]
    expect(document.activeElement).toBe(opened)
    expect(opened.readOnly).toBe(false)
    expect([opened.selectionStart, opened.selectionEnd]).toEqual([0, 6])
    const dragged = items()[2]
    fireEvent.pointerOver(dragged, { pointerType })
    press(dragged, pointerType)
    dragged.setSelectionRange(1, 3)
    fireEvent.click(dragged, { detail: 1 })
    expect(document.activeElement).toBe(items()[2])
    expect([items()[2].selectionStart, items()[2].selectionEnd]).toEqual([1, 3])
  })

  it("selects the whole text of a cell the mouse brought to life as it clicks it, and its double-click puts the caret where it was pressed", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    fireEvent.pointerOver(items()[1], { pointerType: "mouse" })
    const box = items()[1]
    expect(box.readOnly).toBe(false)
    press(box, "mouse")
    // The press's own: the focus, and the caret where it landed.
    box.focus()
    box.setSelectionRange(2, 2)
    fireEvent.click(box, { detail: 1 })
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 6])
    // The second press: the caret goes back where the first put it, where a browser would select a word.
    press(box, "mouse")
    expect(fireEvent.mouseDown(box, { detail: 2 })).toBe(false)
    fireEvent.click(box, { detail: 2 })
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([2, 2])
  })

  it("selects the whole text of the cell the keys reached when it is clicked, as a sheet's click does", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const reached = items()[1]
    reached.focus()
    reached.select()
    fireEvent.pointerOver(reached, { pointerType: "mouse" })
    expect(items()[1]).toBe(reached)
    press(reached, "mouse")
    reached.setSelectionRange(2, 2)
    fireEvent.click(reached, { detail: 1 })
    const opened = items()[1]
    expect(document.activeElement).toBe(opened)
    expect(opened.readOnly).toBe(false)
    expect([opened.selectionStart, opened.selectionEnd]).toEqual([0, 6])
  })

  it("leaves the caret where a press put it in the cell being typed in, and that cell's double-click to the browser", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const box = live(items()[1])
    box.focus()
    fireEvent.change(box, { target: { value: "Line 1 and more" } })
    press(box, "mouse")
    box.setSelectionRange(3, 3)
    fireEvent.click(box, { detail: 1 })
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 3])
    press(box, "mouse")
    expect(fireEvent.mouseDown(box, { detail: 2 })).toBe(true)
  })

  it("leaves a finger's tap to the touch screen's own selection", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    live(items()[0]).focus()
    press(items()[1], "touch")
    const box = items()[1]
    expect(box.readOnly).toBe(false)
    box.focus()
    box.setSelectionRange(2, 2)
    fireEvent.click(box, { detail: 1 })
    expect([box.selectionStart, box.selectionEnd]).toEqual([2, 2])
  })

  // The mouse coming onto the cell the keys are on leaves it as it is: brought
  // to life, its box would be drawn anew, and the focus would go with the old one.
  it("leaves the cell the keys are on as it is when the mouse comes onto it", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    const resting = items()[2]
    resting.focus()
    fireEvent.pointerOver(resting)
    expect(document.activeElement).toBe(resting)
    expect(items()[2]).toBe(resting)
  })

  it("puts back what was saved on Escape", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const cell = live(screen.getAllByRole("textbox", { name: "Item" })[0]) as HTMLInputElement
    fireEvent.change(cell, { target: { value: "Typo" } })
    fireEvent.keyDown(cell, { key: "Escape" })
    expect(cell.value).toBe("Line 0")
    fireEvent.blur(cell)
    expect(patchRow).not.toHaveBeenCalled()
  })

  it("ticks a checkbox when it is clicked, before the save comes back, and unticks it if the save fails", async () => {
    let fail: (e: Error) => void = () => {}
    patchRow.mockImplementation(() => new Promise((_, reject) => (fail = reject)))
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const box = live(screen.getAllByRole("checkbox", { name: "Paid" })[1]) as HTMLInputElement
    fireEvent.click(box)
    expect(box.checked).toBe(true)
    expect(patchRow).toHaveBeenCalledWith("t", "r1", { paid: true })
    await act(async () => fail(new Error("refused")))
    expect(box.checked).toBe(false)
  })

  it("saves what was typed in a cell whose row leaves the page while it has the focus", () => {
    patchRow.mockResolvedValue({})
    const { rerender } = render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const cell = live(screen.getAllByRole("textbox", { name: "Item" })[2])
    cell.focus()
    fireEvent.change(cell, { target: { value: "Line 2, revised" } })
    // The row goes (filtered out, or scrolled out of the page) without a blur.
    rerender(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3).slice(0, 2)} canManage onChange={() => {}} />)
    expect(patchRow).toHaveBeenCalledWith("t", "r2", { item: "Line 2, revised" })
  })

  it("renders a row again only when its values change", () => {
    const rows = rowsOf(5)
    const { rerender } = render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} />)
    // The table comes back from the server: new objects, one value changed.
    const again = rows.map((r) => ({ ...r }))
    again[3] = { ...again[3], values: JSON.stringify({ item: "Changed", cost: 1, paid: true }) }
    parsed.mockClear()
    rerender(<DataTableGrid tableId="t" fields={fields} rows={again} canManage onChange={() => {}} />)
    expect(parsed.mock.calls.map((c) => c[0])).toEqual(["r3"])
  })
})

// TAB-BUG-1: a save sends its cell alone. A whole row sent from this reader's
// copy put back whatever another person had written in the row since.
describe("two quick edits to one row", () => {
  it("sends each cell alone, so neither save carries the other's copy of the row", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const item = live(screen.getAllByRole("textbox", { name: "Item" })[0])
    fireEvent.change(item, { target: { value: "Booth" } })
    await act(async () => fireEvent.blur(item))
    // The table has not come back yet when the second edit is saved.
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0])
    fireEvent.change(cost, { target: { value: "900" } })
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).toHaveBeenNthCalledWith(1, "t", "r0", { item: "Booth" })
    expect(patchRow).toHaveBeenNthCalledWith(2, "t", "r0", { cost: 900 })
  })

  it("sends a row's edits one after another, so the last one made is the one kept", async () => {
    let first: (v: unknown) => void = () => {}
    patchRow.mockImplementationOnce(() => new Promise((resolve) => (first = resolve))).mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const item = live(screen.getAllByRole("textbox", { name: "Item" })[0])
    fireEvent.change(item, { target: { value: "Booth" } })
    await act(async () => fireEvent.blur(item))
    fireEvent.change(item, { target: { value: "Stand" } })
    await act(async () => fireEvent.blur(item))
    // The second waits for the first to be answered.
    expect(patchRow).toHaveBeenCalledTimes(1)
    await act(async () => first({}))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { item: "Stand" })
  })
})

describe("ticking a box in the grid", () => {
  it("springs the box that was ticked, and not one that was ticked when the table opened", () => {
    patchRow.mockResolvedValue({})
    const rows = rowsOf(2)
    rows[0] = { ...rows[0], values: JSON.stringify({ item: "Line 0", cost: 1, paid: true }) }
    render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} />)
    const [already, second] = screen.getAllByRole("checkbox", { name: "Paid" }) as HTMLInputElement[]
    expect(already.className).not.toMatch(/animate-spring/)
    const box = live(second)
    fireEvent.click(box)
    expect(box.className).toMatch(/animate-spring/)
    fireEvent.animationEnd(box)
    expect(box.className).not.toMatch(/animate-spring/)
  })
})

describe("a grid with no rows to show", () => {
  it("says so under the column names, and keeps New row right below", () => {
    render(
      <DataTableGrid tableId="t" fields={fields} rows={[]} canManage onChange={() => {}} empty={<p>No rows yet</p>} />,
    )
    expect(screen.getByRole("columnheader", { name: /Item/ })).toBeTruthy()
    const note = screen.getByText("No rows yet")
    const add = screen.getByRole("button", { name: /New row/ })
    expect(note.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("shows nothing extra once there are rows", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} empty={<p>No rows yet</p>} />)
    expect(screen.queryByText("No rows yet")).toBeNull()
  })
})

describe("a grid's cells at rest", () => {
  const typed: TableField[] = [
    { id: "item", table_id: "t", name: "Item", type: "text", config: "{}", position: 0 },
    { id: "cost", table_id: "t", name: "Cost", type: "number", config: "{}", position: 1 },
    { id: "due", table_id: "t", name: "Due", type: "date", config: "{}", position: 2 },
    { id: "kind", table_id: "t", name: "Kind", type: "select", config: JSON.stringify({ options: [{ label: "Events", color: "berry" }, { label: "Support" }] }), position: 3 },
    { id: "tags", table_id: "t", name: "Tags", type: "multi_select", config: JSON.stringify({ options: [{ label: "Urgent", color: "sun" }] }), position: 4 },
  ]
  const one = (values: Record<string, unknown>): TableRow[] => [
    { id: "r0", table_id: "t", position: 0, created_at: "", updated_at: "", values: JSON.stringify({ item: "Booth", ...values }) },
  ]
  // The one date these tests write; neither reads it against today (app/testClock.test.ts counts a file's dates).
  const dueDate = "2026-10-07"

  it("writes a date as the app does, from a button that opens the task panel's calendar", () => {
    render(<DataTableGrid tableId="t" fields={typed} rows={one({ due: dueDate })} canManage onChange={() => {}} />)
    expect(document.querySelector('input[type="date"]')).toBeNull()
    const due = screen.getByRole("button", { name: /^Due:/ })
    expect(due.textContent).toMatch(/^7 Oct( 2026)?$/)
    fireEvent.click(due)
    expect(screen.getByRole("grid")).toBeTruthy()
  })

  // V-1368: one Enter on a cell at rest that is itself a button opens its
  // picker, the focus in it, with the mouse resting on the cell it clicked
  // before the keys walked on. That cell went to rest as this one came to
  // life, and a browser fires the pointer onto it again as it is drawn anew
  // under the mouse: it came back to life over the cell whose picker had just
  // opened (the picker's focus is in its popover, out of the rows, or nowhere
  // while its trigger is drawn anew), which went to rest and lost its picker.
  it.each([
    ["Kind", "listbox"],
    ["Tags", "listbox"],
    ["Due", "grid"],
  ] as const)("opens a %s cell at rest on one Enter, and keeps its picker open as the mouse rests on another cell", async (name, picker) => {
    render(<DataTableGrid tableId="t" fields={typed} rows={one({ due: dueDate, kind: "Events", tags: ["Urgent"] })} canManage onChange={() => {}} />)
    const item = () => screen.getByRole("textbox", { name: "Item" }) as HTMLInputElement
    fireEvent.pointerOver(item())
    expect(item().readOnly).toBe(false)
    const cell = () => screen.getByRole("button", { name: new RegExp(`^${name}:`) })
    expect(cell().hasAttribute("data-rest")).toBe(true)
    cell().focus()
    // A browser clicks a button on an Enter nothing took.
    const left = fireEvent.keyDown(cell(), { key: "Enter" })
    if (left) fireEvent.click(cell(), { detail: 0 })
    // The mouse's cell, drawn anew at rest under it.
    fireEvent.pointerOver(item())
    const shown = () => {
      const pane = document.getElementById(cell().getAttribute("aria-controls") ?? "")
      return { taken: !left, rest: cell().hasAttribute("data-rest"), picker: !!pane?.querySelector(`[role="${picker}"]`), focusInPicker: !!pane?.contains(document.activeElement) }
    }
    await waitFor(() => expect(shown()).toEqual({ taken: true, rest: false, picker: true, focusInPicker: true }))
    expect(item().readOnly).toBe(true)
  })

  // V-1368, a grouped grid (CR-532 F1): each open group's header draws its
  // Collapse toggle (aria-expanded) in a cell among the same rows, so a hold
  // read from any open control in the rows kept the mouse from bringing any
  // cell of a grouped grid to life, its groups open, a picker open or not.
  describe("in a grouped grid, its groups open", () => {
    const levels: GroupRule[] = [{ field: "kind", dir: "asc" }]
    const rows: TableRow[] = [
      { id: "r0", table_id: "t", position: 0, created_at: "", updated_at: "", values: JSON.stringify({ item: "Booth", kind: "Events" }) },
      { id: "r1", table_id: "t", position: 1, created_at: "", updated_at: "", values: JSON.stringify({ item: "Desk", kind: "Support" }) },
    ]
    const counts = [
      { key: ["Events"], count: 1, from: 0 },
      { key: ["Support"], count: 1, from: 1 },
    ]
    const grid = async () => {
      await act(() => GroupPart.warm())
      render(<DataTableGrid tableId="t" fields={typed} rows={rows} canManage onChange={() => {}} summary={{}} grouping={{ levels, counts, shut: [], onShut: vi.fn() }} />)
      await act(async () => {})
    }
    const item = () => screen.getAllByRole("textbox", { name: "Item" })[0] as HTMLInputElement
    const openGroups = () => document.querySelectorAll('tbody tr[data-group-header] [aria-expanded="true"]').length

    it("brings the cell under the mouse to life, no picker open", async () => {
      await grid()
      fireEvent.pointerOver(item())
      expect({ openGroups: openGroups(), live: !item().readOnly }).toEqual({ openGroups: 2, live: true })
    })

    it("keeps a Kind cell's picker open as the mouse rests on another cell", async () => {
      await grid()
      fireEvent.pointerOver(item())
      expect(item().readOnly).toBe(false)
      const kind = () => screen.getAllByRole("button", { name: /^Kind:/ })[0]
      kind().focus()
      // A browser clicks a button on an Enter nothing took.
      const left = fireEvent.keyDown(kind(), { key: "Enter" })
      if (left) fireEvent.click(kind(), { detail: 0 })
      // The mouse's cell, drawn anew at rest under it.
      fireEvent.pointerOver(item())
      const shown = () => {
        const pane = document.getElementById(kind().getAttribute("aria-controls") ?? "")
        return { openGroups: openGroups(), rest: kind().hasAttribute("data-rest"), picker: !!pane?.querySelector('[role="listbox"]'), focusInPicker: !!pane?.contains(document.activeElement) }
      }
      await waitFor(() => expect(shown()).toEqual({ openGroups: 2, rest: false, picker: true, focusInPicker: true }))
      expect(item().readOnly).toBe(true)
    })
  })

  // V-1368, a reader: a select's, a multi-select's or a date's cell is drawn
  // for a reader as plain text, not a button at rest (selectMarkup's and
  // dateMarkup's readOnly), so the grid leaves its Enter alone: nothing opens
  // and nothing is written, as before.
  it.each(["kind", "tags", "due"])("leaves a reader's Enter on the %s cell alone: no button at rest, no picker, no write", async (id) => {
    patchRow.mockClear()
    render(
      <TableEditProvider value={false}>
        <DataTableGrid tableId="t" fields={typed} rows={one({ due: dueDate, kind: "Events", tags: ["Urgent"] })} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    const td = document.querySelector<HTMLElement>(`tbody td[data-field="${id}"]`)
    const target = td?.querySelector<HTMLElement>("[data-cell]") ?? td
    expect(target).not.toBeNull()
    target!.focus()
    const left = fireEvent.keyDown(target!, { key: "Enter" })
    await new Promise((r) => setTimeout(r, 50))
    expect({
      atRest: !!td?.querySelector("button[data-rest]"),
      taken: !left,
      picker: !!document.querySelector('[role="listbox"], [aria-expanded="true"]'),
      written: patchRow.mock.calls.length,
    }).toEqual({ atRest: false, taken: false, picker: false, written: 0 })
  })

  it("groups a number at rest as the formula beside it does, and keeps the digits to type in", () => {
    render(<DataTableGrid tableId="t" fields={typed} rows={one({ cost: 1200 })} canManage onChange={() => {}} />)
    const cost = screen.getByRole("textbox", { name: "Cost" }) as HTMLInputElement
    expect(cost.value).toBe("1200")
    const shown = cost.parentElement?.querySelector("span[aria-hidden]")
    expect(shown?.textContent).toBe((1200).toLocaleString(undefined, { maximumFractionDigits: 6 }))
    expect(cost.className).toMatch(/text-transparent/)
    expect(cost.className).toMatch(/focus:text-foreground/)
    expect(groupedNumber("6.5")).toBe((6.5).toLocaleString(undefined, { maximumFractionDigits: 6 }))
    expect(groupedNumber("12 boxes")).toBeNull()
  })

  // A table's first select is tinted until it says otherwise (optionChip
  // tintedFields): switched off, it is the neutral chip and dot.
  it("draws a chosen option as a neutral chip with a dot in its hue in a column switched off, the way a guest sees it", () => {
    const off = typed.map((f) => (f.id === "kind" ? { ...f, config: JSON.stringify({ ...JSON.parse(f.config), tinted: false }) } : f))
    render(<DataTableGrid tableId="t" fields={off} rows={one({ kind: "Events", tags: ["Urgent"] })} canManage onChange={() => {}} />)
    const chips = [...document.querySelectorAll("[data-option-chip]")] as HTMLElement[]
    const events = chips.find((c) => c.textContent === "Events")!
    for (const cls of optionColorClass("berry").split(" ")) expect(events.className).toContain(cls)
    expect(events.className).toContain("bg-hover")
    expect(events.querySelector("[data-chip-dot]")?.getAttribute("class")).toContain("hue-berry")
  })

  it("tints a table's first select by default, the column a board groups by, and not a multi-select", () => {
    render(<DataTableGrid tableId="t" fields={typed} rows={one({ kind: "Events", tags: ["Urgent"] })} canManage onChange={() => {}} />)
    const chips = [...document.querySelectorAll("[data-option-chip]")] as HTMLElement[]
    for (const cls of optionColorClass("berry", true).split(" ")) expect(chips.find((c) => c.textContent === "Events")!.className).toContain(cls)
    expect(chips.find((c) => c.textContent === "Urgent")!.className).not.toContain("bg-hue-tint")
  })

  it("tints a column's chips when the column opts in", () => {
    const tinted = typed.map((f) => (f.id === "kind" ? { ...f, config: JSON.stringify({ ...JSON.parse(f.config), tinted: true }) } : f))
    render(<DataTableGrid tableId="t" fields={tinted} rows={one({ kind: "Events", tags: ["Urgent"] })} canManage onChange={() => {}} />)
    const chips = [...document.querySelectorAll("[data-option-chip]")] as HTMLElement[]
    const events = chips.find((c) => c.textContent === "Events")!
    const urgent = chips.find((c) => c.textContent === "Urgent")!
    for (const cls of optionColorClass("berry", true).split(" ")) expect(events.className).toContain(cls)
    expect(urgent.className).not.toContain("bg-hue-tint")
  })

  // V-1152 (CODE-REVIEWER-498 F1): a date, a select and a multi-select at
  // rest are buttons (their cell kind is "button") with no chips to go into,
  // so Enter never goes down a row from one, with a row below or not. It is
  // a click on the button (V-1368): the cell comes to life, and its calendar
  // or its picker opens on one Enter, the focus in it.
  it("takes Enter on a date, a select or a multi-select at rest as its button's click, opening its picker, never going down a row", () => {
    const two = [...one({ due: dueDate, kind: "Events", tags: ["Urgent"] }), { ...one({})[0], id: "r1", position: 1 }]
    render(<DataTableGrid tableId="t" fields={typed} rows={two} canManage onChange={() => {}} />)
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-cell="${id}"]`)!
    for (const id of ["0:2", "0:3", "0:4"]) {
      at(id).focus()
      expect(at(id).hasAttribute("data-rest")).toBe(true)
      const went = fireEvent.keyDown(at(id), { key: "Enter" })
      const pane = document.getElementById(at(id).getAttribute("aria-controls") ?? "")
      const focus = pane?.contains(document.activeElement) ? "its picker" : document.activeElement?.closest("[data-cell]")?.getAttribute("data-cell")
      expect({ id, went, rest: at(id).hasAttribute("data-rest"), open: at(id).getAttribute("aria-expanded"), focus }).toEqual({ id, went: false, rest: false, open: "true", focus: "its picker" })
    }
  })
})

describe("the grid on the v3 sheet", () => {
  it("has one active-cell ring that moves to the focused cell", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    const rings = document.querySelectorAll("[data-cell-ring]")
    expect(rings).toHaveLength(1)
    expect(rings[0].getAttribute("data-on")).toBe("false")
    fireEvent.focus(screen.getAllByRole("textbox", { name: "Item" })[1])
    expect(rings[0].getAttribute("data-on")).toBe("true")
    expect((rings[0] as HTMLElement).style.transform).toMatch(/^translate\(/)
  })

  // Someone's face, clicked (tables A7): the grid goes to the cell they're
  // on and selects it, its box shut, so two people never type in one cell
  // by a jump. Enter opens the box; the arrows move on.
  it("selects the cell asked for, shut, and opens it on Enter", () => {
    const onFocused = vi.fn()
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} focusRow="r2" selectField="cost" onFocused={onFocused} />)
    const box = () => screen.getAllByRole("textbox", { name: "Cost" })[2] as HTMLInputElement
    const cell = () => box().closest<HTMLElement>("[data-cell-box]")!
    expect(document.activeElement).toBe(cell())
    expect(onFocused).toHaveBeenCalledTimes(1)
    // Enter brings the cell to life and opens its box.
    fireEvent.keyDown(cell(), { key: "Enter" })
    expect(document.activeElement).toBe(box())
    expect(box().readOnly).toBe(false)
    // From a selected cell the arrows move on, as from a box at rest.
    act(() => cell().focus())
    fireEvent.keyDown(cell(), { key: "ArrowUp" })
    expect(document.activeElement).toBe(screen.getAllByRole("textbox", { name: "Cost" })[1])
  })

  it("freezes up to three leading columns as the reader keeps them, each past the ones before it; a phone keeps one (G2b)", () => {
    const widths = { item: 200, cost: 120, paid: 100 }
    const { rerender } = render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} widths={widths} frozen={2} />)
    const td = (el: HTMLElement) => el.closest("td")!
    const item = () => td(screen.getAllByRole("textbox", { name: "Item" })[0])
    const cost = () => td(screen.getAllByRole("textbox", { name: "Cost" })[0])
    const paid = () => td(screen.getAllByRole("checkbox", { name: "Paid" })[0])
    expect([item(), cost(), paid()].map((c) => c.getAttribute("data-frozen"))).toEqual(["0", "1", null])
    // The shadow falls past the last frozen column alone, header and cells.
    expect([item(), cost(), paid()].map((c) => c.hasAttribute("data-frozen-edge"))).toEqual([false, true, false])
    const heads = [...document.querySelectorAll("thead th[data-frozen]")]
    expect(heads.map((h) => h.getAttribute("data-frozen"))).toEqual(["0", "1"])
    expect(document.querySelector("thead th[data-frozen-edge]")?.textContent).toContain("Cost")
    // The second sticks past the first's width; a cell brought into view stops past both.
    const grid = document.querySelector<HTMLElement>("[data-table-grid]")!
    expect(grid.style.getPropertyValue("--frozen-1")).toBe("200px")
    expect(grid.style.getPropertyValue("--scroll-lead")).toBe("calc(var(--grid-gutter) + 320px)")

    rerender(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} widths={widths} frozen={3} />)
    expect([item(), cost(), paid()].map((c) => c.getAttribute("data-frozen"))).toEqual(["0", "1", "2"])
    expect(grid.style.getPropertyValue("--frozen-2")).toBe("320px")

    rerender(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} widths={widths} frozen={3} compact />)
    expect([item(), cost(), paid()].map((c) => c.getAttribute("data-frozen"))).toEqual(["0", null, null])
    expect(item().hasAttribute("data-frozen-edge")).toBe(true)
  })

  it("leaves a cell under the frozen column where it is when a control in it takes the focus, so a press's click lands on what was pressed; the keys' focus and the cell itself come out (V-1072, CR-357)", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const scroller = document.querySelector<HTMLElement>("[data-table-grid]")!
    let left = 40
    Object.defineProperty(scroller, "scrollLeft", { configurable: true, get: () => left, set: (v: number) => (left = v) })
    // The frozen column ends at 200; a cell scrolled 40 along starts 17 under it.
    const rect = HTMLElement.prototype.getBoundingClientRect
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.matches("thead th[data-frozen-edge]")) return { left: 0, right: 200 } as DOMRect
      if (this.tagName === "TD" && !this.hasAttribute("data-frozen")) return { left: 223 - left, right: 343 - left } as DOMRect
      return rect.call(this)
    })
    const box = screen.getAllByRole("textbox", { name: "Cost" })[0]
    // A control in the cell (a chip's name or x, a files cell's "+2"), focused
    // by its press (no focus ring; jsdom matches :focus-visible on every focus):
    // moved before the release, the click would land on neither.
    const control = box.closest("td")!.appendChild(document.createElement("button"))
    const matches = control.matches.bind(control)
    let ring = false
    // Of the grid's test (a cell, not a button or link, or a ring) only the ring can hold for it.
    control.matches = (s: string) => (s.includes(":focus-visible") ? ring : matches(s))
    act(() => control.focus())
    expect(document.activeElement).toBe(control)
    expect(left).toBe(40)
    // Focused by the keys (its ring shows), it comes out beside it (CR-357).
    act(() => control.blur())
    ring = true
    act(() => control.focus())
    expect(left).toBe(23)
    // The cell itself (a tap on the part that shows, or the keys): out beside it.
    left = 40
    act(() => box.focus())
    expect(left).toBe(23)
    control.remove()
    spy.mockRestore()
  })

  it("freezes the primary column and ticks boxes in moss, never the brand", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const item = screen.getAllByRole("textbox", { name: "Item" })[0]
    expect(item.closest("td")?.hasAttribute("data-frozen")).toBe(true)
    expect(screen.getAllByRole("textbox", { name: "Cost" })[0].closest("td")?.hasAttribute("data-frozen")).toBe(false)
    const box = screen.getAllByRole("checkbox", { name: "Paid" })[0]
    expect(box.className).toContain("v3-check")
    expect(box.className).not.toMatch(/accent-|primary/)
  })

  it("selects rows from the gutter and offers a bulk bar", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    expect(screen.queryByRole("toolbar", { name: "Selected rows" })).toBeNull()
    fireEvent.click(screen.getByRole("checkbox", { name: "Select row 2" }))
    expect(screen.getByRole("toolbar", { name: "Selected rows" }).textContent).toContain("1 row")
  })

  it("the bulk bar's Duplicate copies the rows selected in one request, from the bar's own chunk", async () => {
    const sent = vi.fn().mockResolvedValue({ change_set: "c1", created: [], updated: [], deleted: [] })
    batch.rows = sent
    try {
      const onChange = vi.fn()
      render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={onChange} />)
      fireEvent.click(screen.getByRole("checkbox", { name: "Select row 2" }))
      const bar = screen.getByRole("toolbar", { name: "Selected rows" })
      await act(async () => fireEvent.click(within(bar).getByRole("button", { name: "Duplicate" })))
      expect(sent).toHaveBeenCalledTimes(1)
      expect(sent).toHaveBeenCalledWith("t", { create: [{ values: { item: "Line 1", cost: 101, paid: false } }] })
      expect(onChange).toHaveBeenCalled()
      expect(screen.queryByRole("toolbar", { name: "Selected rows" })).toBeNull()
    } finally {
      batch.rows = null
    }
  })

  it("sums numbers and counts ticks in the summary bar", () => {
    const rows = rowsOf(3)
    rows[0] = { ...rows[0], values: JSON.stringify({ item: "a", cost: 100, paid: true }) }
    render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} summary={{}} onSummary={() => {}} />)
    const bar = document.querySelector("[data-summary-bar]") as HTMLElement
    expect(bar.textContent).toContain("Sum")
    expect(bar.textContent).toContain(`${(100 + 101 + 102).toLocaleString()}`)
    expect(bar.textContent).toContain("1 of 3")
  })

  it("writes a formula's error as #ERROR, with the reason for assistive tech", () => {
    const f: TableField[] = [
      fields[0],
      { id: "bad", table_id: "t", name: "Bad", type: "formula", config: JSON.stringify({ formula: "{Gone}", result: "number" }), position: 1 },
    ]
    const r: TableRow[] = [{ id: "r0", table_id: "t", position: 0, created_at: "", updated_at: "", values: JSON.stringify({ item: "a", bad: { error: "No field called Gone" } }) }]
    render(<DataTableGrid tableId="t" fields={f} rows={r} canManage onChange={() => {}} />)
    expect(screen.getByText("#ERROR")).toBeTruthy()
    expect(screen.getByText("No field called Gone").className).toContain("sr-only")
  })

  // A broken rollup's card, and the pointer that comes to its cell and goes.
  const brokenRollup = () => {
    const why = "A rollup can't add up rollups that add each other up"
    const f: TableField[] = [
      fields[0],
      { id: "sum", table_id: "t", name: "Sum", type: "rollup", config: JSON.stringify({ relation: "vendor", field: "vspend", aggregate: "sum", result: "number" }), position: 1 },
    ]
    const r: TableRow[] = [{ id: "r0", table_id: "t", position: 0, created_at: "", updated_at: "", values: JSON.stringify({ item: "a", sum: { error: why } }) }]
    render(<DataTableGrid tableId="t" fields={f} rows={r} canManage onChange={() => {}} />)
    // Found afresh each time: the first opening draws the cell again, inside its popover.
    const face = () => screen.getByText("#ERROR").parentElement as HTMLElement
    const pointer = (type: "pointerover" | "pointerout", pointerType: "mouse" | "touch") => {
      const e = new MouseEvent(type, { bubbles: true, relatedTarget: null })
      Object.defineProperty(e, "pointerType", { value: pointerType })
      face().dispatchEvent(e)
    }
    return { why, face, pointer }
  }

  // A tap ends with the finger leaving (pointerup, then pointerout and
  // pointerleave), and that leave shut the card 160 ms after the tap opened
  // it, so on a phone its "Edit rollup" could never be pressed.
  it("keeps a broken cell's card up after a finger's tap, which ends with the finger leaving", () => {
    vi.useFakeTimers()
    const { why, face, pointer } = brokenRollup()
    act(() => {
      pointer("pointerover", "touch")
      pointer("pointerout", "touch")
      face().focus()
    })
    act(() => vi.advanceTimersByTime(1000))
    const card = screen.getByRole("note")
    expect(card.textContent).toContain(why)
    expect(within(card).getByRole("button", { name: "Edit rollup" })).toBeTruthy()
  })

  it("still opens a broken cell's card while a mouse rests on it, and puts it away when the mouse leaves", () => {
    vi.useFakeTimers()
    const { why, pointer } = brokenRollup()
    act(() => pointer("pointerover", "mouse"))
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.getByRole("note").textContent).toContain(why)
    act(() => pointer("pointerout", "mouse"))
    act(() => vi.advanceTimersByTime(1000))
    expect(screen.queryByRole("note")).toBeNull()
  })

  // On a phone the card is a sheet, and a sheet's actions stand pinned at its
  // foot (app/overlay.css): its words are the body, its button the footer.
  it("lays a broken cell's card out as every overlay is: its words in the body, its button in the footer", () => {
    const { why, face } = brokenRollup()
    act(() => face().focus())
    const card = screen.getByRole("note")
    expect(card.querySelector("[data-overlay-body]")?.textContent).toContain(why)
    expect(card.querySelector("[data-overlay-footer] button")?.textContent).toBe("Edit rollup")
  })
})


// TAB-BUG-8: a number cell saved what it couldn't read as nothing, wiping the
// cell ("€12", "12 kg", "TBD"), and read "1,5" as 15.
describe("typing into a number cell", () => {
  it("refuses what isn't a number: nothing is saved, the cell says so, and Escape puts the number back", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    fireEvent.change(cost, { target: { value: "12 kg" } })
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).not.toHaveBeenCalled()
    expect(cost.getAttribute("aria-invalid")).toBe("true")
    expect(cost.parentElement?.getAttribute("title")).toBe("Not a number")
    fireEvent.keyDown(cost, { key: "Escape" })
    expect(cost.value).toBe("100")
    expect(cost.getAttribute("aria-invalid")).toBeNull()
  })

  it("reads a currency sign and digit groups", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0])
    fireEvent.change(cost, { target: { value: "€1,200" } })
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).toHaveBeenCalledWith("t", "r0", { cost: 1200 })
  })
})

// A4's should-fix (DB-29, 29 Oct): on a phone a row's selection bar floats
// over the rows, 8 px over the summary bar, and the last row couldn't scroll
// clear of it. While rows are selected over a summary bar, the rows end with
// room for the bar (its height, table.css); a computer's CSS hides it.
describe("rows selected over a summary bar", () => {
  it("end the rows with room for the selection bar, until none is selected", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} />)
    expect(document.querySelector("[data-float-room]")).toBeNull()
    fireEvent.click(screen.getByRole("checkbox", { name: "Select row 1" }))
    expect(document.querySelector("tbody > tr:last-child[data-float-room]"), "the rows' last").toBeTruthy()
    expect(document.querySelector("[data-float-over-sums] [data-selection-float]")).toBeTruthy()
    fireEvent.click(screen.getByRole("checkbox", { name: "Select row 1" }))
    expect(document.querySelector("[data-float-room]")).toBeNull()
  })

  it("leave no room without a summary bar, where the bar floats on the New row line", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} />)
    fireEvent.click(screen.getByRole("checkbox", { name: "Select row 1" }))
    expect(document.querySelector("[data-selection-float]")).toBeTruthy()
    expect(document.querySelector("[data-float-room]")).toBeNull()
    expect(document.querySelector("[data-float-over-sums]")).toBeNull()
  })
})

// The W0 audit (39213924's row): a 1,200-row budget's summary bar summed its
// first 500 rows, unmarked.
describe("a summary of the rows loaded alone", () => {
  it("says it's of those rows", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} loaded={500} />)
    expect(screen.getByRole("button", { name: /^Cost summary: Sum of 500 loaded/ })).toBeTruthy()
    cleanup()
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} />)
    expect(screen.getByRole("button", { name: /^Cost summary: Sum 303/ })).toBeTruthy()
  })

  it("says the whole view's once the server has summed every row the view keeps", () => {
    const served = { "field:cost": { sum: 125000 }, "field:paid": { checked: 40, count: 1200 } }
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} loaded={500} served={served} />)
    expect(screen.getByRole("button", { name: "Cost summary: Sum 125,000" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Paid summary: Checked 40 of 1200" })).toBeTruthy()
  })

  // DB-22: a view read in windows showed its loaded rows' partial sum, which
  // jumped to the whole as the server answered.
  it("says \"Sum …\" while the server's sums of a view read in windows are on their way, never the loaded rows' partial", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} loaded={500} served={null} />)
    expect(screen.getByRole("button", { name: "Cost summary: Sum …" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Paid summary: Checked …" })).toBeTruthy()
  })

  it("says a column is of the rows loaded until the server has summed it the reader's way", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} summary={{ cost: "average" }} onSummary={() => {}} loaded={500} served={{ "field:cost": { sum: 125000 } }} />)
    expect(screen.getByRole("button", { name: /^Cost summary: Average of 500 loaded 101/ })).toBeTruthy()
  })
})

// A column's save sent the page copy's position, name and config: a stale
// tab's rename put back a column someone had moved meanwhile.
// airtable-03 (main's call, 29 Oct): in a view read in windows a formula's or
// a rollup's summary is the server's alone, over every row the reader may
// see; never its loaded rows' partial, which a stored field's falls back to.
describe("a formula's summary in a view read in windows", () => {
  const withCalc: TableField[] = [...fields, { id: "calc", table_id: "t", name: "Calc", type: "formula", config: JSON.stringify({ formula: "{Cost} * 2", result: "number" }), position: 3 }]
  const why = "This table has too many rows to work out a formula or a rollup over all of them yet"
  const grid = (served: QuerySummaries | null | undefined, more: { windowed?: boolean; refusedSums?: { why: string; fields: string[] }; sumsOut?: string } = {}) =>
    render(<DataTableGrid tableId="t" fields={withCalc} rows={rowsOf(3)} canManage onChange={() => {}} summary={{}} onSummary={() => {}} loaded={500} served={served} windowed={more.windowed ?? true} refusedSums={more.refusedSums} sumsOut={more.sumsOut} />)

  it("says \"Sum …\" until the server's comes, then the server's over every row, and never its loaded rows' partial", () => {
    grid({ "field:cost": { sum: 125000 } })
    expect(screen.getByRole("button", { name: "Calc summary: Sum …" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Cost summary: Sum 125,000" })).toBeTruthy()
    cleanup()
    grid({ "field:cost": { sum: 125000 }, "field:calc": { sum: 250000 } })
    expect(screen.getByRole("button", { name: "Calc summary: Sum 250,000" })).toBeTruthy()
    cleanup()
    // The view's read failed, or its sums were left out: a stored field's falls back to its loaded rows', a formula's waits.
    grid(undefined)
    expect(screen.getByRole("button", { name: /^Cost summary: Sum of 500 loaded/ })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Calc summary: Sum …" })).toBeTruthy()
  })

  it("says why in the server's words when the server won't work it out", () => {
    grid({ "field:cost": { sum: 125000 } }, { refusedSums: { why, fields: ["field:calc"] } })
    const calc = screen.getByRole("button", { name: `Calc summary: Sum –. ${why}` })
    expect(calc.getAttribute("data-tip")).toBe(why)
    expect(calc.textContent).not.toMatch(/loaded/)
  })

  // V-118: once the server's last re-ask left the sums out too, the bar said
  // "Sum …" for good. A formula's says why; a stored field's is its loaded
  // rows', as when its sums are left out; one the server refused keeps its words.
  it("says why, never \"Sum …\" for good, once the last re-ask left the sums out", () => {
    const out = "The rows take too long to add up right now: filter the view to fewer rows."
    grid(undefined, { sumsOut: out })
    const calc = screen.getByRole("button", { name: `Calc summary: Sum –. ${out}` })
    expect(calc.getAttribute("data-tip")).toBe(out)
    expect(screen.getByRole("button", { name: /^Cost summary: Sum of 500 loaded/ })).toBeTruthy()
    cleanup()
    grid(undefined, { sumsOut: out, refusedSums: { why, fields: ["field:calc"] } })
    expect(screen.getByRole("button", { name: `Calc summary: Sum –. ${why}` })).toBeTruthy()
  })

  it("keeps its loaded rows' partial in a view read in the browser, as a stored field's", () => {
    grid(undefined, { windowed: false })
    expect(screen.getByRole("button", { name: /^Calc summary: Sum of 500 loaded/ })).toBeTruthy()
  })

  // CR-92 M2: a summary its kind no longer offers (a sum kept on a formula
  // edited to give text) is never asked of the server, so it never waits
  // for the server's: it is the loaded rows', as a stored field's.
  it("never waits for a summary the server isn't asked for, as a sum kept on a formula that now gives text", () => {
    const toText = withCalc.map((f) => (f.id === "calc" ? { ...f, config: JSON.stringify({ formula: "{Cost} & \" USD\"", result: "text" }) } : f))
    render(<DataTableGrid tableId="t" fields={toText} rows={rowsOf(3)} canManage onChange={() => {}} summary={{ calc: "sum" }} onSummary={() => {}} loaded={500} served={{ "field:cost": { sum: 125000 } }} windowed />)
    expect(screen.queryByRole("button", { name: /^Calc summary: Sum …/ })).toBeNull()
    expect(screen.getByRole("button", { name: /^Calc summary: Sum of 500 loaded/ })).toBeTruthy()
  })
})

describe("a column's save", () => {
  it("sends its name alone: it renames the column where it is now, as it is now", async () => {
    updateField.mockResolvedValue(undefined)
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(1)} canManage onChange={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: /^Cost, Number column/ }))
    const name = screen.getByRole("textbox", { name: "Column name" })
    fireEvent.change(name, { target: { value: "Price" } })
    await act(async () => fireEvent.blur(name))
    // From the columns' own chunk (columnOps), a moment later.
    await vi.waitFor(() => expect(updateField).toHaveBeenCalledTimes(1))
    expect(updateField.mock.calls[0][2]).toEqual({ name: "Price" })
  })
})

// TAB-BUG-15 for checkboxes: every other cell took a click anywhere in it,
// and a checkbox only one on its 16 px box.
describe("a checkbox cell", () => {
  it("ticks on a click anywhere in the cell, and saves it", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(1)} canManage onChange={() => {}} />)
    // A press anywhere in the cell brings it to life, as a finger's does.
    press(screen.getByRole("checkbox", { name: "Paid" }).closest("td")!.firstElementChild!, "touch")
    const box = screen.getByRole("checkbox", { name: "Paid" }) as HTMLInputElement
    const cell = box.closest("td")!.firstElementChild as HTMLElement
    expect(cell).not.toBe(box)
    await act(async () => fireEvent.click(cell))
    expect(box.checked).toBe(true)
    expect(patchRow).toHaveBeenCalledWith("t", "r0", { paid: true })
  })
})

// TAB-BUG-7: a text cell was an input, which drops line breaks: a value with
// lines showed them run together, and the first edit saved it that way.
describe("a text cell's lines", () => {
  const withText = (texts: string[]): TableRow[] =>
    texts.map((item, i) => ({ id: `r${i}`, table_id: "t", position: i, created_at: "", updated_at: "", values: JSON.stringify({ item, cost: i, paid: false }) }))

  it("keeps its line breaks through the focus, typing and a save", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={withText(["Para one\n\nPara two"])} canManage onChange={() => {}} />)
    const cell = live(screen.getByRole("textbox", { name: "Item" })) as HTMLTextAreaElement
    expect(cell.value).toBe("Para one\n\nPara two")
    cell.focus()
    fireEvent.change(cell, { target: { value: "Para one\n\nPara two (edited)" } })
    await act(async () => fireEvent.blur(cell))
    expect(patchRow).toHaveBeenCalledWith("t", "r0", { item: "Para one\n\nPara two (edited)" })
  })

  it("adds a line on Shift+Enter and on Alt+Enter, staying put, and saves on Enter", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={withText(["Above", "Notes"])} canManage onChange={() => {}} />)
    const cell = live(screen.getAllByRole("textbox", { name: "Item" })[1]) as HTMLTextAreaElement
    cell.focus()
    cell.setSelectionRange(5, 5)
    fireEvent.keyDown(cell, { key: "Enter", shiftKey: true })
    expect(cell.value).toBe("Notes\n")
    expect(document.activeElement).toBe(cell)
    fireEvent.keyDown(cell, { key: "Enter", altKey: true })
    expect(cell.value).toBe("Notes\n\n")
    // The last row: Enter saves where it is.
    await act(async () => fireEvent.keyDown(cell, { key: "Enter" }))
    expect(document.activeElement).not.toBe(cell)
    expect(patchRow).toHaveBeenCalledWith("t", "r1", { item: "Notes\n\n" })
  })

  // Safari confirms an input method's word (Japanese, Chinese) with an Enter
  // whose keyCode is 229 and isComposing false: it saved the cell mid-word.
  it("leaves an input method's Enter to it: the cell neither saves nor moves", async () => {
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={fields} rows={withText(["Above", "Notes", "Below"])} canManage onChange={() => {}} />)
    const cell = live(screen.getAllByRole("textbox", { name: "Item" })[1]) as HTMLTextAreaElement
    cell.focus()
    fireEvent.change(cell, { target: { value: "Notes にほんご" } })
    await act(async () => fireEvent.keyDown(cell, { key: "Enter", keyCode: 229 }))
    expect(document.activeElement).toBe(cell)
    expect(patchRow).not.toHaveBeenCalled()
    // An input cell's Enter goes to the grid's keys, which leave it too.
    const cost = screen.getAllByRole("textbox", { name: "Cost" })[1]
    cost.focus()
    await act(async () => fireEvent.keyDown(cost, { key: "Enter", keyCode: 229 }))
    expect(document.activeElement).toBe(cost)
  })

  it("moves up and down through its lines before it moves a row", () => {
    render(<DataTableGrid tableId="t" fields={fields} rows={withText(["Above", "One\nTwo", "Below"])} canManage onChange={() => {}} />)
    const [above, resting] = screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    // In use: a box at rest has no caret to move through its lines.
    const cell = live(resting)
    cell.focus()
    cell.setSelectionRange(5, 5)
    fireEvent.keyDown(cell, { key: "ArrowUp" })
    expect(document.activeElement).toBe(cell)
    cell.setSelectionRange(1, 1)
    fireEvent.keyDown(cell, { key: "ArrowUp" })
    expect(document.activeElement).toBe(above)
  })

  it("edits a URL holding a line break whole, saying Edit in full, rather than in an input that drops it", () => {
    const withUrl: TableField[] = [fields[0], { id: "site", table_id: "t", name: "Site", type: "url", config: "{}", position: 1 }]
    const rows: TableRow[] = [{ id: "r0", table_id: "t", position: 0, created_at: "", updated_at: "", values: JSON.stringify({ item: "a", site: "https://a.example\nhttps://b.example" }) }]
    render(<DataTableGrid tableId="t" fields={withUrl} rows={rows} canManage onChange={() => {}} />)
    const site = screen.getByRole("textbox", { name: "Site" }) as HTMLTextAreaElement
    expect(site.tagName).toBe("TEXTAREA")
    expect(site.value).toBe("https://a.example\nhttps://b.example")
    expect(site.parentElement?.textContent).toContain("Edit in full")
  })

  // DB-25 (28 Oct): a URL cell that doesn't link read in a link's colour, and underlined under the pointer.
  it("draws a URL cell as a link only when it links: another kind of address is ink, with its invalid mark", () => {
    const withUrl: TableField[] = [fields[0], { id: "site", table_id: "t", name: "Site", type: "url", config: "{}", position: 1 }]
    const at = (i: number, site: string): TableRow => ({ id: `r${i}`, table_id: "t", position: i, created_at: "", updated_at: "", values: JSON.stringify({ item: `v${i}`, site }) })
    render(<DataTableGrid tableId="t" fields={withUrl} rows={[at(0, "example.com/board"), at(1, "mailto:team@example.com")]} canManage onChange={() => {}} />)
    expect(screen.getByText("example.com").className).toMatch(/text-brand-text.*group-hover\/cell:underline/)
    const mail = screen.getByText("mailto:team@example.com")
    expect(mail.className).not.toMatch(/text-brand-text|underline/)
    expect(mail.closest("[data-cell-box]")?.className).toContain("ring-destructive")
  })
})

// A row people are talking about carries a mark, and its open button says how
// many comments its open threads hold (tables A8).
describe("a row with comments in the grid", () => {
  it("is marked, and its open button counts its comments", () => {
    const rows = rowsOf(2)
    rows[1] = { ...rows[1], comments: 3 }
    render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} onOpenRow={() => {}} />)
    expect(document.querySelectorAll("[data-row-comments]")).toHaveLength(1)
    expect(document.querySelector('[data-row-comments="3"]')?.getAttribute("title")).toBe("3 comments")
    expect(screen.getByRole("button", { name: "Open row 2, 3 comments" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Open row 1" })).toBeTruthy()
  })
})

// A cell people are talking about carries a mark in its corner, as Sheets
// marks one (gsheets-collab-02), from the same one read per page that counts
// the row's: only the cells with open comments, and never the row's own.
describe("a cell with comments in the grid", () => {
  it("is marked in its corner, and says how many comments it holds", () => {
    const rows = rowsOf(2)
    const field = fields[0].id
    rows[1] = { ...rows[1], comments: 3, cell_comments: { [field]: 2 } }
    render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} onOpenRow={() => {}} />)
    const marked = document.querySelectorAll("td[data-comments]")
    expect(marked).toHaveLength(1)
    expect(marked[0].getAttribute("data-field")).toBe(field)
    expect(marked[0].getAttribute("data-comments")).toBe("2")
    // The count is the cell's own title, where a hover and a screen reader
    // get it; the mark is drawn alone, takes no press and says nothing.
    expect(marked[0].getAttribute("title")).toBe("2 comments")
    const mark = marked[0].querySelector("[data-cell-comments]")
    expect(mark?.getAttribute("aria-hidden")).toBe("true")
    expect(mark?.hasAttribute("title")).toBe(false)
  })
})

// A row with a page of its own carries a page mark, and its open button says
// so (tables T2, rows as pages).
describe("a row with a page in the grid", () => {
  it("is marked, and its open button says it has a page", () => {
    const rows = rowsOf(3)
    rows[0] = { ...rows[0], page: "d1" }
    rows[2] = { ...rows[2], page: "d2", comments: 1 }
    render(<DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} onOpenRow={() => {}} />)
    expect(document.querySelectorAll("[data-row-page]")).toHaveLength(2)
    expect(screen.getByRole("button", { name: "Open row 1, which has a page" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Open row 2" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Open row 3, 1 comment, which has a page" })).toBeTruthy()
  })
})

// REGRESSION-HUNT-1 (26 Oct): a cell left for another is drawn at rest again,
// from the row's copy, so what was typed showed the old value until the save
// answered: Cost 1200 typed as 1207 read 1200 for the whole 2.6 s save.
describe("a cell left while its save is on its way", () => {
  const costBox = () => screen.getAllByRole("textbox", { name: "Cost" })[0] as HTMLInputElement
  async function typeAndLeave() {
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const cost = live(costBox())
    fireEvent.change(cost, { target: { value: "1207" } })
    await act(async () => fireEvent.blur(cost))
    // Another cell comes to life, and this one is drawn at rest again.
    live(screen.getAllByRole("textbox", { name: "Item" })[1])
    expect(costBox().closest("td")!.querySelector("[data-rest]")).not.toBeNull()
  }

  it("shows what was typed at once, as saving, until the save answers", async () => {
    let answer: (v: unknown) => void = () => {}
    patchRow.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    await typeAndLeave()
    expect(costBox().value).toBe("1207")
    expect(costBox().closest("td")!.getAttribute("aria-busy")).toBe("true")
    await act(async () => answer({}))
    expect(costBox().value).toBe("1207")
    expect(costBox().closest("td")!.hasAttribute("aria-busy")).toBe(false)
  })

  it("goes back to what was saved when the save fails", async () => {
    let fail: (e: Error) => void = () => {}
    patchRow.mockImplementation(() => new Promise((_, reject) => (fail = reject)))
    await typeAndLeave()
    expect(costBox().value).toBe("1207")
    await act(async () => fail(new Error("refused")))
    expect(costBox().value).toBe("100")
    expect(costBox().closest("td")!.hasAttribute("aria-busy")).toBe(false)
  })
})

// airtable-04 (AV-6, AV-7): Space on a selected cell expands its row's record,
// the grid naming the cell it came from (the page puts the focus back there as
// Escape closes it). Shift+Space still selects the row, as in a spreadsheet, a
// box being typed in types its space, and a checkbox keeps Space for its tick.
// ⌘; (Ctrl+; off a Mac) sets a date cell to today, through the cell's own save.
describe("a selected cell's keys (airtable-04)", () => {
  it("Space expands the row's record from a cell at rest, never from a box in use or a checkbox", () => {
    const opened = vi.fn()
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} onOpenRow={opened} />)
    const items = () => screen.getAllByRole("textbox", { name: "Item" }) as HTMLTextAreaElement[]
    items()[1].focus()
    fireEvent.keyDown(items()[1], { key: " " })
    expect(opened).toHaveBeenCalledTimes(1)
    expect(opened).toHaveBeenCalledWith("r1", { field: "item" })
    // The cell stays as it was: the space never reached it.
    expect(items()[1].value).toBe("Line 1")
    fireEvent.keyDown(items()[1], { key: " ", shiftKey: true })
    expect(opened).toHaveBeenCalledTimes(1)
    expect(document.querySelector('tbody tr[data-row="r1"]')?.getAttribute("aria-selected")).toBe("true")
    const box = live(items()[2])
    box.focus()
    fireEvent.keyDown(box, { key: " " })
    expect(opened).toHaveBeenCalledTimes(1)
    const paid = screen.getAllByRole("checkbox", { name: "Paid" })[0]
    paid.focus()
    fireEvent.keyDown(paid, { key: " " })
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it("Escape in a box in use puts back what was typed, then leaves the cell selected but shut, where Space expands the record", () => {
    const opened = vi.fn()
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(3)} canManage onChange={() => {}} onOpenRow={opened} />)
    const box = live(screen.getAllByRole("textbox", { name: "Item" })[1]) as unknown as HTMLTextAreaElement
    box.focus()
    fireEvent.change(box, { target: { value: "Line 1 and more" } })
    fireEvent.keyDown(box, { key: "Escape" })
    expect(box.value).toBe("Line 1")
    expect(document.activeElement).toBe(box)
    fireEvent.keyDown(box, { key: "Escape" })
    const shut = box.closest<HTMLElement>("[data-cell-box]")!
    expect(document.activeElement).toBe(shut)
    fireEvent.keyDown(shut, { key: " " })
    expect(opened).toHaveBeenCalledWith("r1", { field: "item" })
  })

  it("Ctrl+; sets a date cell to today through its save, and does nothing on another kind of cell", async () => {
    const dated: TableField[] = [...fields, { id: "due", table_id: "t", name: "Due", type: "date", config: "{}", position: 3 }]
    patchRow.mockResolvedValue({})
    render(<DataTableGrid tableId="t" fields={dated} rows={rowsOf(2)} canManage onChange={() => {}} />)
    const now = new Date()
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
    const due = document.querySelector('tbody tr[data-row="r1"] td[data-field="due"] [data-cell]') as HTMLElement
    due.focus()
    await act(async () => fireEvent.keyDown(due, { key: ";", ctrlKey: true }))
    expect(patchRow).toHaveBeenCalledWith("t", "r1", { due: today })
    const item = screen.getAllByRole("textbox", { name: "Item" })[0]
    item.focus()
    await act(async () => fireEvent.keyDown(item, { key: ";", ctrlKey: true }))
    expect(patchRow).toHaveBeenCalledTimes(1)
  })
})

// CR-190's S10: the grid's New row enters the table's one undo order when made, so a Ctrl+Z pressed while it's on its
// way takes it (by the change set its answer names), never the change before it.
describe("the grid's New row, in the table's undo order (V-360)", () => {
  it("is made through the table's order of writes", async () => {
    const rows = rowsOf(2)
    createRow.mockResolvedValue({ ...rows[0], id: "n1", change_set: "c2" })
    const made: string[] = []
    function Grid() {
      const c = useCellCommit({ tableId: "t", rows, onChange: () => {} })
      const commit = useMemo(() => ({ ...c, write: ((what, send, setOf, onTaken) => (made.push(what), c.write(what, send, setOf, onTaken))) as typeof c.write }), [c])
      return <DataTableGrid tableId="t" fields={fields} rows={rows} canManage onChange={() => {}} commit={commit} />
    }
    render(<Grid />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "New row" })))
    expect(createRow).toHaveBeenCalledWith("t", {})
    expect(made).toEqual(["row"])
  })
})

// V-640 (the LIVE walk, 6 Nov): a cell's save the server asked to have again
// (503, V-583) is kept and marked, and offered back in a toast that closes in
// 8 s; after that nothing could send it, and the same value entered again was
// no change. The mark itself is a Retry, and so is the same value entered again.
describe("a cell's edit the server asked to have again (V-583, V-640)", () => {
  const retryLater = () =>
    Object.assign(new Error("Request failed with status code 503"), {
      isAxiosError: true,
      response: { status: 503, data: { msg: "The table couldn't be read or changed just now. Try again in a moment." } },
    })
  const costCell = () => document.querySelector('tbody tr[data-row="r0"] td[data-field="cost"]') as HTMLElement
  /** Cost typed as 1207 in the first row and left; its save refused with a 503. */
  async function refused() {
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.change(cost, { target: { value: "1207" } })
    await act(async () => fireEvent.blur(cost))
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(true))
  }

  it("asks for the mark's own chunk once the page is idle, before any write fails (gone offline, it couldn't then); a view-only grid never asks", () => {
    const idle: (() => void)[] = []
    vi.stubGlobal("requestIdleCallback", (run: () => void) => idle.push(run))
    vi.stubGlobal("cancelIdleCallback", () => {})
    const asked = vi.spyOn(UnsavedPart, "prefetch")
    const runIdle = () => act(() => idle.splice(0).forEach((run) => run()))
    try {
      const viewer = render(
        <TableEditProvider value={false}>
          <DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />
        </TableEditProvider>,
      )
      runIdle()
      expect(asked).not.toHaveBeenCalled()
      viewer.unmount()
      render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
      expect(asked).not.toHaveBeenCalled()
      runIdle()
      expect(asked).toHaveBeenCalledTimes(1)
    } finally {
      // Unmounted while the stubs stand: the grid's cleanup cancels its idle ask through them.
      cleanup()
      asked.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("marks the cell with a Retry button, reached by Tab, that sends the kept edit again, only when pressed", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const mark = within(costCell()).getByRole("button", { name: "Retry saving Cost" })
    expect(mark.getAttribute("type")).toBe("button")
    expect(mark.tabIndex).toBe(0)
    // Never sent again by itself.
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(patchRow).toHaveBeenCalledTimes(1)
    await act(async () => fireEvent.click(mark))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { cost: 1207 })
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(false))
    expect(within(costCell()).queryByRole("button", { name: /Retry saving/ })).toBeNull()
    expect((screen.getAllByRole("textbox", { name: "Cost" })[0] as HTMLInputElement).value).toBe("1207")
  })

  // V-1648: the grid's Tab, cell by cell (V-1152), passed the mark the browser's Tab had reached after its cell.
  it("is reached by Tab from its cell and by Shift+Tab from the next, and its Tab goes on to the next cell and its Shift+Tab back", async () => {
    patchRow.mockRejectedValueOnce(retryLater())
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const mark = within(costCell()).getByRole("button", { name: "Retry saving Cost" })
    const cost = () => costCell().querySelector<HTMLElement>('[data-cell="0:1"]')!
    const paid = () => document.querySelector<HTMLElement>('[data-cell="0:2"]')!
    cost().focus()
    expect(fireEvent.keyDown(cost(), { key: "Tab" })).toBe(false)
    expect(document.activeElement).toBe(mark)
    expect(fireEvent.keyDown(mark, { key: "Tab", shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(cost())
    fireEvent.keyDown(cost(), { key: "Tab" })
    expect(fireEvent.keyDown(mark, { key: "Tab" })).toBe(false)
    expect(document.activeElement).toBe(paid())
    expect(fireEvent.keyDown(paid(), { key: "Tab", shiftKey: true })).toBe(false)
    expect(document.activeElement).toBe(mark)
    // The mark's other keys stay its own: an arrow moves nothing from it.
    expect(fireEvent.keyDown(mark, { key: "ArrowRight" })).toBe(true)
    expect(document.activeElement).toBe(mark)
    expect(patchRow).toHaveBeenCalledTimes(1)
  })

  // CR-695's F3: Tab from a cell typed in again while its mark showed stopped on the mark, the box's blur sent the
  // new value, and the mark went with the focus in it: the focus fell to the page. The save takes the mark away, so
  // Tab goes on to the next cell, as before the mark was a stop.
  it("goes on to the next cell by Tab from a new value typed while the mark shows, and stays there once it's saved", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const paid = () => document.querySelector<HTMLElement>('[data-cell="0:2"]')!
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.change(cost, { target: { value: "1300" } })
    expect(within(costCell()).getByRole("button", { name: "Retry saving Cost" })).toBeTruthy()
    await act(async () => void fireEvent.keyDown(cost, { key: "Tab" }))
    expect(document.activeElement).toBe(paid())
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { cost: 1300 })
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(false))
    expect(document.activeElement).toBe(paid())
  })

  // The same value entered again is the mark's Retry (V-640), which nothing on the page tells from a cell only
  // opened: Tab stops on the mark, the blur's Retry takes it away, and the mark hands its focus on as it goes.
  it("keeps the focus in the cell when Tab from the same value entered again stops on the mark its Retry takes away", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.input(cost, { target: { value: "1207" } })
    await act(async () => void fireEvent.keyDown(cost, { key: "Tab" }))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { cost: 1207 })
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(false))
    expect(within(costCell()).queryByRole("button", { name: /Retry saving/ })).toBeNull()
    expect(document.activeElement).toBe(costCell().querySelector('[data-cell="0:1"]'))
  })

  // A mark that goes with the whole grid (a page left) has no cell left to hand its focus to, and takes none.
  it("moves no focus when the grid goes as a whole with the focus on a mark", async () => {
    patchRow.mockRejectedValueOnce(retryLater())
    const { unmount } = render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    within(costCell()).getByRole("button", { name: "Retry saving Cost" }).focus()
    const focus = vi.spyOn(HTMLElement.prototype, "focus")
    try {
      await act(async () => unmount())
      expect(focus).not.toHaveBeenCalled()
      expect(document.activeElement).toBe(document.body)
    } finally {
      focus.mockRestore()
    }
  })

  // DESIGN-BUILD-122's F3: Enter on the mark sent the edit and unmounted the mark with the focus in it, so the
  // focus fell to the page and the keys left the grid.
  it("hands the focus its mark held to the cell's own box when the mark is pressed, and keeps it there once saved", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const mark = within(costCell()).getByRole("button", { name: "Retry saving Cost" })
    mark.focus()
    await act(async () => fireEvent.click(mark))
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(false))
    expect(within(costCell()).queryByRole("button", { name: /Retry saving/ })).toBeNull()
    expect(document.activeElement).toBe(costCell().querySelector('[data-cell="0:1"]'))
  })

  it("sends the same value entered again in the cell as its Retry, and nothing for a cell only passed through", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    // Opened and left with nothing entered: no Retry.
    let cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    expect(cost.value).toBe("1207")
    cost.focus()
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).toHaveBeenCalledTimes(1)
    // The same value entered again (it changes nothing the cell shows): the Retry.
    cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.input(cost, { target: { value: "1207" } })
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { cost: 1207 })
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(false))
    // A cell holding no kept edit: the same value entered again is still no change.
    const item = live(screen.getAllByRole("textbox", { name: "Item" })[1]) as HTMLInputElement
    item.focus()
    fireEvent.input(item, { target: { value: "Line 1" } })
    await act(async () => fireEvent.blur(item))
    expect(patchRow).toHaveBeenCalledTimes(2)
  })

  // At 390 the e2e found it: a finger's press on another cell brings that one to life first, and the box left goes
  // without a blur; what it held is sent as it goes, the same value entered again too.
  it("sends the same value entered again when a finger's press brings another cell to life before the blur", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.input(cost, { target: { value: "1207" } })
    await act(async () => void live(screen.getAllByRole("textbox", { name: "Item" })[1]))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(patchRow).toHaveBeenLastCalledWith("t", "r0", { cost: 1207 })
  })

  // CR-229's T1: Escape puts back what was typed, and what was put back is no Retry.
  it("sends nothing for text typed in an unsaved cell and put back with Escape", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.input(cost, { target: { value: "1208" } })
    fireEvent.keyDown(cost, { key: "Escape" })
    expect(cost.value).toBe("1207")
    await act(async () => fireEvent.blur(cost))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(patchRow).toHaveBeenCalledTimes(1)
    // Still kept and marked: only the person's Retry sends it.
    expect(costCell().hasAttribute("data-unsaved")).toBe(true)
    expect(within(costCell()).getByRole("button", { name: "Retry saving Cost" })).toBeTruthy()
  })

  // CR-229's T2: a Retry by the same value, refused again, ends that entry; the cell only passed through after it
  // sends nothing by itself.
  it("sends nothing for a cell passed through after its same-value Retry was refused again", async () => {
    patchRow.mockRejectedValueOnce(retryLater()).mockRejectedValueOnce(retryLater()).mockResolvedValueOnce({})
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    let cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    fireEvent.input(cost, { target: { value: "1207" } })
    await act(async () => fireEvent.blur(cost))
    expect(patchRow).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(costCell().hasAttribute("data-unsaved")).toBe(true))
    cost = live(screen.getAllByRole("textbox", { name: "Cost" })[0]) as HTMLInputElement
    cost.focus()
    await act(async () => fireEvent.blur(cost))
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(patchRow).toHaveBeenCalledTimes(2)
    expect(costCell().hasAttribute("data-unsaved")).toBe(true)
  })

  // DESIGN-BUILD-120's F2: the mark's words show in the shared tooltip on keyboard focus (and a long press), never
  // only in a native title that focus and touch never show.
  it("shows the mark's words in a tooltip on keyboard focus, with no native title, and sends nothing", async () => {
    patchRow.mockRejectedValueOnce(retryLater())
    render(<DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage onChange={() => {}} />)
    await refused()
    const mark = within(costCell()).getByRole("button", { name: "Retry saving Cost" })
    expect(mark.hasAttribute("title")).toBe(false)
    await act(async () => mark.focus())
    expect((await screen.findByRole("tooltip")).textContent).toBe("Not saved · Retry saving Cost")
    expect(patchRow).toHaveBeenCalledTimes(1)
  })

  it("draws no Retry for a reader who may only view the table (V-170)", () => {
    const rows = rowsOf(2)
    function Grid() {
      const c = useCellCommit({ tableId: "t", rows, onChange: () => {} })
      const commit = useMemo(() => ({ ...c, edits: new Map([["r0", { saving: {}, saved: {}, copy: null, unsaved: { cost: 1207 } }]]) }), [c])
      return (
        <TableEditProvider value={false}>
          <DataTableGrid tableId="t" fields={fields} rows={rows} canManage={false} onChange={() => {}} commit={commit} />
        </TableEditProvider>
      )
    }
    render(<Grid />)
    expect(screen.queryByRole("button", { name: /Retry saving/ })).toBeNull()
  })
})

// gsheets-collab-05: a table's edit rules, as a member they refuse meets them.
// The page hands the grid the reader's lock (lib/tables/editLocks): a cell it
// locks rests and is never brought to life, says why, and its column's header
// shows the lock; every other cell edits as ever.
describe("a table's edit rules, for a member they refuse (gsheets-collab-05)", () => {
  const WHY = 'The "Cost" column is locked: only the people chosen for it edit it. The table\'s owner or an admin can change that.'
  const ROW = "This row is locked: only the person who added it edits it. The table's owner or an admin can change that."
  const lock = Object.assign((r: TableRow, f: string) => (f === "cost" ? WHY : r.id === "r1" ? ROW : null), { column: (f: string) => (f === "cost" ? WHY : null) })

  it("rests the locked column and the locked row, saying why, and still edits the rest", () => {
    render(
      <TableEditProvider value lock={lock}>
        <DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    const cell = (row: string, field: string) => document.querySelector(`tbody tr[data-row="${row}"] td[data-field="${field}"]`) as HTMLElement
    const costs = screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    fireEvent.pointerOver(costs[0])
    expect(costs.map((c) => c.readOnly)).toEqual([true, true])
    expect([cell("r0", "cost").hasAttribute("data-locked"), cell("r0", "cost").title]).toEqual([true, WHY])
    expect(cell("r1", "cost").title).toBe(WHY)
    expect(cell("r1", "item").title).toBe(ROW)
    expect(document.querySelector('tbody tr[data-row="r1"] [data-rest]')).toBeNull()
    expect(cell("r0", "item").querySelector("[data-rest]")).not.toBeNull()
    expect(cell("r0", "item").hasAttribute("data-locked")).toBe(false)
    expect(document.querySelector('thead [data-column-locked="cost"]')).not.toBeNull()
    expect(document.querySelector('thead [data-column-locked="item"]')).toBeNull()
  })

  // A warning, as the table's other refusals are: never the success check (CR-621 F3).
  it("says why when a locked cell is double-clicked, as a warning", () => {
    render(
      <TableEditProvider value lock={lock}>
        <DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    const cell = (row: string, field: string) => document.querySelector(`tbody tr[data-row="${row}"] td[data-field="${field}"]`) as HTMLElement
    fireEvent.doubleClick(cell("r0", "item"))
    expect(toast).not.toHaveBeenCalled()
    fireEvent.doubleClick(cell("r0", "cost"))
    expect(toast.mock.calls).toEqual([[{ tone: "warning", title: "Locked", description: WHY }]])
  })

  it("locks nothing for a reader no rule refuses", () => {
    render(
      <TableEditProvider value lock={null}>
        <DataTableGrid tableId="t" fields={fields} rows={rowsOf(2)} canManage={false} onChange={() => {}} />
      </TableEditProvider>,
    )
    expect(document.querySelector("tbody [data-locked]")).toBeNull()
    expect(document.querySelector('tbody tr[data-row="r1"] [data-rest]')).not.toBeNull()
  })

  // CR-617 L1: before the profile says who the reader is (me null), no row is
  // known to be theirs: no cell shows a lock or why, and none edits. Once it's
  // known, their own rows edit and the others' lock.
  it("shows no lock and edits nothing until the reader is known, then locks only the others' rows", () => {
    const rules: TableEditRules = { rows_by: "owner_or_assignee", columns: { cost: ["ana"] } }
    const rows = rowsOf(2).map((r, i) => ({ ...r, created_by: i ? "ben" : "ana" }))
    const grid = (me: string | null) => (
      <TableEditProvider value lock={cellLock(rules, { me, manages: false }, fields)}>
        <DataTableGrid tableId="t" fields={fields} rows={rows} canManage={false} onChange={() => {}} />
      </TableEditProvider>
    )
    const { rerender } = render(grid(null))
    const whys = () => [...document.querySelectorAll("tbody td[data-field]")].map((td) => td.getAttribute("title")).filter(Boolean)
    expect(document.querySelector("tbody [data-locked]")).toBeNull()
    expect(whys()).toEqual([])
    expect(document.querySelector("thead [data-column-locked]")).toBeNull()
    expect(document.querySelector("tbody [data-rest]")).toBeNull()
    const costs = screen.getAllByRole("textbox", { name: "Cost" }) as HTMLInputElement[]
    fireEvent.pointerOver(costs[0])
    expect(costs.map((c) => c.readOnly)).toEqual([true, true])

    rerender(grid("ana"))
    const cell = (row: string, field: string) => document.querySelector(`tbody tr[data-row="${row}"] td[data-field="${field}"]`) as HTMLElement
    expect(cell("r0", "item").querySelector("[data-rest]")).not.toBeNull()
    expect(cell("r0", "item").hasAttribute("data-locked")).toBe(false)
    expect(cell("r1", "item").hasAttribute("data-locked")).toBe(true)
    expect(cell("r1", "item").title).toMatch(/^This row is locked/)
  })
})
