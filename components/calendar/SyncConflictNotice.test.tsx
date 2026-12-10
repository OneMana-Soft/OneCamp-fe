import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readFileSync } from "node:fs"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { SWRConfig } from "swr"
import type { ReactNode } from "react"
import { SORTED_MS, SyncConflictList, SyncConflictNotice } from "./SyncConflictNotice"
import { CONFLICTS_URL, type SyncConflict } from "@/lib/calendar/syncConflicts"
import type { CalendarEventInterface } from "@/types/calendar"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const get = vi.hoisted(() => vi.fn())
const post = vi.hoisted(() => vi.fn())
const net = vi.hoisted(() => ({ offline: false }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (...a: unknown[]) => get(...a), post: (...a: unknown[]) => post(...a) } }))
vi.mock("@/lib/connectivity", async (orig) => ({ ...(await orig<typeof import("@/lib/connectivity")>()), isAppOffline: () => net.offline }))

const fail = (status: number, data: unknown = {}) => Object.assign(new Error(`HTTP ${status}`), { isAxiosError: true, response: { status, data } })
const conflict = (over: Partial<SyncConflict> = {}): SyncConflict => ({
  id: "c1",
  event_uuid: "ev1",
  provider: "google",
  losing: { title: "Planning", start: { at: "2026-11-20T09:00:00Z" }, end: { at: "2026-11-20T10:00:00Z" }, all_day: false, location: "Room 2", notes: "" },
  created_at: "2026-11-19T08:00:00Z",
  ...over,
})
const event = { event_uuid: "ev1", event_title: "Planning, moved", event_start_time: "2026-11-20T09:00:00Z", event_end_time: "2026-11-20T10:00:00Z", event_location: "Room 2" } as CalendarEventInterface
const wrap = ({ children }: { children: ReactNode }) => <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>{children}</SWRConfig>

beforeEach(() => {
  get.mockReset()
  post.mockReset()
  net.offline = false
})
afterEach(cleanup)

describe("SyncConflictNotice", () => {
  it("says whose change won, and what yours was", () => {
    const { rerender } = render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={vi.fn()} />)
    expect(screen.getByText("Google's change replaced yours")).toBeTruthy()
    expect(screen.getByText("Yours was: Planning")).toBeTruthy()
    rerender(<SyncConflictNotice conflict={conflict({ provider: "microsoft" })} event={event} onSettled={vi.fn()} />)
    expect(screen.getByText("Outlook's change replaced yours")).toBeTruthy()
  })

  it("puts yours back on Keep mine, then goes", async () => {
    post.mockResolvedValue({ data: { data: { id: "ev1" } } })
    const settled = vi.fn()
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={settled} />)
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }))
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "kept"))
    expect(post.mock.calls[0][0]).toBe(`${CONFLICTS_URL}/c1/keep`)
    expect(screen.queryByText("Google's change replaced yours")).toBeNull()
  })

  it("dismisses without an edit, then goes", async () => {
    post.mockResolvedValue({ status: 204, data: "" })
    const settled = vi.fn()
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={settled} />)
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "dismissed"))
    expect(post.mock.calls[0][0]).toBe(`${CONFLICTS_URL}/c1/dismiss`)
    expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull()
  })

  it("says one already sorted, then refreshes", async () => {
    post.mockRejectedValue(fail(404, { msg: "not found" }))
    const settled = vi.fn()
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={settled} />)
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }))
    expect(await screen.findByText("That's already been sorted.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Keep mine" })).toBeNull()
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "sorted"), { timeout: SORTED_MS + 1000 })
  })

  it("says the server's own refusal", async () => {
    post.mockRejectedValue(fail(409, { msg: "This calendar is read only here.", code: "calendar_read_only" }))
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={vi.fn()} />)
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }))
    expect(await screen.findByText("This calendar is read only here.")).toBeTruthy()
  })

  it("offers Try again when the server or the network failed", async () => {
    post.mockRejectedValueOnce(fail(500)).mockResolvedValueOnce({ data: { data: { id: "ev1" } } })
    const settled = vi.fn()
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={settled} />)
    fireEvent.click(screen.getByRole("button", { name: "Keep mine" }))
    expect(await screen.findByText("Couldn't put yours back. Try again.")).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await waitFor(() => expect(settled).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "kept"))
    expect(post).toHaveBeenCalledTimes(2)
    expect(post.mock.calls[1][0]).toBe(`${CONFLICTS_URL}/c1/keep`)
  })

  it("waits while offline", () => {
    net.offline = true
    render(<SyncConflictNotice conflict={conflict()} event={event} onSettled={vi.fn()} />)
    expect(screen.getByText("You're offline.")).toBeTruthy()
    expect((screen.getByRole("button", { name: "Keep mine" }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole("button", { name: "Dismiss" }) as HTMLButtonElement).disabled).toBe(true)
  })
})

describe("SyncConflictList", () => {
  it("lists one provider's conflicts, and pages by next", async () => {
    get.mockImplementation(async (url: string) =>
      url.includes("cursor=n2")
        ? { data: { data: { conflicts: [conflict({ id: "c3", event_uuid: "ev3", losing: { ...conflict().losing, title: "Retro" } })] } } }
        : { data: { data: { conflicts: [conflict(), conflict({ id: "c2", event_uuid: "ev2", provider: "microsoft", losing: { ...conflict().losing, title: "Outlook one" } })], next: "n2" } } },
    )
    render(<SyncConflictList provider="google" onClose={vi.fn()} />, { wrapper: wrap })
    expect(await screen.findByText(/^Yours was: Planning/)).toBeTruthy()
    expect(screen.queryByText(/Outlook one/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Show more" }))
    expect(await screen.findByText(/^Yours was: Retro/)).toBeTruthy()
    expect(get.mock.calls.some((c) => c[0] === `${CONFLICTS_URL}?limit=50&cursor=n2`)).toBe(true)
    await waitFor(() => expect(screen.queryByRole("button", { name: "Show more" })).toBeNull())
  })

  it("lays out as an overlay by its marks, with no overlay module in its chunk", async () => {
    get.mockResolvedValue({ data: { data: { conflicts: [conflict()] } } })
    render(<SyncConflictList provider="google" onClose={vi.fn()} />, { wrapper: wrap })
    await screen.findByText(/^Yours was: Planning/)
    // The dialog holds the body (app/overlay.css 1), and the body is its one scroller (3), as OverlayBody's marks.
    const body = document.querySelector('[data-overlay="dialog"][data-overlay-holds-body] > [data-overlay-body]')
    expect(body?.textContent).toMatch(/Yours was: Planning/)
    expect(body?.className.split(" ")).toEqual(expect.arrayContaining(["-mx-1", "min-h-0", "p-1", "grid", "gap-2"]))
    // A lazy chunk never brings the shared overlay module, which no caller of it holds.
    expect(readFileSync("components/calendar/SyncConflictNotice.tsx", "utf8")).not.toMatch(/from "@\/components\/ui\/overlay"/)
  })
})
