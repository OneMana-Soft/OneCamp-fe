import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// A row's history in its record (tables A2): read when it's opened, one line
// a change, newest first, and more on "Show more".

const ledger = vi.hoisted(() => ({ readRowHistory: vi.fn() }))
vi.mock("@/lib/tables/ledger", async (orig) => ({ ...(await orig<typeof import("@/lib/tables/ledger")>()), ...ledger }))
// The app's one connectivity state (lib/connectivity), driven by hand: the server can stop answering while the browser still has a network.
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

import { RowHistory } from "@/components/table/history/RowHistory"
import type { HistoryItem } from "@/lib/tables/ledger"
import type { TableField } from "@/services/tableService"

const fields: TableField[] = [{ id: "status", table_id: "t", name: "Status", type: "select", config: "{}", position: 0 }]
const at = new Date().toISOString()
const edit = (id: string, before: string, after: string): HistoryItem => ({
  change_set: id,
  kind: "edit",
  actor_kind: "person",
  actor_name: "Maya",
  at,
  changes: [{ field: "status", before, after }],
})

afterEach(() => {
  cleanup()
  ledger.readRowHistory.mockReset()
  net.offline = false
})

describe("a row's history", () => {
  it("is read when it's opened, not before", async () => {
    ledger.readRowHistory.mockResolvedValue({ items: [edit("c2", "Open", "Won"), edit("c1", "New", "Open")], more: false })
    render(<RowHistory tableId="t" rowId="r1" fields={fields} />)
    expect(ledger.readRowHistory).not.toHaveBeenCalled()
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    const lines = await screen.findAllByText(/^Maya changed Status/)
    expect(lines.map((l) => l.textContent)).toEqual(["Maya changed Status from Open to Won", "Maya changed Status from New to Open"])
    expect(ledger.readRowHistory).toHaveBeenCalledWith("t", "r1", undefined)
  })

  // CR-714 N1: the toast's Undo, an edit in the record or someone else's change moves the row on, and its history is read again.
  it("is read again when the row changes", async () => {
    ledger.readRowHistory.mockResolvedValue({ items: [edit("c1", "New", "Open")], more: false })
    const { rerender } = render(<RowHistory tableId="t" rowId="r1" fields={fields} updatedAt={at} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    await screen.findAllByText(/^Maya changed Status/)
    expect(ledger.readRowHistory).toHaveBeenCalledTimes(1)
    rerender(<RowHistory tableId="t" rowId="r1" fields={fields} updatedAt={new Date(Date.parse(at) + 60_000).toISOString()} />)
    await waitFor(() => expect(ledger.readRowHistory).toHaveBeenCalledTimes(2))
  })

  it("reads more from the last change shown", async () => {
    ledger.readRowHistory.mockResolvedValueOnce({ items: [edit("c2", "Open", "Won")], more: true })
    ledger.readRowHistory.mockResolvedValueOnce({ items: [edit("c1", "New", "Open")], more: false })
    render(<RowHistory tableId="t" rowId="r1" fields={fields} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    const more = await screen.findByRole("button", { name: "Show more" })
    await act(async () => fireEvent.click(more))
    expect(ledger.readRowHistory).toHaveBeenLastCalledWith("t", "r1", "c2")
    await waitFor(() => expect(screen.getByText("Maya changed Status from New to Open")).toBeTruthy())
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull()
  })

  it("drops a late answer for a row stepped away from", async () => {
    let answer: (h: { items: HistoryItem[]; more: boolean }) => void = () => {}
    ledger.readRowHistory.mockImplementationOnce(() => new Promise((r) => (answer = r)))
    ledger.readRowHistory.mockResolvedValueOnce({ items: [edit("c9", "Lost", "Won")], more: false })
    const { rerender } = render(<RowHistory tableId="t" rowId="r1" fields={fields} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    rerender(<RowHistory tableId="t" rowId="r2" fields={fields} />)
    await act(async () => answer({ items: [edit("c1", "New", "Open")], more: false }))
    await waitFor(() => expect(screen.getByText("Maya changed Status from Lost to Won")).toBeTruthy())
    expect(screen.queryByText("Maya changed Status from New to Open")).toBeNull()
  })
})

describe("putting a row back from its history", () => {
  const open = async (onPutBack?: (set: string, fields?: string[]) => Promise<void>) => {
    ledger.readRowHistory.mockResolvedValue({ items: [edit("c2", "Open", "Won"), edit("c1", "New", "Open")], more: false })
    render(<RowHistory tableId="t" rowId="r1" fields={fields} onPutBack={onPutBack} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    await screen.findAllByText(/^Maya changed Status/)
  }

  it("offers nothing to a reader who can't edit the row", async () => {
    await open()
    expect(screen.queryByRole("button", { name: /^Put / })).toBeNull()
  })

  it("puts the row back to how it was after an older change, and reads the history again", async () => {
    const putBack = vi.fn().mockResolvedValue(undefined)
    await open(putBack)
    // The newest change is how the row is now: nothing to put back there.
    const rows = screen.getAllByRole("button", { name: "Put the row back to how it was after this change" })
    expect(rows).toHaveLength(1)
    await act(async () => fireEvent.click(rows[0]))
    expect(putBack).toHaveBeenCalledWith("c1", undefined)
    await waitFor(() => expect(ledger.readRowHistory).toHaveBeenCalledTimes(2))
  })

  it("puts back just one cell", async () => {
    const putBack = vi.fn().mockResolvedValue(undefined)
    await open(putBack)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Put Status back to Open" })))
    expect(putBack).toHaveBeenCalledWith("c1", ["status"])
  })

  it("sends one put back at a time", async () => {
    let done: () => void = () => {}
    const putBack = vi.fn().mockImplementation(() => new Promise<void>((r) => (done = r)))
    await open(putBack)
    const row = screen.getByRole("button", { name: "Put the row back to how it was after this change" })
    await act(async () => fireEvent.click(row))
    expect((row as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole("button", { name: "Put Status back to Open" }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => done())
  })

  it("says why a put back was refused", async () => {
    const putBack = vi.fn().mockRejectedValue(new Error("This row is in the trash: bring it back from the trash first."))
    await open(putBack)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Put the row back to how it was after this change" })))
    expect((await screen.findByRole("alert")).textContent).not.toBe("")
    expect(ledger.readRowHistory).toHaveBeenCalledTimes(1)
  })

  it("is off while the app is offline, keeps what it read, and is back on when the server answers again", async () => {
    const putBack = vi.fn().mockResolvedValue(undefined)
    await open(putBack)
    const row = () => screen.getByRole("button", { name: "Put the row back to how it was after this change" }) as HTMLButtonElement
    expect(row().disabled).toBe(false)
    // The server stops answering; the browser's network is still up.
    await act(async () => net.go(true))
    expect(row().disabled).toBe(true)
    expect((screen.getByRole("button", { name: "Put Status back to Open" }) as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText("You're offline: putting back waits for the connection.")).toBeTruthy()
    expect(screen.getAllByText(/^Maya changed Status/)).toHaveLength(2)
    await act(async () => net.go(false))
    expect(row().disabled).toBe(false)
    expect(screen.queryByText("You're offline: putting back waits for the connection.")).toBeNull()
    expect(putBack).not.toHaveBeenCalled()
  })
})

describe("a row's history, when it can't be read", () => {
  // UX review A27: the failure stuck, with no way to read again until the row changed.
  it("says it couldn't load, and Try again reads it once more", async () => {
    ledger.readRowHistory.mockRejectedValueOnce(new Error("Network Error"))
    render(<RowHistory tableId="t" rowId="r1" fields={fields} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "History" })))
    expect(await screen.findByText("Couldn't load the row's history")).toBeTruthy()
    ledger.readRowHistory.mockResolvedValueOnce({ items: [edit("c1", "New", "Open")], more: false })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Try again/ })))
    expect(await screen.findByText("Maya changed Status from New to Open")).toBeTruthy()
    expect(ledger.readRowHistory).toHaveBeenCalledTimes(2)
  })
})
