import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

const { getBookingPage, bookSlot } = vi.hoisted(() => ({ getBookingPage: vi.fn(), bookSlot: vi.fn() }))
vi.mock("@/services/bookingService", () => ({ getBookingPage, bookSlot }))
vi.mock("@/lib/celebrate", () => ({ celebrate: vi.fn(), prefersReducedMotion: () => true }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "UTC" }))
vi.mock("@/components/public/MadeWithOneCamp", () => ({ MadeWithOneCamp: () => null, madeWithHref: () => "" }))

import { BookingFlow } from "./BookingFlow"

// gcal-7 H3w: the guest answers the page's questions on the booking form,
// after their email. The server checks each answer again (H3a).

const QUESTIONS = [
  { id: "q-co", label: "Company", kind: "short", required: true },
  { id: "q-topic", label: "What would you like to talk about?", kind: "long", required: false },
  { id: "q-size", label: "Team size", kind: "choice", required: true, options: ["1-10", "11-50"] },
  { id: "q-tel", label: "Best number", kind: "phone", required: false },
]
const PAGE = {
  slug: "sam-rivera",
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  owner_name: "Sam Rivera",
  owner_tz: "UTC",
  slots: [{ start: "2026-10-12T10:30:00Z", end: "2026-10-12T11:00:00Z" }],
  bookable_until: "2026-10-30T00:00:00Z",
  questions: QUESTIONS,
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-10-10T08:00:00Z"))
  getBookingPage.mockResolvedValue({ ok: true, data: PAGE })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  bookSlot.mockReset()
  getBookingPage.mockReset()
})

async function toForm({ asks = true } = {}) {
  await act(async () => {
    render(<BookingFlow slug="sam-rivera" />)
  })
  await act(async () => {})
  fireEvent.click(document.querySelector('[data-day="2026-10-12"]')!)
  fireEvent.click(screen.getByRole("button", { name: /10:30/ }))
  fireEvent.click(document.querySelector("[data-slot-next]")!)
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "jordan@example.com" } })
  // The questions are a chunk of their own (BookingFlow's one import): waited for, not read at once.
  if (asks) await screen.findByLabelText(/^Company/, {}, { timeout: 10_000 })
}
const book = () => act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))

describe("the page's questions on the form", () => {
  it("come after Email, in order, each kind as its own field, the required ones saying so in words", async () => {
    await toForm()
    const labels = Array.from(document.querySelectorAll("[data-guest-form] label, [data-guest-form] legend")).map((l) => l.textContent?.replace(/\s+/g, " ").trim())
    expect(labels.slice(0, 6)).toEqual(["Name", "Email", "Company (required)", "What would you like to talk about? (optional)", "Team size (required)", "1-10"])
    expect(screen.getByLabelText(/^Company/).tagName).toBe("INPUT")
    expect(screen.getByLabelText(/^What would you like/).tagName).toBe("TEXTAREA")
    expect(screen.getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["1-10", "11-50"])
    const tel = screen.getByLabelText(/^Best number/)
    expect([tel.getAttribute("type"), tel.getAttribute("inputmode")]).toEqual(["tel", "tel"])
  })

  it("refuses a required one left empty, with its sentence under it, and books nothing", async () => {
    await toForm()
    await book()
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["Add an answer.", "Add an answer."])
    expect(screen.getByLabelText(/^Company/).getAttribute("aria-invalid")).toBe("true")
    expect(bookSlot).not.toHaveBeenCalled()
  })

  it("refuses a phone number that doesn't look right", async () => {
    await toForm()
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: "Acme" } })
    fireEvent.click(screen.getByRole("radio", { name: "11-50" }))
    fireEvent.change(screen.getByLabelText(/^Best number/), { target: { value: "call me" } })
    await book()
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual(["That phone number doesn't look right."])
    expect(bookSlot).not.toHaveBeenCalled()
  })

  it("sends the answers as {question_id, answer}, in order, the empty optional ones left out", async () => {
    bookSlot.mockResolvedValue({ ok: false, status: 400, msg: "Answer “Company” in 200 characters or fewer." })
    await toForm()
    fireEvent.change(screen.getByLabelText(/^Company/), { target: { value: "Acme" } })
    fireEvent.click(screen.getByRole("radio", { name: "11-50" }))
    fireEvent.change(screen.getByLabelText(/^Best number/), { target: { value: "+91 98765 43210" } })
    await book()
    expect(bookSlot.mock.calls[0][1].answers).toEqual([
      { question_id: "q-co", answer: "Acme" },
      { question_id: "q-size", answer: "11-50" },
      { question_id: "q-tel", answer: "+91 98765 43210" },
    ])
    // The server's sentence, where the form shows its refusals.
    expect(screen.getByRole("alert").textContent).toContain("Answer “Company” in 200 characters or fewer.")
  })

  it("is the form as it was on a page without questions", async () => {
    getBookingPage.mockResolvedValue({ ok: true, data: { ...PAGE, questions: undefined } })
    bookSlot.mockResolvedValue({ ok: false, status: 503, msg: "Down." })
    await toForm({ asks: false })
    expect(document.querySelector("[data-guest-questions]")).toBeNull()
    await book()
    expect(bookSlot.mock.calls[0][1]).not.toHaveProperty("answers")
  })
})
