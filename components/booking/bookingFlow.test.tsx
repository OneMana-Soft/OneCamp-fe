import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// The public booking flow (content.md K03 to K06, guard §1.6.7): the month
// marks open days and skips the rest from the keyboard; a slot splits into
// "Next" before the form; the button names the day and time; errors sit under
// their fields; a slot taken meanwhile is marked; booking celebrates once,
// never under reduced motion.

const PAGE = {
  slug: "sam-rivera",
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  owner_name: "Sam Rivera",
  owner_tz: "UTC",
  slots: [
    { start: "2026-10-12T09:00:00Z", end: "2026-10-12T09:30:00Z" },
    { start: "2026-10-12T10:30:00Z", end: "2026-10-12T11:00:00Z" },
    { start: "2026-10-15T10:30:00Z", end: "2026-10-15T11:00:00Z" },
  ],
  bookable_until: "2026-10-30T00:00:00Z",
}
const { getBookingPage, bookSlot, celebrate, reduced } = vi.hoisted(() => ({
  getBookingPage: vi.fn(),
  bookSlot: vi.fn(),
  celebrate: vi.fn(() => 8),
  reduced: { value: false },
}))
vi.mock("@/services/bookingService", () => ({ getBookingPage, bookSlot }))
vi.mock("@/lib/celebrate", () => ({ celebrate, prefersReducedMotion: () => reduced.value }))
vi.mock("@/lib/utils/timeZone", () => ({ browserTZ: () => "UTC" }))
vi.mock("@/components/public/MadeWithOneCamp", () => ({ MadeWithOneCamp: () => null, madeWithHref: () => "" }))

import { BookingFlow } from "./BookingFlow"
import { bookLabel } from "./bookingTime"

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-10-10T08:00:00Z"))
  getBookingPage.mockResolvedValue({ ok: true, data: PAGE })
  URL.createObjectURL = vi.fn(() => "blob:x")
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  bookSlot.mockReset()
  celebrate.mockClear()
  reduced.value = false
})

async function open() {
  await act(async () => {
    render(<BookingFlow slug="sam-rivera" />)
  })
  await act(async () => {})
}
const day = (k: string) => document.querySelector(`[data-day="${k}"]`) as HTMLButtonElement

async function toForm() {
  await open()
  fireEvent.click(day("2026-10-12"))
  fireEvent.click(screen.getByRole("button", { name: /10:30/ }))
  fireEvent.click(document.querySelector("[data-slot-next]")!)
}

describe("the month", () => {
  it("marks open days, and leaves the rest disabled and out of the tab order", async () => {
    await open()
    expect(day("2026-10-12").hasAttribute("data-available")).toBe(true)
    expect(day("2026-10-13").getAttribute("aria-disabled")).toBe("true")
    expect(day("2026-10-13").tabIndex).toBe(-1)
  })

  it("moves with the arrows through open days only", async () => {
    await open()
    day("2026-10-12").focus()
    await act(async () => {
      fireEvent.keyDown(day("2026-10-12"), { key: "ArrowRight" })
      await new Promise((r) => requestAnimationFrame(() => r(null)))
    })
    expect(document.activeElement).toBe(day("2026-10-15"))
  })

  it("widens the card to the slot column once a day is picked", async () => {
    await open()
    fireEvent.click(day("2026-10-12"))
    const card = document.querySelector("[data-booking-card]")!
    expect(card.getAttribute("data-step")).toBe("2")
    expect(card.className).toMatch(/min-\[1048px\]:max-w-\[1000px\]/)
  })

  // At 768 px the times went off the card's right edge: an iPad could pick
  // a day and never see a time. Below 1,048 px they go under the month.
  it("puts the times under the month where three columns don't fit", async () => {
    await open()
    fireEvent.click(day("2026-10-12"))
    const card = document.querySelector("[data-booking-card]")!
    expect(card.className).toMatch(/sm:max-w-\[740px\]/)
    expect(document.querySelector("[data-day-and-times]")?.className).toMatch(/flex-col min-\[1048px\]:flex-row/)
    const times = document.querySelector("[data-slot-column]")!
    // The line between the month and the times only while they stack: a min-[1048px] reset came after sm:border-t in the
    // built CSS and never applied, so the column carried a stray top line beside the month.
    expect(times.className).toMatch(/sm:max-\[1048px\]:border-t/)
    expect(times.className).not.toMatch(/border-t-0/)
    expect(times.querySelector("ul")?.className).toMatch(/max-\[1047px\]:grid-cols-3/)
  })

  // Under a finger every button reaches 8px past its 28px box (app/phone.css
  // F3), and the later one is on top. 2px apart, Next month's reach covered
  // the right 6px of Previous month: a tap there (Chromium, touch emulation)
  // went to the next month. 16px apart, the two reaches only meet.
  it("keeps the month arrows' reaches apart under a finger", async () => {
    await open()
    const pair = screen.getByRole("button", { name: "Previous month" }).parentElement!
    expect(pair).toBe(screen.getByRole("button", { name: "Next month" }).parentElement)
    // The one rule for a row of small controls: a touch group stands them 44px
    // less their size apart under a finger (app/phone.css F3b); a row spaced
    // by a coarse gap of its own would do the same.
    const grouped = pair.getAttribute("data-touch-group")
    const coarseGap = /(?:^|\s)pointer-coarse:gap-(\d+(?:\.\d+)?)(?:\s|$)/.exec(pair.className)
    expect(grouped === "" || Number(coarseGap?.[1] ?? 0) * 4 >= 16).toBe(true)
  })
})

describe("a time", () => {
  it("splits into Next inside its own row before the form", async () => {
    await open()
    fireEvent.click(day("2026-10-12"))
    fireEvent.click(screen.getByRole("button", { name: /10:30/ }))
    const row = document.querySelector('[data-slot="2026-10-12T10:30:00Z"]')!
    expect(row.querySelector("[data-slot-next]")).toBeTruthy()
    expect(document.querySelector("[data-guest-form]")).toBeNull()
  })
})

describe("the form", () => {
  it("names the day and time on its button", async () => {
    await toForm()
    expect(screen.getByRole("button", { name: /^Book Mon 12 Oct, / })).toBeTruthy()
    expect(bookLabel(PAGE.slots[1], "UTC", true)).toBe("Book Mon 12 Oct, 10:30")
  })

  it("says what is wrong under each field, as an alert", async () => {
    await toForm()
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
    const alerts = screen.getAllByRole("alert").map((a) => a.textContent)
    expect(alerts).toEqual(["Add your name.", "Add your email."])
    expect(bookSlot).not.toHaveBeenCalled()
  })

  it("marks a slot someone took meanwhile, and asks for another", async () => {
    bookSlot.mockResolvedValue({ ok: false, status: 409, msg: "That time was just taken." })
    await toForm()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "j@example.com" } })
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
    expect(screen.getByRole("alert").textContent).toMatch(/Someone just booked .*10:30.*Pick another time\./)
    const slot = document.querySelector('[data-slot="2026-10-12T10:30:00Z"] button') as HTMLButtonElement
    expect(slot.disabled).toBe(true)
    expect(slot.className).toMatch(/line-through/)
  })
})

describe("booked", () => {
  async function book() {
    bookSlot.mockResolvedValue({ ok: true, data: { title: "Intro call", owner_name: "Sam Rivera", start: PAGE.slots[1].start, end: PAGE.slots[1].end, cancel_token: "c", emailed: true } })
    await toForm()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "j@example.com" } })
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
    await act(async () => {
      await new Promise((r) => setTimeout(r, 450))
    })
  }

  it("shows the ticket and celebrates once", async () => {
    await book()
    expect(screen.getByRole("heading", { name: "You're booked with Sam" })).toBeTruthy()
    expect(document.querySelector("[data-ticket]")?.textContent).toMatch(/Monday 12 October/)
    expect(celebrate).toHaveBeenCalledTimes(1)
  })

  it("does not celebrate under reduced motion", async () => {
    reduced.value = true
    await book()
    expect(celebrate).not.toHaveBeenCalled()
  })
})

// The aside cut "Eastern Daylight Time (GMT-4)" to "Eastern Daylight Time (…",
// losing the offset, the part a visitor checks. Its label drops words instead.
describe("the time zone's name", () => {
  it("says itself ever shorter, keeping the offset", async () => {
    const { zoneLabels } = await import("./bookingTime")
    const t = zoneLabels("America/New_York")
    expect(t[0]).toMatch(/^Eastern (Daylight|Standard) Time \(GMT-[45]\)$/)
    expect(t[1]).toMatch(/^Eastern Time \(GMT-[45]\)$/)
    expect(t.at(-1)).toMatch(/^GMT-[45]$/)
    for (let i = 1; i < t.length; i++) expect(t[i].length).toBeLessThan(t[i - 1].length)
  })
})

// CAL-BUG-20: the page built about 1,700 date formatters on load, for two
// time zone pickers nobody had opened (the zone list, twice), and one for
// every slot it grouped. It builds a handful now, and the list on first open.
describe("loading the page", () => {
  it("builds fewer than 10 date formatters until the time zone picker opens", async () => {
    vi.resetModules()
    const Real = Intl.DateTimeFormat
    let made = 0
    Intl.DateTimeFormat = new Proxy(Real, {
      construct(target, args) {
        made++
        return Reflect.construct(target, args)
      },
      apply(target, self, args) {
        made++
        return Reflect.apply(target, self, args)
      },
    })
    try {
      const { BookingFlow: Fresh } = await import("./BookingFlow")
      await act(async () => {
        render(<Fresh slug="sam-rivera" />)
      })
      await act(async () => {})
      expect(document.querySelector("[data-available]")).toBeTruthy()
      expect(made).toBeLessThan(10)
      expect(screen.getAllByRole("button", { name: /^Time zone:/ })).toHaveLength(1)
      const before = made
      await act(async () => fireEvent.click(screen.getByRole("button", { name: /^Time zone:/ })))
      // The list is its own chunk (zonePicker's React.lazy), which a fresh
      // import may not have in by the click's act: its fallback shows until
      // then, so the list is waited for, not read at once (it was 2 runs in 3).
      expect(await screen.findByRole("listbox", { name: "Time zones" }, { timeout: 10_000 })).toBeTruthy()
      expect(made).toBeGreaterThan(before + 100)
    } finally {
      Intl.DateTimeFormat = Real
    }
    // A fresh import of the page and its modules: slow in a full suite.
  }, 20_000)
})

// CAL-BUG-15: the confirmation said "The invite is in your email" and "Need
// to change it? Use the link in your email" when the email held no invite and
// the link can only cancel; and it hid the cancel link whenever it was sent.
describe("the confirmation", () => {
  async function bookWith(extra: Record<string, unknown>) {
    bookSlot.mockResolvedValue({ ok: true, data: { title: "Intro call", owner_name: "Sam Rivera", start: PAGE.slots[1].start, end: PAGE.slots[1].end, cancel_token: "secret-token", ...extra } })
    await toForm()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "j@example.com" } })
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
  }
  const icsText = async () => {
    const calls = (URL.createObjectURL as unknown as { mock: { calls: [Blob][] } }).mock.calls
    return calls.length ? calls[calls.length - 1][0].text() : ""
  }

  it("says the invite was emailed only when it was, and always offers the calendars and the cancel link", async () => {
    await bookWith({ emailed: true, booking_id: "b-123" })
    const page = document.querySelector("[data-booked]")!.textContent!
    expect(page).toContain("We've emailed you the invite")
    expect(page).not.toMatch(/invite is in your email|Need to change it/)
    expect(screen.getByRole("link", { name: "Add to calendar (.ics)" })).toBeTruthy()
    expect(screen.getByRole("link", { name: "Google Calendar" })).toBeTruthy()
    expect(document.querySelector("[data-cancel-link]")?.textContent).toMatch(/^To change or cancel, use the link in your email, or this one: .*\/booking\/secret-token$/)
  })

  it("keeps the cancel link on the page when nothing was emailed, and promises no email", async () => {
    await bookWith({ emailed: false, booking_id: "b-123" })
    expect(document.querySelector("[data-emailed]")).toBeNull()
    expect(document.querySelector("[data-cancel-link]")?.textContent).toMatch(/^Keep this link to change or cancel: .*\/booking\/secret-token$/)
    expect(screen.getByRole("link", { name: "Add to calendar (.ics)" })).toBeTruthy()
  })

  // gcal-7 H2b: a guest is reminded by email a day and an hour before, so the
  // promise is made only when an email went out (never on the demo).
  it("promises the reminders only when it emailed", async () => {
    await bookWith({ emailed: true, booking_id: "b-123" })
    expect(document.querySelector("[data-reminders]")?.textContent).toBe("We'll remind you a day and an hour before.")
    cleanup()
    await bookWith({ emailed: false, booking_id: "b-123" })
    expect(document.querySelector("[data-booked]")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/remind you/)
  })

  it("adds the same event as the email's invite, and never carries the cancel link", async () => {
    await bookWith({ emailed: true, booking_id: "b-123" })
    const ics = await icsText()
    expect(ics).toContain("UID:b-123@onecamp")
    expect(ics).not.toContain("UID:secret-token")
    // The cancel link is the guest's credential: never in an event that travels.
    expect(ics).not.toContain("secret-token")
    expect(screen.getByRole("link", { name: "Google Calendar" }).getAttribute("href")).not.toContain("secret-token")
  })
})

// CAL-BUG-14: a page that answers 429 says so and asks again when the server
// allows; it never says the page isn't there.
describe("too many requests", () => {
  it("says so while it waits, then shows the page", async () => {
    // The clock as well as the date (a second call while faking keeps the first's list).
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
    vi.setSystemTime(new Date("2026-10-10T08:00:00Z"))
    getBookingPage.mockReset()
    getBookingPage.mockResolvedValueOnce({ ok: false, status: 429, msg: "Too many requests from here.", retryAfter: 30 }).mockResolvedValue({ ok: true, data: PAGE })
    await act(async () => {
      render(<BookingFlow slug="sam-rivera" />)
    })
    expect(document.querySelector("[data-booking-retrying]")?.textContent).toBe("Too many requests, wait a minute.")
    expect(screen.queryByText("This booking page isn't available")).toBeNull()
    await act(async () => {
      vi.advanceTimersByTime(61_000)
    })
    await act(async () => {})
    expect(day("2026-10-12").hasAttribute("data-available")).toBe(true)
  })

  it("puts a refused booking in the server's words", async () => {
    bookSlot.mockResolvedValue({ ok: false, status: 429, msg: "Too many bookings from here. Try again later." })
    await toForm()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "j@example.com" } })
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
    expect(screen.getByRole("alert").textContent).toContain("Too many bookings from here. Try again later.")
  })
})

// PTC-10: a phone hid the page's description and the consent line under Book.
describe("on a phone", () => {
  it("keeps the page's description, three lines and then More, and the consent line", async () => {
    getBookingPage.mockResolvedValue({ ok: true, data: { ...PAGE, description: "Thirty minutes to see if OneCamp fits your team.\nBring your questions.\nWe'll look at your workflow.\nAnd your tools." } })
    await toForm()
    const text = screen.getByText(/Thirty minutes to see/)
    expect(text.className).toContain("line-clamp-3")
    expect(text.parentElement!.className).not.toContain("hidden")
    expect(screen.getByRole("button", { name: "More" })).toBeTruthy()
    expect(screen.getByText("By booking you agree to receive emails about this meeting.").className).not.toContain("hidden")
  })
})

// PTC-51: a sun dot on a day meant "fewer than four times" and said nothing.
describe("a day with few times left", () => {
  it("is explained under the month", async () => {
    await open()
    expect(document.querySelector("[data-few-left]")?.textContent).toBe("Only a few times left")
  })

  it("isn't, when every day has plenty", async () => {
    const plenty = ["09:00", "09:30", "10:00", "10:30"].map((t) => ({ start: `2026-10-12T${t}:00Z`, end: `2026-10-12T${t}:00Z` }))
    getBookingPage.mockResolvedValue({ ok: true, data: { ...PAGE, slots: plenty } })
    await open()
    expect(document.querySelector("[data-few-left]")).toBeNull()
  })
})

// S1: a calendar the server couldn't check refuses the booking as a retry, in its words.
describe("a calendar that couldn't be checked", () => {
  it("asks to try again, and keeps what was typed", async () => {
    bookSlot.mockResolvedValue({ ok: false, status: 503, msg: "Couldn't check the calendar. Try again in a moment." })
    await toForm()
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jordan" } })
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "j@example.com" } })
    await act(async () => fireEvent.click(document.querySelector("[data-book-button]")!))
    expect(screen.getByRole("alert").textContent).toContain("Couldn't check the calendar. Try again in a moment. Your details are kept.")
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Jordan")
  })
})

// gcal-7 H4w P: a team page names its hosts who accepted, under the owner's
// name; names only, never anyone's events.
describe("a team page", () => {
  it("says who hosts it with the owner", async () => {
    getBookingPage.mockResolvedValue({ ok: true, data: { ...PAGE, host_names: ["Ana", "Ben", "Cleo"] } })
    await open()
    const aside = document.querySelector("[data-host-aside]") as HTMLElement
    expect(aside.textContent).toContain("Sam Rivera")
    expect(screen.getByText("with Ana, Ben and Cleo")).toBeTruthy()
  })

  it("says nothing of hosts when it has none", async () => {
    getBookingPage.mockResolvedValue({ ok: true, data: { ...PAGE, host_names: [] } })
    await open()
    expect(screen.queryByText(/^with /)).toBeNull()
  })
})
