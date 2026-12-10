import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { Suspense } from "react"

const { getBooking } = vi.hoisted(() => ({ getBooking: vi.fn() }))
vi.mock("@/services/bookingService", () => ({ getBooking, cancelBooking: vi.fn(), rescheduleBooking: vi.fn(), getBookingPage: vi.fn() }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "UTC" }))
vi.mock("@/components/public/MadeWithOneCamp", () => ({ MadeWithOneCamp: () => null, madeWithHref: () => "" }))

import ManageBooking from "./page"

// gcal-7 H3w: the guest's own page (its token is their only credential) lists
// what they answered when they booked, under the ticket: each question as it
// was asked then, and the answer as plain text.

const BOOKING = { title: "Intro call", owner_name: "Sam Rivera", start: "2026-10-14T05:30:00Z", end: "2026-10-14T06:00:00Z", cancelled: false, slug: "sam-rivera" }
const ANSWERS = [
  { question_id: "q-co", label: "Company", answer: "Acme <b>Ltd</b>" },
  { question_id: "q-topic", label: "What would you like to talk about?", answer: "Pricing\nand the move from Slack" },
]

afterEach(() => {
  cleanup()
  getBooking.mockReset()
  vi.useRealTimers()
})

async function show(extra: Record<string, unknown>) {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-10-13T08:00:00Z"))
  getBooking.mockResolvedValue({ ok: true, data: { ...BOOKING, ...extra } })
  await act(async () => {
    render(
      <Suspense fallback={null}>
        <ManageBooking params={Promise.resolve({ token: "t" })} />
      </Suspense>,
    )
  })
  await act(async () => {})
}

describe("a booking's answers", () => {
  it("are listed under the ticket, each question then its answer, as text with its line breaks", async () => {
    await show({ answers: ANSWERS })
    // The list comes from the questions' chunk (BookingFlow's one import), so it is waited for.
    const list = await screen.findByRole("region", { name: "Your answers" }, { timeout: 10_000 })
    expect(document.querySelector("[data-ticket]")!.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const terms = Array.from(list.querySelectorAll("dt")).map((d) => d.textContent)
    const answers = Array.from(list.querySelectorAll("dd"))
    expect(terms).toEqual(["Company", "What would you like to talk about?"])
    expect(answers.map((d) => d.textContent)).toEqual(["Acme <b>Ltd</b>", "Pricing\nand the move from Slack"])
    expect(list.querySelector("b")).toBeNull()
    expect(answers[1].className).toContain("whitespace-pre-wrap")
  })

  it("are not there when there are none", async () => {
    await show({ answers: [] })
    await screen.findByText(/With Sam Rivera/)
    expect(screen.queryByRole("region", { name: "Your answers" })).toBeNull()
    cleanup()
    await show({})
    await screen.findByText(/With Sam Rivera/)
    expect(screen.queryByRole("region", { name: "Your answers" })).toBeNull()
  })

  it("still show on a cancelled booking", async () => {
    await show({ answers: ANSWERS, cancelled: true })
    await screen.findByText("This meeting is cancelled.")
    expect((await screen.findByRole("region", { name: "Your answers" }, { timeout: 10_000 })).textContent).toContain("Acme")
  })
})
