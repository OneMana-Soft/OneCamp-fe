import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook } from "@testing-library/react"
import type { TableRow } from "@/services/tableService"

// A cell an edit rule locks for its reader (gsheets-collab-05) is never sent:
// the one funnel every cell's save goes through says why instead. A write the
// server refuses by a rule anyway (403, locked: the rules changed since the
// page read them) reads the table again, so the page shows the rules as they
// now are; the server's words reach the person through the request's toast.

const patch = vi.hoisted(() => vi.fn())
vi.mock("@/services/tableService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/tableService")>()),
  patchRow: (...a: unknown[]) => patch(...a),
}))
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/hooks/use-toast")>()), toast: (...a: unknown[]) => toast(...a) }))

import { useCellCommit } from "@/lib/tables/useCellCommit"
import { refusedByRule } from "@/lib/tables/tableEdit"

const WHY = 'The "Budget" column is locked: only the people chosen for it edit it. The table\'s owner or an admin can change that.'
const row: TableRow = { id: "r1", table_id: "t", position: 0, created_at: "", updated_at: "", created_by: "ana", values: JSON.stringify({ budget: 5 }) }
const lock = Object.assign((_r: TableRow, fieldId: string): string | null => (fieldId === "budget" ? WHY : null), { column: () => null })

afterEach(() => {
  cleanup()
  patch.mockReset()
  toast.mockReset()
})

describe("a cell an edit rule locks for its reader", () => {
  it("is never sent, shows no edit, and says why in the rule's words", async () => {
    const onChange = vi.fn()
    const { result } = renderHook(() => useCellCommit({ tableId: "t", rows: [row], onChange, lock }))
    let saved: boolean | undefined
    await act(async () => {
      saved = await result.current.commitCell(row, "budget", 9)
    })
    expect(saved).toBe(false)
    expect(patch).not.toHaveBeenCalled()
    expect(result.current.edits.get("r1")).toBeUndefined()
    // A warning, as the table's other refusals are: never the success check (CR-621 F3).
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "warning", title: "Locked", description: WHY }))
  })

  it("leaves the cells the rules don't lock to save as ever", async () => {
    patch.mockResolvedValueOnce({ ...row, values: JSON.stringify({ budget: 5, item: "Booth" }) })
    const { result } = renderHook(() => useCellCommit({ tableId: "t", rows: [row], onChange: vi.fn(), lock }))
    await act(() => result.current.commitCell(row, "item", "Booth"))
    expect(patch).toHaveBeenCalledWith("t", "r1", { item: "Booth" })
    expect(toast).not.toHaveBeenCalled()
  })

  // CR-617 L1: before the profile says who the reader is, the lock answers ""
  // (editLocks cellLock): nothing is sent, and nothing says a lock.
  it("is never sent, and says nothing, while it isn't yet known whose the row is", async () => {
    const waiting = Object.assign((): string | null => "", { column: (): string | null => "" })
    const { result } = renderHook(() => useCellCommit({ tableId: "t", rows: [row], onChange: vi.fn(), lock: waiting }))
    let saved: boolean | undefined
    await act(async () => {
      saved = await result.current.commitCell(row, "budget", 9)
    })
    expect(saved).toBe(false)
    expect(patch).not.toHaveBeenCalled()
    expect(toast).not.toHaveBeenCalled()
  })
})

describe("a write the server refuses by an edit rule", () => {
  it("is told apart from a viewer's and any other 403", () => {
    expect(refusedByRule({ response: { status: 403, data: { msg: WHY, locked: true } } })).toBe(true)
    expect(refusedByRule({ response: { status: 403, data: { read_only: true } } })).toBe(false)
    expect(refusedByRule({ response: { status: 403, data: { msg: "you don't have access to this table" } } })).toBe(false)
    expect(refusedByRule({ response: { status: 400, data: { locked: true } } })).toBe(false)
  })

  it("reads the table again, so the page shows the rules as they now are", async () => {
    const onChange = vi.fn()
    const { result } = renderHook(() => useCellCommit({ tableId: "t", rows: [row], onChange }))
    patch.mockRejectedValueOnce({ response: { status: 403, data: { msg: WHY, locked: true } } })
    await act(() => result.current.commitCell(row, "budget", 9))
    expect(onChange).toHaveBeenLastCalledWith(undefined)
  })
})
