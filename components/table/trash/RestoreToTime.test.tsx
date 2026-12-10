import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// Putting a whole table back to a time (gsheets-collab-03, claude-sheets-02):
// what would change is read first and shown, and the confirm says how many
// rows go back. It writes once, through the table's undo order, and its toast
// offers the Undo that takes it back (a phone has no Ctrl+Z).

const putBack = vi.hoisted(() => ({ putBackTable: vi.fn() }))
vi.mock("@/lib/tables/putBack", async (orig) => ({ ...(await orig<typeof import("@/lib/tables/putBack")>()), ...putBack }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isTablet: false, isDesktop: true }) }))
// The toast the put back offers, with its Undo.
const offers = vi.hoisted(() => [] as { title: string; undo: () => unknown }[])
vi.mock("@/components/table/ledger/useUndoToast", () => ({ useUndoToast: () => (title: string, undo: () => unknown) => void offers.push({ title, undo }) }))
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
// A day and a time as a plain field: the picker's own tests are components/ui's.
vi.mock("@/components/ui/date-time-field", async (orig) => ({
  ...(await orig<typeof import("@/components/ui/date-time-field")>()),
  DateTimeField: (p: { "aria-labelledby"?: string; value: string; onChange: (v: string) => void; disabled?: boolean }) => (
    <input aria-labelledby={p["aria-labelledby"]} value={p.value} disabled={p.disabled} onChange={(e) => p.onChange(e.target.value)} />
  ),
}))

import { RestoreToTime } from "@/components/table/trash/RestoreToTime"
import { pinTestClock } from "@/lib/testing/testClock"

// The day the tests pick their times on, at noon.
pinTestClock(new Date(2026, 10, 20, 12))

const made: string[] = []
const write = <T,>(what: string, send: () => Promise<T>) => (made.push(what), send())
const undo = vi.fn()
// rows counts every row the put back changes: here 1 comes back and 2 go to the trash, the rest were edited since.
const preview = (rows: number) => ({ rows, rows_back: 1, rows_removed: 2, cells: rows * 2, skipped: 0, preview: true })

afterEach(() => {
  cleanup()
  putBack.putBackTable.mockReset()
  undo.mockReset()
  offers.length = 0
  made.length = 0
  net.offline = false
})

const pick = async (value: string) => {
  await act(async () => fireEvent.change(screen.getByLabelText("Back to"), { target: { value } }))
}

describe("putting a table back to a time", () => {
  it("shows what would change, then puts that many rows back in one write", async () => {
    putBack.putBackTable.mockImplementation((_t: string, _at: Date, dry?: boolean) => Promise.resolve(dry ? preview(3) : { ...preview(3), preview: undefined, change_set: "p9" }))
    const done = vi.fn()
    const close = vi.fn()
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={close} onDone={done} />)
    expect((screen.getByRole("button", { name: /^Put back/ }) as HTMLButtonElement).disabled).toBe(true)
    await pick("2026-11-20T09:00")
    const confirm = await screen.findByRole("button", { name: "Put back 3 rows" })
    expect(putBack.putBackTable).toHaveBeenCalledWith("t", new Date("2026-11-20T09:00"), true)
    expect(screen.getByText(/2 rows added since go to the trash/)).toBeTruthy()
    expect(screen.getByText(/1 row deleted since comes back/)).toBeTruthy()
    // The 3 are those 2 and that 1: none was edited since, and no line counts them again (CR-714 F1).
    expect(screen.queryByText(/^[\d,]+ rows? changed since then/)).toBeNull()
    await act(async () => fireEvent.click(confirm))
    expect(putBack.putBackTable).toHaveBeenLastCalledWith("t", new Date("2026-11-20T09:00"))
    expect(made).toEqual(["put back"])
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(close).toHaveBeenCalled()
    // Its toast offers the Undo the preview promised, the change set it wrote back through the table's order.
    expect(offers.map((o) => o.title)).toEqual([expect.stringMatching(/^Table put back to /)])
    await act(async () => void offers[0].undo())
    expect(undo).toHaveBeenCalledWith("p9")
  })

  it("counts the rows edited since apart from those that come back or go to the trash", async () => {
    putBack.putBackTable.mockResolvedValue(preview(4))
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    await screen.findByRole("button", { name: "Put back 4 rows" })
    expect(screen.getByText("1 row changed since then goes back to how it was.")).toBeTruthy()
  })

  it("says nothing changed since then, and leaves the button off", async () => {
    putBack.putBackTable.mockResolvedValue(preview(0))
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    await screen.findByText("Nothing changed since then.")
    expect((screen.getByRole("button", { name: /^Put back/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it("says why it can't, and writes nothing", async () => {
    const why = "Over 10,000 rows changed since then: pick a later time."
    putBack.putBackTable.mockRejectedValue({ response: { status: 400, data: { msg: why } } })
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    expect((await screen.findByRole("alert")).textContent).toBe(why)
    expect((screen.getByRole("button", { name: /^Put back/ }) as HTMLButtonElement).disabled).toBe(true)
    // A refusal stands: reading it again would answer the same.
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(made).toEqual([])
  })

  it("reads what would change again on Try again, after a failure that passes", async () => {
    putBack.putBackTable.mockRejectedValueOnce({ response: { status: 503, data: {} } }).mockResolvedValue(preview(3))
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    // Found outside act: inside it the failed answer's render waits for the act to end, and the button never shows.
    const again = await screen.findByRole("button", { name: "Try again" })
    await act(async () => fireEvent.click(again))
    await screen.findByRole("button", { name: "Put back 3 rows" })
    expect(putBack.putBackTable).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("is off while the app is offline, and back on when the server answers again", async () => {
    putBack.putBackTable.mockResolvedValue(preview(3))
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    const confirm = (await screen.findByRole("button", { name: "Put back 3 rows" })) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    // The server stops answering; the browser's network is still up.
    await act(async () => net.go(true))
    expect(screen.getByText("You're offline: putting back waits for the connection.")).toBeTruthy()
    expect((screen.getByRole("button", { name: /^Put back/ }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => net.go(false))
    await waitFor(() => expect((screen.getByRole("button", { name: "Put back 3 rows" }) as HTMLButtonElement).disabled).toBe(false))
    expect(screen.queryByText("You're offline: putting back waits for the connection.")).toBeNull()
    expect(made).toEqual([])
  })

  it("sends one put back at a time", async () => {
    let land: (v: unknown) => void = () => {}
    putBack.putBackTable.mockImplementation((_t: string, _at: Date, dry?: boolean) => (dry ? Promise.resolve(preview(3)) : new Promise((r) => (land = r))))
    render(<RestoreToTime tableId="t" write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await pick("2026-11-20T09:00")
    const confirm = await screen.findByRole("button", { name: "Put back 3 rows" })
    await act(async () => fireEvent.click(confirm))
    await act(async () => fireEvent.click(confirm))
    expect(made).toEqual(["put back"])
    // Cancel waits for the write too: one landing after it would close the whole trash.
    expect((screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled).toBe(true)
    await act(async () => land({ ...preview(3), change_set: "p9" }))
  })
})

describe("putting a table back to a named version", () => {
  // A version is named to the microsecond (B1 keeps what Postgres keeps); the field holds minutes and a Date
  // milliseconds. 09:00 local, whatever the zone the tests run in.
  const local = new Date(2026, 10, 20, 9, 0, 0, 123)
  const at = local.toISOString().replace("Z", "456Z")
  const from = { at, name: "Before the launch" }

  it("starts at the version's time, names it, and sends that very time while the field keeps it", async () => {
    putBack.putBackTable.mockImplementation((_t: string, _at: unknown, dry?: boolean) => Promise.resolve(dry ? preview(2) : { ...preview(2), preview: undefined, change_set: "p7" }))
    const done = vi.fn()
    render(<RestoreToTime tableId="t" from={from} write={write} undo={undo} onClose={vi.fn()} onDone={done} />)
    expect((screen.getByLabelText("Back to") as HTMLInputElement).value).toBe("2026-11-20T09:00")
    expect(screen.getByRole("dialog", { name: "Put the table back to this version" })).toBeTruthy()
    expect(screen.getByText(/Every row changed since "Before the launch" goes back to how it was/)).toBeTruthy()
    const confirm = await screen.findByRole("button", { name: "Put back 2 rows" })
    expect(putBack.putBackTable).toHaveBeenCalledWith("t", at, true)
    await act(async () => fireEvent.click(confirm))
    expect(putBack.putBackTable).toHaveBeenLastCalledWith("t", at)
    await waitFor(() => expect(done).toHaveBeenCalled())
    expect(offers.map((o) => o.title)).toEqual(['Table put back to "Before the launch"'])
  })

  it("sends the field's own minute once another time is picked", async () => {
    putBack.putBackTable.mockImplementation((_t: string, _at: unknown, dry?: boolean) => Promise.resolve(dry ? preview(1) : { ...preview(1), preview: undefined, change_set: "p8" }))
    render(<RestoreToTime tableId="t" from={from} write={write} undo={undo} onClose={vi.fn()} onDone={vi.fn()} />)
    await screen.findByRole("button", { name: "Put back 1 row" })
    await pick("2026-11-20T10:00")
    await waitFor(() => expect(putBack.putBackTable).toHaveBeenLastCalledWith("t", new Date("2026-11-20T10:00"), true))
    const confirm = await screen.findByRole("button", { name: "Put back 1 row" })
    await act(async () => fireEvent.click(confirm))
    expect(putBack.putBackTable).toHaveBeenLastCalledWith("t", new Date("2026-11-20T10:00"))
    expect(offers.map((o) => o.title)).toEqual([expect.stringMatching(/^Table put back to (?!")/)])
  })
})
