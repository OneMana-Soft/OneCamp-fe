import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import * as React from "react"

// The AI's Write and Fix in a table's formula editor (claude-sheets-03 item 3):
// drawn where AI is on, in the table's editor only (a task's has none); Fix
// only while the formula can't be read; the answer offered with its preview,
// put in the box only by Use, never saved; the server's words when it can't.
// The dialog is code of its own (FormulaAssistDialog), asked for by the press:
// each test waits for that import (dialogIn), as the editor's clocks are faked.

const preview = vi.fn()
const assist = vi.fn()
vi.mock("@/services/tableCalls", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableCalls")>()),
  previewFormula: (...args: unknown[]) => preview(...args),
  assistFormula: (...args: unknown[]) => assist(...args),
}))
let aiOn = true
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => aiOn,
}))

import { warmBeforeTests } from "@/lib/testing/lazyCode"
import { FormulaEditor } from "@/components/table/FormulaEditor"
import { FormulaEditor as SharedEditor } from "@/components/formula/FormulaEditor"
import { tableWriter } from "@/lib/tables/formula"
import type { TableField } from "@/services/tableService"

const field = (id: string, name: string, type: TableField["type"] = "number"): TableField => ({ id, table_id: "t", name, type, config: "{}", position: 0 })
const fields = [field("p", "Price"), field("total", "Total", "formula")]

const changes: string[] = []
function Editing({ initial = "", fieldId }: { initial?: string; fieldId?: string }) {
  const [value, setValue] = React.useState(initial)
  return (
    <FormulaEditor
      tableId="t"
      fields={fields}
      fieldId={fieldId}
      value={value}
      onChange={(v) => {
        changes.push(v)
        setValue(v)
      }}
    />
  )
}

const box = () => screen.getByRole("textbox", { name: "Formula" }) as HTMLTextAreaElement
const writeButton = () => screen.queryByRole("button", { name: "Write with AI" })
const fixButton = () => screen.queryByRole("button", { name: "Fix with AI" })

// Its first transform is a busy machine's seconds: before the tests, never in one's 5 s.
warmBeforeTests(() => import("@/components/table/FormulaAssistDialog"))

/** The dialog's code, asked for by the press, in, and the dialog drawn. */
async function dialogIn() {
  await act(async () => void (await vi.dynamicImportSettled()))
  await act(async () => {})
}

async function settle() {
  await act(async () => {
    vi.advanceTimersByTime(450)
  })
  await act(async () => {})
}

beforeEach(() => {
  vi.useFakeTimers()
  preview.mockReset()
  assist.mockReset()
  aiOn = true
  changes.length = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("the AI's Write and Fix in a table's formula editor", () => {
  it("offers Write, and Fix only while the formula can't be read", async () => {
    preview.mockResolvedValue({ result: "number", values: [10] })
    render(<Editing initial="{Price}" />)
    await settle()
    expect(writeButton()).not.toBeNull()
    expect(fixButton()).toBeNull()

    preview.mockResolvedValue({ result: "number", values: [], error: "A bracket isn't closed" })
    fireEvent.change(box(), { target: { value: "SUM({Price}" } })
    await settle()
    expect(fixButton()).not.toBeNull()
  })

  it("draws neither where AI is off, nor in a task's editor", async () => {
    aiOn = false
    preview.mockResolvedValue({ result: "number", values: [], error: "A bracket isn't closed" })
    const { unmount } = render(<Editing initial="SUM({Price}" />)
    await settle()
    expect(writeButton()).toBeNull()
    expect(fixButton()).toBeNull()
    unmount()

    // A task's editor: the shared editor with no assist.
    aiOn = true
    render(<SharedEditor inputs={[{ id: "p", name: "Price", label: "Number" }]} preview={preview} write={tableWriter()} value="SUM({Price}" onChange={() => {}} />)
    await settle()
    expect(writeButton()).toBeNull()
    expect(fixButton()).toBeNull()
  })

  it("writes from words: the answer and its preview offered, put in the box only by Use", async () => {
    preview.mockResolvedValue({ result: "number", values: [] })
    assist.mockResolvedValue({ formula: "{Price} * 2", why: "Twice each row's price", preview: { result: "number", values: [20, 60] } })
    render(<Editing fieldId="total" />)
    await settle()
    fireEvent.click(writeButton()!)
    await dialogIn()
    const ask = screen.getByRole("textbox", { name: "What should it work out?" })
    expect(screen.getByRole("button", { name: "Write formula" })).toHaveProperty("disabled", true)
    fireEvent.change(ask, { target: { value: "twice the price" } })
    fireEvent.keyDown(ask, { key: "Enter" })
    await act(async () => {})
    expect(assist).toHaveBeenCalledWith("t", "twice the price", "", "total")
    expect(screen.getByText("Twice each row's price")).toBeTruthy()
    expect(screen.getByText("Gives a number: 20, 60")).toBeTruthy()
    // Offered, not applied.
    expect(changes).toEqual([])
    fireEvent.click(screen.getByRole("button", { name: "Use this formula" }))
    expect(box().value).toBe("{Price} * 2")
    expect(changes).toEqual(["{Price} * 2"])
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("fixes the formula with why it can't be read, at once; Cancel leaves it as it was", async () => {
    preview.mockResolvedValue({ result: "number", values: [], error: "A bracket isn't closed" })
    assist.mockResolvedValue({ formula: "SUM({Price})", why: "Closes the bracket", preview: { result: "number", values: [100] } })
    render(<Editing initial="SUM({Price}" fieldId="total" />)
    await settle()
    fireEvent.click(fixButton()!)
    await dialogIn()
    const dialog = screen.getByRole("dialog")
    await act(async () => {})
    expect(assist).toHaveBeenCalledWith("t", "", "SUM({Price}", "total")
    // Asked once, however the dialog's first draw runs.
    expect(assist).toHaveBeenCalledTimes(1)
    expect(dialog.textContent).toContain("A bracket isn't closed")
    expect(dialog.textContent).toContain("Closes the bracket")
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    expect(box().value).toBe("SUM({Price}")
    expect(changes).toEqual([])
  })

  it("says why in the server's words when it can't", async () => {
    preview.mockResolvedValue({ result: "number", values: [] })
    const words = "The AI's formula doesn't work here: There's no field called {Cost}"
    assist.mockRejectedValue(Object.assign(new Error("Request failed"), { isAxiosError: true, response: { status: 400, data: { msg: words } } }))
    render(<Editing />)
    await settle()
    fireEvent.click(writeButton()!)
    await dialogIn()
    const ask = screen.getByRole("textbox", { name: "What should it work out?" })
    fireEvent.change(ask, { target: { value: "twice the cost" } })
    fireEvent.click(screen.getByRole("button", { name: "Write formula" }))
    await act(async () => {})
    expect(screen.getByText(words)).toBeTruthy()
  })

  // claude-sheets-03's REGROUP (main, 7 Dec): every column menu's formula
  // editor draws the buttons, so the dialog's code (its sheet, its footer, its
  // words) is never theirs: FormulaAssist reaches FormulaAssistDialog by an
  // import() alone, its press asks for it, and the dialog reaches the AI only
  // through the `ask` the buttons' file hands it, beside their useAIAvailable.
  it("keeps the dialog's code out of every column menu: imported only by the press", () => {
    const read = (f: string) => readFileSync(join(__dirname, f), "utf8")
    const buttons = read("FormulaAssist.tsx")
    expect(buttons).not.toMatch(/from "@\/components\/ui\/(responsive-dialog|button|sheet|dialog)"/)
    expect(buttons).not.toMatch(/^import (?!type )[^\n]*from "@\/components\/table\/FormulaAssistDialog"/m)
    expect(buttons).toMatch(/import\("@\/components\/table\/FormulaAssistDialog"\)/)
    expect(buttons).toMatch(/onClick=\{\(\) => open\("write"\)\}/)
    expect(buttons).toMatch(/const open = [^]*?Dialog\.warm\(\)/)
    expect(read("FormulaAssistDialog.tsx")).not.toMatch(/\bassistFormula\s*\(/)
  })
})
