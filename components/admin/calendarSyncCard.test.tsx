import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { CalendarSyncCard } from "@/components/admin/CalendarSyncCard"
import type { LedgerRow } from "@/lib/calendar/syncLedger"

// gcal-8 H1w: "a ledger an admin can check". Every person's Google or Outlook
// sync link, with how it stands in the person's own words, filtered by the
// API's own state and provider, paged by its cursor, and broken through the
// shared confirm, which says first what a Google break also ends (CR-448 NB2).
// It takes the page's own client, so the lazy card reaches no shared core.

// The app's one confirm (useConfirm), as the feeds card asks through it: the
// card then reaches no dialog stack of its own.
const confirm = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }))

const SAM: LedgerRow = {
  id: "l-sam",
  person: { user_uuid: "u-sam", user_name: "Sam Rivera" },
  provider: "google",
  account: "sam@gmail.com",
  state: "synced",
  last_synced_at: new Date(Date.now() - 120_000).toISOString(),
  stale_since: null,
  refusals: 1,
  dead_sends: 3,
}
const ANA: LedgerRow = {
  id: "l-ana",
  person: { user_uuid: "u-ana", user_name: "Ana Diaz" },
  provider: "outlook",
  account: "ana@outlook.com",
  state: "failed",
  stale_since: null,
  refusals: 0,
  dead_sends: 0,
}
const KAI: LedgerRow = { ...SAM, id: "l-kai", person: { user_uuid: "u-kai", user_name: "Kai Moss" }, account: "kai@gmail.com", dead_sends: 0, refusals: 0 }

const refused = (status: number, code?: string) => Object.assign(new Error("no"), { isAxiosError: true, response: { status, data: { msg: "x", ...(code ? { code } : {}) } } })

// A break answers "ok" (204), a status, or a status with the calendar's code ([503, "calendar_moving"]).
function server(pages: Record<string, { links: LedgerRow[]; next?: string }> | "fail", breaks: (number | [number, string] | "ok")[] = []) {
  const get = vi.fn(async (url: string) => {
    if (pages === "fail") throw refused(500)
    const cursor = new URL(url, "http://x").searchParams.get("cursor") ?? ""
    return { data: { data: pages[cursor] ?? { links: [] } } }
  })
  const post = vi.fn(async () => {
    const b = breaks.shift() ?? "ok"
    if (Array.isArray(b)) throw refused(...b)
    if (b !== "ok") throw refused(b)
    return { status: 204, data: "" }
  })
  return { get, post }
}

// Throws until the row is drawn, so waitFor waits for it.
function rowOf(id: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(`[data-sync-link="${id}"]`)
  if (!el) throw new Error(`no row ${id}`)
  return el
}
type Asked = { title: string; description: string; confirmText: string; destructive: boolean; onConfirm: () => Promise<unknown> }
// What the card asked the confirm, once it asked.
const asked = async () => {
  await waitFor(() => expect(confirm).toHaveBeenCalled())
  return confirm.mock.lastCall?.[0] as Asked
}
// The confirm's Disconnect: it runs what the card asked it to.
const confirmIt = async () => {
  const { onConfirm } = await asked()
  await act(async () => {
    await onConfirm()
  })
}

afterEach(() => {
  cleanup()
  confirm.mockReset()
})

describe("CalendarSyncCard", () => {
  it("lists every link: name, provider, address, words, the person's dead sends, refusals", async () => {
    const http = server({ "": { links: [SAM, ANA] } })
    render(<CalendarSyncCard http={http as never} />)
    expect(await screen.findByText("Calendar sync")).toBeTruthy()
    const sam = await waitFor(() => rowOf("l-sam"))
    expect(within(sam).getByText("Sam Rivera")).toBeTruthy()
    expect(within(sam).getByText("sam@gmail.com")).toBeTruthy()
    expect(within(sam).getByText(/In step with Google/)).toBeTruthy()
    expect(within(sam).getByText("3 changes didn't send (all of Sam's)")).toBeTruthy()
    expect(within(sam).getByText("1 change Google refused")).toBeTruthy()
    const ana = rowOf("l-ana")
    expect(within(ana).getByText("The move from Outlook didn't finish.")).toBeTruthy()
    expect(within(ana).getByText("Outlook")).toBeTruthy()
    expect(http.get).toHaveBeenCalledWith("/admin/calendar/sync", expect.anything())
  })

  it("never shows a break on a broken row", async () => {
    render(<CalendarSyncCard http={server({ "": { links: [{ ...SAM, state: "broken" }] } }) as never} />)
    const sam = await waitFor(() => rowOf("l-sam"))
    expect(within(sam).queryByRole("button", { name: /Disconnect/ })).toBeNull()
  })

  it("a Google break warns that the whole Google connection ends; 204 reads broken in place", async () => {
    const http = server({ "": { links: [SAM] } })
    render(<CalendarSyncCard http={http as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Sam Rivera's Google sync" }))
    expect(await asked()).toMatchObject({
      title: "Disconnect Sam's Google sync?",
      description:
        "This ends Sam's whole Google Calendar connection. Their calendar overlay, briefing and task sync stop too until they reconnect. They'll see that an admin disconnected it.",
      confirmText: "Disconnect sync",
      destructive: true,
    })
    expect(http.post).not.toHaveBeenCalled()
    await confirmIt()
    await waitFor(() => expect(http.post).toHaveBeenCalledWith("/admin/calendar/sync/break", { link_id: "l-sam" }, expect.anything()))
    await waitFor(() => expect(within(rowOf("l-sam")).getByText("Broken")).toBeTruthy())
    expect(within(rowOf("l-sam")).queryByRole("button", { name: /Disconnect/ })).toBeNull()
    // CR-460 F2: an admin's break, said as the server will say it, before any read.
    expect(within(rowOf("l-sam")).getByText("An admin disconnected it")).toBeTruthy()
    expect(within(rowOf("l-sam")).queryByText(/stopped answering/)).toBeNull()
    expect(http.get).toHaveBeenCalledTimes(1)
  })

  it("an Outlook break asks the person to reconnect Outlook", async () => {
    render(<CalendarSyncCard http={server({ "": { links: [ANA] } }) as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Ana Diaz's Outlook sync" }))
    expect(await asked()).toMatchObject({
      title: "Disconnect Ana's Outlook sync?",
      description: "Ana will need to reconnect Outlook to sync again. They'll see that an admin disconnected it.",
      confirmText: "Disconnect sync",
      destructive: true,
    })
  })

  it("404: says the link isn't there any more, and reads the list again", async () => {
    const http = server({ "": { links: [SAM] } }, [404])
    render(<CalendarSyncCard http={http as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Sam Rivera's Google sync" }))
    await confirmIt()
    expect(await screen.findByText("That sync link isn't there any more.")).toBeTruthy()
    await waitFor(() => expect(http.get).toHaveBeenCalledTimes(2))
  })

  it("a 503 with the calendar's code throws to the confirm, and the row stays as it was", async () => {
    const http = server({ "": { links: [SAM] } }, [[503, "calendar_moving"]])
    render(<CalendarSyncCard http={http as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Sam Rivera's Google sync" }))
    const { onConfirm } = await asked()
    await act(async () => {
      await expect(onConfirm()).rejects.toThrow()
    })
    expect(within(rowOf("l-sam")).getByRole("button", { name: /Disconnect/ })).toBeTruthy()
    expect(within(rowOf("l-sam")).queryByText("Couldn't finish disconnecting. Try again.")).toBeNull()
  })

  // CR-460 F1: the server answers a break whose tokens it couldn't clear with a codeless 503.
  it("a codeless 503: says it couldn't finish, and Try again finishes it", async () => {
    const http = server({ "": { links: [SAM] } }, [503])
    render(<CalendarSyncCard http={http as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Disconnect Sam Rivera's Google sync" }))
    await confirmIt()
    const sam = await waitFor(() => {
      const r = rowOf("l-sam")
      within(r).getByText("Couldn't finish disconnecting. Try again.")
      return r
    })
    fireEvent.click(within(sam).getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(http.post).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(within(rowOf("l-sam")).queryByText("Couldn't finish disconnecting. Try again.")).toBeNull())
    expect(within(rowOf("l-sam")).getByText("Broken")).toBeTruthy()
  })

  it("empty: no one has connected yet", async () => {
    render(<CalendarSyncCard http={server({ "": { links: [] } }) as never} />)
    expect(await screen.findByText("No one has connected Google Calendar or Outlook yet.")).toBeTruthy()
  })

  it("a failed read says so, and Try again reads it again", async () => {
    const http = server("fail")
    render(<CalendarSyncCard http={http as never} />)
    const retry = await screen.findByRole("button", { name: /Try again/ })
    fireEvent.click(retry)
    await waitFor(() => expect(http.get).toHaveBeenCalledTimes(2))
  })

  it("filters by the API's own state and provider", async () => {
    const http = server({ "": { links: [SAM, ANA] } })
    render(<CalendarSyncCard http={http as never} />)
    await waitFor(() => rowOf("l-sam"))
    fireEvent.click(screen.getByRole("button", { name: "Failed" }))
    await waitFor(() => expect(http.get).toHaveBeenLastCalledWith("/admin/calendar/sync?state=failed", expect.anything()))
    fireEvent.click(screen.getByRole("button", { name: "Outlook" }))
    await waitFor(() => expect(http.get).toHaveBeenLastCalledWith("/admin/calendar/sync?state=failed&provider=outlook", expect.anything()))
    expect(screen.getByRole("button", { name: "Outlook" }).getAttribute("aria-pressed")).toBe("true")
  })

  it("Show more pages by the next cursor", async () => {
    const http = server({ "": { links: [SAM], next: "c2" }, c2: { links: [KAI] } })
    render(<CalendarSyncCard http={http as never} />)
    fireEvent.click(await screen.findByRole("button", { name: "Show more" }))
    await waitFor(() => rowOf("l-kai"))
    expect(http.get).toHaveBeenLastCalledWith("/admin/calendar/sync?cursor=c2", expect.anything())
    expect(rowOf("l-sam")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull()
  })

  // Size: a lazy group of its own put a copy of every module it reaches into
  // twenty more chunks. The page reaches the card through the feeds card's
  // own lazy entry, one module, one group.
  it("the admin page loads it through the feeds card's lazy entry, never a group of its own", () => {
    const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8")
    const page = read("app/app/admin/page.tsx")
    expect(page).not.toContain('import("@/components/admin/CalendarSyncCard")')
    expect(page).toContain('import("@/components/admin/CalendarFeedsCard").then((m) => m.CalendarSyncCard)')
    expect(read("components/admin/CalendarFeedsCard.tsx")).toContain('export { CalendarSyncCard } from "@/components/admin/CalendarSyncCard"')
  })
})
