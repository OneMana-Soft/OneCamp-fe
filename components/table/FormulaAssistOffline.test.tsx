import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// The AI's dialog in a table's formula editor is code of its own
// (components/table/FormulaAssistDialog), asked for by the press that opens it.
// When that code can't come (offline, a dropped connection), the editor says
// so under its buttons, with Try again and Dismiss, and the rest of the editor
// carries on: never nothing at all. Its own file, as FormulaAssist.test.tsx
// warms the real dialog before its tests; here each test imports FormulaAssist
// fresh, under a dialog whose import fails.

vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => true,
}))

const DIALOG = "@/components/table/FormulaAssistDialog"

// Loaded once before any test's clock runs (lib/testing/inTestImportsGuard):
// each test then runs a fresh copy of it, under its own failing dialog.
beforeAll(async () => {
  await import("@/components/table/FormulaAssist")
  await import("@/lib/tables/formula")
}, 30_000)

/** FormulaAssist with its lazy dialog as new, under this test's mock of the dialog. */
async function freshAssist() {
  vi.resetModules()
  const [{ FormulaAssist }, { tableWriter }] = await Promise.all([import("@/components/table/FormulaAssist"), import("@/lib/tables/formula")])
  return { FormulaAssist, tableWriter }
}

/** The dialog's import, asked for by the press, failed, and what the editor says drawn. */
async function settled() {
  await act(async () => void (await vi.dynamicImportSettled()))
  await act(async () => {})
}

const alert = () => screen.queryByRole("alert")

afterEach(() => {
  cleanup()
  vi.doUnmock(DIALOG)
  vi.restoreAllMocks()
})

describe("the AI's dialog in a table's formula editor, when its code can't come", () => {
  it("says so under the buttons with Try again and Dismiss; Try again asks again, Dismiss takes it away", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const asked = vi.fn()
    vi.doMock(DIALOG, () => {
      asked()
      throw new Error("offline")
    })
    const { FormulaAssist, tableWriter } = await freshAssist()
    render(<FormulaAssist tableId="t" at={{ formula: "", apply: () => {} }} write={tableWriter()} />)
    expect(alert()).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Write with AI" }))
    await settled()
    expect(asked).toHaveBeenCalled()
    expect(alert()?.textContent).toContain("The AI couldn't open just now.")
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
    // The editor carries on: its buttons stay.
    expect(screen.getByRole("button", { name: "Write with AI" })).toBeTruthy()

    const before = asked.mock.calls.length
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await settled()
    expect(asked.mock.calls.length).toBeGreaterThan(before)
    expect(alert()?.textContent).toContain("The AI couldn't open just now.")

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(alert()).toBeNull()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })
})
