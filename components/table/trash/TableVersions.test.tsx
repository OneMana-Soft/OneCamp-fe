import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

// A table's named versions on the web (gsheets-collab-03 item 3, B15): a name on a
// time of the Row Ledger, in the table's trash dialog under "Versions". Who sees
// what follows the server's rules (PLAN-collab03 §3): everyone who opens the table
// lists them; whoever edits its rows names one; the one who named a version, or a
// manager, renames or deletes it; a manager alone puts the table back to one,
// through W1's RestoreToTime with the version's very time. The server decides;
// these tests hold the buttons to it.

const versions = vi.hoisted(() => ({ readVersions: vi.fn(), nameVersion: vi.fn(), renameVersion: vi.fn(), deleteVersion: vi.fn() }))
vi.mock("@/lib/tables/versions", async (orig) => ({ ...(await orig<typeof import("@/lib/tables/versions")>()), ...versions }))
const ledger = vi.hoisted(() => ({ readTableTrash: vi.fn(), restoreFromTrash: vi.fn() }))
vi.mock("@/lib/tables/ledger", async (orig) => ({ ...(await orig<typeof import("@/lib/tables/ledger")>()), ...ledger }))
const putBack = vi.hoisted(() => ({ putBackTable: vi.fn() }))
vi.mock("@/lib/tables/putBack", async (orig) => ({ ...(await orig<typeof import("@/lib/tables/putBack")>()), ...putBack }))
const confirm = vi.fn()
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isTablet: false, isDesktop: true }) }))
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }))
vi.mock("@/hooks/use-toast", async (orig) => ({ ...(await orig<typeof import("@/hooks/use-toast")>()), useToast: () => ({ toast }) }))
vi.mock("@/components/table/ledger/useUndoToast", () => ({ useUndoToast: () => () => {} }))
const net = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  const state = { offline: false, listeners, go: (offline: boolean) => ((state.offline = offline), listeners.forEach((l) => l())) }
  return state
})
vi.mock("@/lib/connectivity", async (orig) => ({
  ...(await orig<typeof import("@/lib/connectivity")>()),
  isAppOffline: () => net.offline,
  subscribeConnectivity: (l: () => void) => (net.listeners.add(l), () => void net.listeners.delete(l)),
}))
vi.mock("@/components/ui/date-time-field", async (orig) => ({
  ...(await orig<typeof import("@/components/ui/date-time-field")>()),
  DateTimeField: (p: { "aria-labelledby"?: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <input aria-labelledby={p["aria-labelledby"]} value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(e.target.value)} />
  ),
}))

import { TableTrash } from "@/components/table/trash/TableTrash"
import type { VersionParts } from "@/components/table/trash/TableVersions"
import { ErrorState } from "@/components/ui/error-state"
import type { TableVersion } from "@/lib/tables/versions"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock(new Date(2026, 10, 20, 12))

const at = new Date(2026, 10, 20, 9, 0, 0, 123).toISOString().replace("Z", "456Z")
const version = (id: string, name: string, by: string, byName: string): TableVersion => ({ id, table_id: "t", name, at, created_by: by, created_at: at, by_name: byName })
const mine = version("v1", "Mine", "me", "Me")
const theirs = version("v2", "Theirs", "u2", "Asha")
const page = (items: TableVersion[], next?: string) => ({ items, more: !!next, ...(next ? { next } : {}) })
const refused = (status: number, msg: string) => Object.assign(new Error(String(status)), { response: { status, data: { msg } } })

const commit = { write: <T,>(_: string, send: () => Promise<T>) => send(), undo: vi.fn() }
// What the table page hands the Versions part: who is looking ("me"), its confirm, the shared error state.
const parts: VersionParts = {
  me: "me",
  confirm,
  renderFailed: ({ detail, retry }) => <ErrorState compact subject="this table's versions" detail={detail} onRetry={retry} />,
  moreIcon: null,
}
type Role = "viewer" | "editor" | "manager"
const open = (role: Role) =>
  render(
    <TableTrash
      tableId="t"
      fields={[]}
      tab="versions"
      canEdit={role !== "viewer"}
      canManage={role === "manager"}
      versionParts={parts}
      commit={commit}
      onClose={vi.fn()}
      onRestored={vi.fn()}
    />,
  )
const sheetOf = async (name: string) => {
  // Found before the press: inside act, the list's own render waits for act to end.
  const more = await screen.findByRole("button", { name: `More for ${name}` })
  await act(async () => fireEvent.click(more))
  return screen.findByRole("dialog", { name })
}

afterEach(() => {
  cleanup()
  Object.values(versions).forEach((f) => f.mockReset())
  ledger.readTableTrash.mockReset()
  putBack.putBackTable.mockReset()
  confirm.mockReset()
  toast.mockReset()
  net.offline = false
})

describe("who sees what on a table's versions", () => {
  it("a viewer lists them, and has nothing to name, rename, delete or put back", async () => {
    versions.readVersions.mockResolvedValue(page([mine, theirs]))
    open("viewer")
    expect(await screen.findByText("Theirs")).toBeTruthy()
    expect(screen.getByText("Mine")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Name this moment" })).toBeNull()
    expect(screen.queryByRole("button", { name: /^More for / })).toBeNull()
  })

  it("an editor names this moment, and changes only the versions they named", async () => {
    versions.readVersions.mockResolvedValue(page([mine, theirs]))
    open("editor")
    await screen.findByText("Theirs")
    expect(screen.getByRole("button", { name: "Name this moment" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "More for Mine" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "More for Theirs" })).toBeNull()
  })

  it("the one who named a version renames or deletes it, and can't put the table back to it", async () => {
    versions.readVersions.mockResolvedValue(page([mine, theirs]))
    open("editor")
    const sheet = await sheetOf("Mine")
    expect(within(sheet).getByRole("button", { name: "Rename" })).toBeTruthy()
    expect(within(sheet).getByRole("button", { name: "Delete" })).toBeTruthy()
    expect(within(sheet).queryByRole("button", { name: "Put the table back to this version" })).toBeNull()
  })

  it("a manager changes anyone's, and puts the table back to one at its very time", async () => {
    versions.readVersions.mockResolvedValue(page([mine, theirs]))
    putBack.putBackTable.mockResolvedValue({ rows: 2, rows_back: 0, rows_removed: 0, cells: 3, skipped: 0, preview: true })
    open("manager")
    const sheet = await sheetOf("Theirs")
    expect(within(sheet).getByRole("button", { name: "Rename" })).toBeTruthy()
    expect(within(sheet).getByRole("button", { name: "Delete" })).toBeTruthy()
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Put the table back to this version" })))
    // W1's own put back, prefilled: its preview reads at the version's time to the microsecond, not the field's minute.
    expect(await screen.findByRole("dialog", { name: "Put the table back to this version" })).toBeTruthy()
    expect((screen.getByLabelText("Back to") as HTMLInputElement).value).toBe("2026-11-20T09:00")
    expect(await screen.findByRole("button", { name: "Put back 2 rows" })).toBeTruthy()
    expect(putBack.putBackTable).toHaveBeenCalledWith("t", at, true)
  })
})

describe("naming, renaming and deleting a version", () => {
  it("names this moment, then reads the list again with the new one on top", async () => {
    const named = version("v3", "Launch day", "me", "Me")
    versions.readVersions.mockResolvedValueOnce(page([theirs])).mockResolvedValueOnce(page([named, theirs]))
    versions.nameVersion.mockResolvedValue(named)
    open("editor")
    await screen.findByText("Theirs")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Name this moment" })))
    const dialog = await screen.findByRole("dialog", { name: "Name this moment" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "  Launch day " } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })))
    expect(versions.nameVersion).toHaveBeenCalledWith("t", "Launch day")
    expect(await screen.findByText("Launch day")).toBeTruthy()
    expect(versions.readVersions).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("dialog", { name: "Name this moment" })).toBeNull()
  })

  it("says the server's own words when it refuses a name, and keeps what was typed", async () => {
    versions.readVersions.mockResolvedValue(page([]))
    const words = "This table keeps 1,000 named versions at most: delete one you no longer need, then name this one"
    versions.nameVersion.mockRejectedValue(refused(400, words))
    open("editor")
    const nameIt = await screen.findByRole("button", { name: "Name this moment" })
    await act(async () => fireEvent.click(nameIt))
    const dialog = await screen.findByRole("dialog", { name: "Name this moment" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "One more" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })))
    expect((await within(dialog).findByRole("alert")).textContent).toBe(words)
    expect((within(dialog).getByLabelText("Name") as HTMLInputElement).value).toBe("One more")
  })

  it("renames the one they named", async () => {
    versions.readVersions.mockResolvedValueOnce(page([mine])).mockResolvedValueOnce(page([{ ...mine, name: "Mine, before launch" }]))
    versions.renameVersion.mockResolvedValue({ ...mine, name: "Mine, before launch" })
    open("editor")
    const sheet = await sheetOf("Mine")
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Rename" })))
    const dialog = await screen.findByRole("dialog", { name: "Rename version" })
    const field = within(dialog).getByLabelText("Name") as HTMLInputElement
    expect(field.value).toBe("Mine")
    expect(field.maxLength).toBe(120)
    fireEvent.change(field, { target: { value: "Mine, before launch" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })))
    expect(versions.renameVersion).toHaveBeenCalledWith("t", "v1", "Mine, before launch")
    expect(await screen.findByText("Mine, before launch")).toBeTruthy()
  })

  it("says so when the version was deleted meanwhile, and reads the list again", async () => {
    versions.readVersions.mockResolvedValueOnce(page([mine])).mockResolvedValueOnce(page([]))
    versions.renameVersion.mockRejectedValue(refused(404, "version not found"))
    open("editor")
    const sheet = await sheetOf("Mine")
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Rename" })))
    const dialog = await screen.findByRole("dialog", { name: "Rename version" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Gone" } })
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Save" })))
    expect(await screen.findByText("No named versions yet")).toBeTruthy()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "That version was deleted." }))
  })

  it("deletes a version after its confirm, and only its name goes", async () => {
    versions.readVersions.mockResolvedValue(page([mine, theirs]))
    versions.deleteVersion.mockResolvedValue(mine)
    open("manager")
    const sheet = await sheetOf("Mine")
    await act(async () => fireEvent.click(within(sheet).getByRole("button", { name: "Delete" })))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: 'Delete version "Mine"?', destructive: true, confirmText: "Delete version" }))
    expect(confirm.mock.calls[0][0].description).toMatch(/every change stays in the table's history/)
    await act(async () => void (await confirm.mock.calls[0][0].onConfirm()))
    expect(versions.deleteVersion).toHaveBeenCalledWith("t", "v1")
    await waitFor(() => expect(screen.queryByText("Mine")).toBeNull())
    expect(screen.getByText("Theirs")).toBeTruthy()
  })
})

describe("a table's versions list", () => {
  it("shows its rows' own height while it loads", async () => {
    versions.readVersions.mockReturnValue(new Promise(() => {}))
    open("viewer")
    expect(await screen.findByRole("status", { name: "Loading versions" })).toBeTruthy()
  })

  it("says how to start when there are none", async () => {
    versions.readVersions.mockResolvedValue(page([]))
    open("editor")
    expect(await screen.findByText("No named versions yet")).toBeTruthy()
    expect(screen.getByText(/Every change is kept, on every plan: name a moment to find it again/)).toBeTruthy()
  })

  it("says why it couldn't read them, and reads again on Try again", async () => {
    versions.readVersions.mockRejectedValueOnce(new Error("Network Error")).mockResolvedValueOnce(page([theirs]))
    open("viewer")
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't load this table's versions/)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })))
    expect(await screen.findByText("Theirs")).toBeTruthy()
  })

  it("reads the next page with the cursor the last page gave, each time", async () => {
    const more = version("v4", "Older", "u2", "Asha")
    const oldest = version("v5", "Oldest", "u2", "Asha")
    versions.readVersions
      .mockResolvedValueOnce(page([theirs], "c1"))
      .mockResolvedValueOnce(page([more], "c2"))
      .mockResolvedValueOnce(page([oldest]))
    open("viewer")
    await screen.findByText("Theirs")
    expect(versions.readVersions).toHaveBeenLastCalledWith("t", undefined)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show more" })))
    expect(await screen.findByText("Older")).toBeTruthy()
    expect(versions.readVersions).toHaveBeenLastCalledWith("t", "c1")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show more" })))
    expect(await screen.findByText("Oldest")).toBeTruthy()
    expect(versions.readVersions).toHaveBeenLastCalledWith("t", "c2")
    expect(screen.getByText("Theirs")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull()
  })

  it("keeps what it read offline, and every write waits for the connection", async () => {
    versions.readVersions.mockResolvedValue(page([mine]))
    open("manager")
    await screen.findByText("Mine")
    await act(async () => net.go(true))
    expect(screen.getByText("Mine")).toBeTruthy()
    expect(screen.getByText(/You're offline: changes wait for the connection/)).toBeTruthy()
    const sheet = await sheetOf("Mine")
    expect((within(sheet).getByRole("button", { name: "Rename" }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(sheet).getByRole("button", { name: "Delete" }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("names nothing offline", async () => {
    versions.readVersions.mockResolvedValue(page([]))
    open("editor")
    await screen.findByText("No named versions yet")
    await act(async () => net.go(true))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Name this moment" })))
    const dialog = await screen.findByRole("dialog", { name: "Name this moment" })
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Offline" } })
    expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
    expect(versions.nameVersion).not.toHaveBeenCalled()
  })
})

describe("the trash and the versions, one dialog", () => {
  it("switches between them by the footer's button, and reads the trash only when it shows", async () => {
    versions.readVersions.mockResolvedValue(page([theirs]))
    ledger.readTableTrash.mockResolvedValue({ rows: [], more: false, fields: [], views: [] })
    open("editor")
    const history = await screen.findByRole("dialog", { name: "Version history" })
    expect(ledger.readTableTrash).not.toHaveBeenCalled()
    // No segmented control (its radix radio group moved the app layout's chunks): the footer's one button names the other part.
    expect(screen.queryByRole("radio")).toBeNull()
    expect(within(history).queryByRole("button", { name: "Versions" })).toBeNull()
    const toTrash = within(history).getByRole("button", { name: "Trash" })
    expect(toTrash.closest("[data-dialog-footer]")).toBeTruthy()
    toTrash.focus()
    await act(async () => fireEvent.click(toTrash))
    expect(await screen.findByText("The trash is empty")).toBeTruthy()
    const trash = screen.getByRole("dialog", { name: "Trash" })
    expect(ledger.readTableTrash).toHaveBeenCalledTimes(1)
    // The focus stays on the switch, which now names the versions; a second press goes back.
    const toVersions = within(trash).getByRole("button", { name: "Versions" })
    expect(document.activeElement).toBe(toVersions)
    expect(within(trash).queryByRole("button", { name: "Trash" })).toBeNull()
    await act(async () => fireEvent.click(toVersions))
    expect(await screen.findByText("Theirs")).toBeTruthy()
    expect(screen.getByRole("dialog", { name: "Version history" })).toBeTruthy()
    expect(document.activeElement).toBe(within(history).getByRole("button", { name: "Trash" }))
  })
})
