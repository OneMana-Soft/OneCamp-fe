import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { TableEditing, TableEditor } from "@/services/tableService"
import { pinTestClock } from "@/lib/testing/testClock"

// Who edits a table's rows (V-170): the Share dialog's choice as it reads the
// server's answer, the one change each pick sends, and a private table's card.

pinTestClock()

const setTableEditing = vi.fn()
vi.mock("@/services/tableEditingService", () => ({ setTableEditing: (...a: unknown[]) => setTableEditing(...a) }))
vi.mock("@/services/docChromeService", () => ({ searchPeople: vi.fn(async () => []) }))
// The one invite input (V-1461) asks what the member may do.
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
// A choice that takes edit away asks first (tableRightsConfirm.test.tsx); here every ask is answered yes.
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: { onConfirm: () => unknown }) => o.onConfirm() }))

const { WhoCanEdit, editingChange, editingMode } = await import("@/components/table/WhoCanEdit")

const person = (user_id: string): TableEditor => ({ user_id, name: user_id, email: `${user_id}@x.test`, granted_at: "2026-11-01T00:00:00Z" })
const editing = (general: TableEditing["general"], ...ids: string[]): TableEditing => ({ general, people: ids.map(person) })

afterEach(() => {
  cleanup()
  setTableEditing.mockReset()
})

describe("editingMode", () => {
  it("reads the edit level as everyone, whoever was chosen before", () => {
    expect(editingMode(editing("edit"))).toBe("everyone")
    expect(editingMode(editing("edit", "ana"))).toBe("everyone")
  })

  it("reads comment with people as the people chosen, and with none as managers only", () => {
    expect(editingMode(editing("comment", "ana"))).toBe("people")
    expect(editingMode(editing("comment"))).toBe("managers")
  })

  it("keeps the people choice this dialog has just made while none are picked yet", () => {
    expect(editingMode(editing("comment"), "people")).toBe("people")
    expect(editingMode(editing("comment"), "managers")).toBe("managers")
  })
})

describe("editingChange", () => {
  it("sends nothing when who edits already reads as the pick", () => {
    expect(editingChange(editing("edit"), "everyone")).toBeNull()
    expect(editingChange(editing("comment", "ana"), "people")).toBeNull()
    expect(editingChange(editing("comment"), "people")).toBeNull()
    expect(editingChange(editing("comment"), "managers")).toBeNull()
  })

  it("moves the level alone for everyone and for the people chosen", () => {
    expect(editingChange(editing("comment", "ana"), "everyone")).toEqual({ general: "edit" })
    expect(editingChange(editing("edit"), "people")).toEqual({ general: "comment" })
  })

  it("ends every chosen person's grant for managers only", () => {
    expect(editingChange(editing("comment", "ana", "ben"), "managers")).toEqual({ general: "comment", remove: ["ana", "ben"] })
    expect(editingChange(editing("edit", "ana"), "managers")).toEqual({ general: "comment", remove: ["ana"] })
  })

  it("sends no empty remove when no one was chosen", () => {
    const change = editingChange(editing("edit"), "managers")
    expect(change).toEqual({ general: "comment" })
    expect(change).not.toHaveProperty("remove")
  })
})

describe("WhoCanEdit on a private table", () => {
  it("says only its owner and admins edit, offers no choice and sends nothing", () => {
    const { container } = render(<WhoCanEdit tableId="t1" editing={editing("comment", "ana")} isPrivate />)
    expect(container.querySelector('[data-who-can-edit="private"]')).not.toBeNull()
    expect(screen.getByText("Only its owner and admins")).toBeTruthy()
    expect(screen.queryByText("Everyone who can open it")).toBeNull()
    expect(screen.queryByText("Only managers")).toBeNull()
    expect(container.querySelector("[data-editing-people]")).toBeNull()
    expect(setTableEditing).not.toHaveBeenCalled()
  })
})

// V-1459: with no one chosen the server sends people as null (an empty Go
// slice), in the table's bundle and in its answer to a change. The panel
// opens anyway and reads that as no one chosen.
describe("WhoCanEdit when the server sends no chosen people", () => {
  const bare = (general: TableEditing["general"], people: null | undefined) => ({ general, people }) as unknown as TableEditing
  const open = (label: string) => fireEvent.keyDown(screen.getByRole("button", { name: label }), { key: "Enter" })
  const pick = (label: string) => act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: new RegExp(`^${label}`) })))

  it.each([null, undefined])("opens on people %s: managers only at comment, everyone at edit, and no rows", (people) => {
    const first = render(<WhoCanEdit tableId="t1" editing={bare("comment", people)} isPrivate={false} />)
    expect(first.container.querySelector('[data-who-can-edit="managers"]')).not.toBeNull()
    expect(first.container.querySelector("[data-editing-people]")).toBeNull()
    first.unmount()
    const again = render(<WhoCanEdit tableId="t1" editing={bare("edit", people)} isPrivate={false} />)
    expect(again.container.querySelector('[data-who-can-edit="everyone"]')).not.toBeNull()
  })

  it("choosing people shows the invite box over an empty list, also when the server's answer has people null", async () => {
    setTableEditing.mockResolvedValue(bare("comment", null))
    const { container } = render(<WhoCanEdit tableId="t1" editing={bare("edit", null)} isPrivate={false} />)
    open("Everyone who can open it")
    await pick("Only people I choose")
    expect(setTableEditing).toHaveBeenCalledWith("t1", { general: "comment" })
    expect(container.querySelector('[data-who-can-edit="people"]')).not.toBeNull()
    expect(container.querySelectorAll("[data-editing-people] [data-share-row]")).toHaveLength(0)
    expect(screen.getByRole("combobox", { name: "Add people" })).toBeTruthy()
  })

  it("managers only from no one chosen sends the level alone, never an empty remove", async () => {
    setTableEditing.mockResolvedValue(bare("comment", null))
    const { container } = render(<WhoCanEdit tableId="t1" editing={bare("edit", undefined)} isPrivate={false} />)
    open("Everyone who can open it")
    await pick("Only managers")
    expect(setTableEditing).toHaveBeenCalledWith("t1", { general: "comment" })
    expect(container.querySelector('[data-who-can-edit="managers"]')).not.toBeNull()
  })
})
