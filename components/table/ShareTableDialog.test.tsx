import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/services/guestService", () => ({
  createGuestLink: vi.fn(),
  guestResourceLink: () => "https://acme.test/guest/t/tok",
  resourceGuestLinksKey: () => "links",
  turnOffGuestLink: vi.fn(),
}))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined, mutate: vi.fn() }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))

import { ShareTableDialog } from "./ShareTableDialog"

describe("a table's Share dialog", () => {
  afterEach(cleanup)

  it("is the share dialog's shell: the link as its card, and its actions in the footer", () => {
    const onClose = vi.fn()
    render(<ShareTableDialog tableId="t1" tableName="Vendors" canShare onClose={onClose} />)
    const dialog = screen.getByRole("dialog", { name: "Share “Vendors”" })
    // Anyone with the link: a switch, Off until turned on; a guest only reads a table.
    expect(screen.getByRole("switch", { name: "Anyone with the link" }).getAttribute("aria-checked")).toBe("false")
    // Nothing in the body is a primary action; Copy link and Done sit in the footer.
    expect(dialog.querySelector('[data-guest-link-card=""]')).not.toBeNull()
    expect(screen.getByRole("button", { name: "Copy link" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Done" }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

// gsheets-collab-05: a table's edit rules are its managers' to read and set
// (GET and PUT /tables/{id}/edit-rules answer no one else), so the dialog
// shows them only where it shows who edits: the bundle tells only managers.
describe("a table's Share dialog and its edit rules", () => {
  afterEach(cleanup)
  const fields = [{ id: "item", table_id: "t1", name: "Item", type: "text" as const, config: "{}", position: 0 }]
  it("shows its managers the edit rules under who edits its rows", () => {
    render(<ShareTableDialog tableId="t1" tableName="Vendors" canShare editing={{ general: "edit", people: [] }} fields={fields} onClose={vi.fn()} />)
    const who = document.querySelector("[data-who-can-edit]")!
    const rules = document.querySelector("[data-edit-rules]")!
    expect(rules).not.toBeNull()
    expect(who.compareDocumentPosition(rules) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it("shows anyone else no edit rules, and no control the server would refuse", () => {
    render(<ShareTableDialog tableId="t1" tableName="Vendors" canShare={false} fields={fields} onClose={vi.fn()} />)
    expect(document.querySelector("[data-edit-rules]")).toBeNull()
    expect(screen.queryByRole("button", { name: /Lock a column/ })).toBeNull()
  })
})
