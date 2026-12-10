import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

let fetched: { data?: unknown; isLoading: boolean } = { isLoading: false }
// The pages the reader hosts come from their own key (gcal-7 H4w I).
let hosting: { data?: unknown; isLoading: boolean; isError?: unknown } = { isLoading: false }
const hostingMutate = vi.fn()
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => (key.endsWith("/hosting") ? { ...hosting, mutate: hostingMutate } : { ...fetched, mutate: vi.fn() }),
}))
vi.mock("@/hooks/useMyId", () => ({ useMyId: () => "me" }))
const makeRequest = vi.fn()
const toast = vi.fn()
const confirm = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => confirm }))
let kept: Record<string, unknown> | undefined
vi.mock("@/lib/preferences/usePreference", () => ({ usePreferences: () => kept }))

import { BookingSettings, deletePageWords } from "./bookingSettings"
import { sampleTimes } from "./bookingEditor"
import { pinTestClock } from "@/lib/testing/testClock"

// The editor takes dates gone by off a page: today is the tests' own.
pinTestClock()

afterEach(() => {
  cleanup()
  fetched = { isLoading: false }
  hosting = { isLoading: false }
  hostingMutate.mockReset()
  makeRequest.mockReset()
  toast.mockReset()
  confirm.mockReset()
  kept = undefined
})

const page = { id: "b1", slug: "sam-rivera", title: "Intro call with Sam", description: "", duration_minutes: 30, buffer_minutes: 10, min_notice_minutes: 240, max_days_ahead: 30, active: true, hours: { days: [1, 2, 3], start: "09:00", end: "17:00", tz: "UTC" } }

// content.md K06: booking pages are a page of their own, the list in one card,
// the editor beside a live preview.
describe("the booking settings page", () => {
  it("lists pages as rows inside one card, not bordered cards of their own", () => {
    fetched = { isLoading: false, data: { data: [page] } }
    render(<BookingSettings />)
    const row = screen.getByText("Intro call with Sam").closest("li") as HTMLElement
    expect(row.className).not.toMatch(/\bborder\b|shadow-e/)
    expect(row.closest("[data-booking-list]")?.className).toMatch(/rounded-\[16px\]/)
    expect(screen.getByRole("heading", { level: 1, name: "Booking pages" })).toBeTruthy()
  })

  // PTC-52: the arrow, the title and the card each began at another x.
  it("lines its title, its line and its card up on one left edge, the arrow in the gutter", () => {
    fetched = { isLoading: false, data: { data: [{ ...page, upcoming_bookings: 2 }] } }
    render(<BookingSettings />)
    expect(document.querySelector("[data-booking-header]")!.className).toContain("sm:-ml-9")
    expect(screen.getByText(/Share a link and let people book time/).className).toContain("sm:pl-0")
    expect(screen.getByText(/30 min · \/book\/sam-rivera · 2 upcoming/)).toBeTruthy()
  })

  it("loads as its rows and says when there are none", () => {
    fetched = { isLoading: true }
    render(<BookingSettings />)
    expect(screen.getByRole("status", { name: "Loading booking pages" })).toBeTruthy()
    cleanup()
    fetched = { isLoading: false, data: { data: [] } }
    render(<BookingSettings />)
    expect(screen.getByRole("heading", { name: "No booking pages yet" })).toBeTruthy()
  })

  // The editor is a chunk of its own: the list comes first, the editor when a page opens.
  it("edits beside a live preview of the public page", async () => {
    fetched = { isLoading: false, data: { data: [page] } }
    render(<BookingSettings />)
    expect(document.querySelector("[data-booking-preview]")).toBeNull()
    fireEvent.click(screen.getByText("Intro call with Sam"))
    const preview = await screen.findByRole("complementary", { name: "Preview" })
    expect(preview.textContent).toContain("Intro call with Sam")
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Office hours" } })
    expect(preview.textContent).toContain("Office hours")
    expect(preview.textContent).toContain("9:00\u00a0AM")
  })

  // Calendar A3b: a new page starts from the hours the person keeps.
  it("starts a new page from the person's working hours, or nine to five without them", async () => {
    fetched = { isLoading: false, data: { data: [] } }
    kept = { zone: "Europe/Berlin", "calendar.working_hours": { "2": [{ start: "10:00", end: "12:00" }, { start: "13:00", end: "18:00" }], "4": [{ start: "10:00", end: "16:00" }] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: /New booking page/ }))
    // The page's week is the person's own, ranges and all (gcal-7).
    await screen.findByRole("complementary", { name: "Preview" })
    const on = [...document.querySelectorAll("[data-hours-day]")].filter((d) => d.querySelector("[role=switch]")?.getAttribute("aria-checked") === "true")
    expect(on.map((d) => d.getAttribute("data-hours-day"))).toEqual(["2", "4"])
    expect(screen.getAllByLabelText(/Tuesday: from/)).toHaveLength(2)
    expect(screen.getByRole("complementary", { name: "Preview" }).textContent).toContain("10:00\u00a0AM")
    cleanup()
    kept = { zone: null, "calendar.working_hours": null }
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: /New booking page/ }))
    expect((await screen.findByRole("complementary", { name: "Preview" })).textContent).toContain("9:00\u00a0AM")
  })

  it("offers the first times that fit the hours, the length and the gap", () => {
    expect(sampleTimes({ days: [1], start: "09:00", end: "10:30", tz: "UTC" }, 30, 10)).toEqual(["9:00\u00a0AM", "9:40\u00a0AM"])
  })
})

// CAL-BUG-3: deleting a page deleted its bookings, and every guest's link to
// cancel. The bookings stay now, and the confirmation says how many.
describe("deleting a booking page", () => {
  it("says how many upcoming bookings it has, promising nothing a server may refuse", () => {
    fetched = { isLoading: false, data: { data: [{ ...page, upcoming_bookings: 2 }] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Delete Intro call with Sam" }))
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ description: "Its link stops working. It has 2 upcoming bookings." }))
    expect(deletePageWords(1)).toBe("Its link stops working. It has 1 upcoming booking.")
    expect(deletePageWords(0)).toBe("Its link stops working. It has no upcoming bookings.")
  })

  it("leaves a refusal to the dialog, which says the server's reason, and keeps the page", async () => {
    fetched = { isLoading: false, data: { data: [{ ...page, upcoming_bookings: 2 }] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Delete Intro call with Sam" }))
    const { onConfirm } = confirm.mock.calls[0][0]
    const refusal = { response: { status: 409, data: { msg: "This page has 2 upcoming bookings. Switch it off instead." } } }
    makeRequest.mockRejectedValueOnce(refusal)
    await expect(onConfirm()).rejects.toBe(refusal)
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ quiet: true }))
    expect(toast).not.toHaveBeenCalled()
  })

  it("says what stayed once it's deleted", async () => {
    fetched = { isLoading: false, data: { data: [{ ...page, upcoming_bookings: 2 }] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Delete Intro call with Sam" }))
    makeRequest.mockResolvedValueOnce({ upcoming_bookings: 2 })
    await confirm.mock.calls[0][0].onConfirm()
    expect(toast).toHaveBeenCalledWith({ title: "Deleted “Intro call with Sam”", description: "2 upcoming bookings stay on your calendar." })
  })
})


// gcal-7: a page's own week, in the grid working hours use, and dates of its
// own: a day off, or other hours. Dates gone by come off before the save.
describe("a booking page's own week and dates", () => {
  const LOAD = { timeout: 8000 }
  const addDate = async (typed: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Add a date" }))
    const box = await screen.findByLabelText("Type a date", {}, LOAD)
    fireEvent.change(box, { target: { value: typed } })
    fireEvent.keyDown(box, { key: "Enter" })
  }

  it("shows the page's week in the working hours grid, Monday first", async () => {
    fetched = { isLoading: false, data: { data: [page] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByText("Intro call with Sam"))
    await screen.findByRole("complementary", { name: "Preview" })
    const grid = document.querySelector("[data-hours-week]") as HTMLElement
    expect([...grid.querySelectorAll("[data-hours-day]")].map((d) => d.getAttribute("data-hours-day"))).toEqual(["1", "2", "3", "4", "5", "6", "0"])
    expect(within(grid).getByRole("switch", { name: "Open on Saturdays" }).getAttribute("aria-checked")).toBe("false")
    expect(screen.getByText("No dates of its own: every week runs as above.")).toBeTruthy()
  })

  it("saves the week, a date off and a date with other hours, without a date gone by", { timeout: 20000 }, async () => {
    fetched = { isLoading: false, data: { data: [{ ...page, hours: { ...page.hours, dates: { "2020-11-03": [] } } }] } }
    makeRequest.mockResolvedValue({ ...page })
    render(<BookingSettings />)
    fireEvent.click(screen.getByText("Intro call with Sam"))
    expect(await screen.findByText("We took off 3 Nov: it has gone by.")).toBeTruthy()
    expect(document.querySelector('[data-hours-date="2020-11-03"]')).toBeNull()
    fireEvent.click(screen.getByRole("switch", { name: "Open on Saturdays" }))
    await addDate("2099-12-24")
    await addDate("2099-12-25")
    const off = document.querySelector('[data-hours-date="2099-12-25"]') as HTMLElement
    expect(within(off).getByText("Day off")).toBeTruthy()
    const other = document.querySelector('[data-hours-date="2099-12-24"]') as HTMLElement
    fireEvent.click(within(other).getByRole("switch"))
    expect(within(other).getAllByLabelText(/: from/)).toHaveLength(1)
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    await waitFor(() => expect(makeRequest).toHaveBeenCalled())
    const { hours } = makeRequest.mock.calls[0][0].payload
    expect(hours.dates).toEqual({ "2099-12-24": [{ start: "09:00", end: "17:00" }], "2099-12-25": [] })
    expect(hours.week["6"]).toEqual([{ start: "09:00", end: "17:00" }])
    expect(hours.days).toContain(6)
  })

  it("takes a date off the list with a target big enough for a thumb", { timeout: 20000 }, async () => {
    fetched = { isLoading: false, data: { data: [{ ...page, hours: { ...page.hours, dates: { "2099-01-01": [] } } }] } }
    render(<BookingSettings />)
    fireEvent.click(screen.getByText("Intro call with Sam"))
    const remove = await screen.findByRole("button", { name: /Remove Thu 1 Jan 2099/ })
    expect(remove.className).toMatch(/size-11|h-11/)
    fireEvent.click(remove)
    expect(document.querySelector('[data-hours-date="2099-01-01"]')).toBeNull()
  })

  it("keeps the edits when a save fails, and says the server's words", async () => {
    fetched = { isLoading: false, data: { data: [page] } }
    makeRequest.mockRejectedValueOnce({ response: { status: 400, data: { msg: "2026-11-16 has gone by: take it off the page's dates." } } })
    render(<BookingSettings />)
    fireEvent.click(screen.getByText("Intro call with Sam"))
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "Office hours" } })
    fireEvent.click(screen.getByRole("button", { name: "Save" }))
    expect((await screen.findByRole("alert")).textContent).toBe("2026-11-16 has gone by: take it off the page's dates.")
    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("Office hours")
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ quiet: true }))
  })
})

// gcal-7 H4w I: a member asked to host someone's page accepts or declines it
// here, and leaves one they host. Only their own rows come; a left one isn't listed.
describe("the pages a member hosts", () => {
  const row = (page_id: string, title: string, state: string) => ({ page_id, owner_id: "o1", owner_name: "Sam Rivera", title, slug: page_id, state, invited_at: "2026-11-01T10:00:00Z" })
  const rows = [row("p1", "Intro call", "invited"), row("p2", "Demo", "accepted"), row("p3", "Old one", "left")]
  const section = () => document.querySelector("[data-booking-hosting]") as HTMLElement | null

  it("lists them above the reader's own pages, with whose page each is and its state in words", () => {
    hosting = { data: { data: rows }, isLoading: false }
    fetched = { data: { data: [page] }, isLoading: false }
    render(<BookingSettings />)
    const s = section()!
    expect(within(s).getByRole("heading", { name: "Pages you host" })).toBeTruthy()
    expect(s.compareDocumentPosition(document.querySelector("[data-booking-list]")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const items = within(s).getAllByRole("listitem")
    expect(items.map((li) => li.textContent)).toEqual([expect.stringMatching(/Intro call.*Sam Rivera's page.*Invited/), expect.stringMatching(/Demo.*Sam Rivera's page.*Hosting/)])
    expect(within(items[0]).getByRole("button", { name: "Accept" })).toBeTruthy()
    expect(within(items[0]).getByRole("button", { name: "Decline" })).toBeTruthy()
    expect(within(items[1]).getByRole("button", { name: "Leave" })).toBeTruthy()
  })

  // CR-531 F1: most members host nobody's page, so a heading and a skeleton
  // drawn while the list loads would vanish again and pull their own list up.
  it("shows nothing when there are none, nothing while loading, and the shared error when the list fails", () => {
    hosting = { data: { data: [row("p3", "Old one", "left")] }, isLoading: false }
    render(<BookingSettings />)
    expect(section()).toBeNull()
    cleanup()
    hosting = { isLoading: true }
    render(<BookingSettings />)
    expect(section()).toBeNull()
    expect(screen.queryByText("Pages you host")).toBeNull()
    cleanup()
    hosting = { isLoading: false, isError: new Error("500") }
    render(<BookingSettings />)
    expect(within(section()!).getByText("Couldn't load pages you host")).toBeTruthy()
  })

  it("accepts through the server, and only then shows the page as hosted", async () => {
    hosting = { data: { data: rows }, isLoading: false }
    makeRequest.mockResolvedValue({ ok: true })
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Accept" }))
    await waitFor(() => expect(hostingMutate).toHaveBeenCalled())
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/event/bookingPages/hosting/accept", payload: { page_id: "p1" }, quiet: true }))
    const update = hostingMutate.mock.calls[0][0] as (d: { data: typeof rows }) => { data: typeof rows }
    expect(update({ data: rows }).data.map((r) => r.state)).toEqual(["accepted", "accepted", "left"])
  })

  it("says a refusal in place, in the server's words, and changes nothing", async () => {
    hosting = { data: { data: rows }, isLoading: false }
    makeRequest.mockRejectedValue({ response: { data: { msg: "That page is gone." } } })
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Decline" }))
    expect(await within(section()!).findByText("That page is gone.")).toBeTruthy()
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/event/bookingPages/hosting/leave", payload: { page_id: "p1" } }))
    expect(hostingMutate).not.toHaveBeenCalled()
  })

  it("asks before leaving a page, and says bookings made stay", async () => {
    hosting = { data: { data: rows }, isLoading: false }
    makeRequest.mockResolvedValue({ ok: true })
    render(<BookingSettings />)
    fireEvent.click(screen.getByRole("button", { name: "Leave" }))
    expect(makeRequest).not.toHaveBeenCalled()
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Leave the booking page “Demo”?", description: "Bookings already made with you stay yours.", destructive: true }))
    await confirm.mock.calls[0][0].onConfirm()
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/event/bookingPages/hosting/leave", payload: { page_id: "p2" }, quiet: true }))
    const update = hostingMutate.mock.calls[0][0] as (d: { data: typeof rows }) => { data: typeof rows }
    expect(update({ data: rows }).data.map((r) => r.state)).toEqual(["invited", "left", "left"])
  })
})

// UX review A27: a failed read of the pages said "No booking pages yet" to a host with pages.
describe("a failed read of the booking pages", () => {
  it("says it failed, with Try again, and never 'No booking pages yet'", () => {
    fetched = { isLoading: false, isError: new Error("500") } as typeof fetched
    render(<BookingSettings />)
    expect(screen.getByText("Couldn't load your booking pages")).toBeTruthy()
    expect(screen.getByRole("button", { name: /Try again/ })).toBeTruthy()
    expect(screen.queryByText("No booking pages yet")).toBeNull()
  })
})
