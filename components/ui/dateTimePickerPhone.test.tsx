import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

const phone = vi.hoisted(() => ({ sheet: false }))
vi.mock("@/components/ui/overlayMode", async (actual) => ({ ...(await actual<object>()), useSheetMode: () => phone.sheet }))

import { DateTimePicker } from "./date-time-picker"

afterEach(() => {
  cleanup()
  phone.sheet = false
})

const open = () => {
  render(<DateTimePicker value={new Date(2026, 9, 15, 9, 30)} onChange={vi.fn()} aria-label="Start" />)
  const trigger = screen.getByRole("button", { name: /^Start, / })
  fireEvent.click(trigger)
  const grid = screen.getByRole("grid")
  const day = within(grid).getAllByRole("gridcell").find((d) => d.textContent === "20")!
  const back = document.querySelector<HTMLElement>('[name="previous-month"]')!
  return { trigger, day, back }
}

// UX review 7 Dec, A33: on a phone the event form's date and time picker had 32px days, 24px arrows, 28px
// times and a 13px field (iOS zooms the page into it). In a sheet its month is the sheet's (SHEET_MONTH, a
// date field's), and under a finger every row is 44px and the field 16px.
describe("the date and time picker under a finger", () => {
  pinTestClock(new Date(2026, 9, 15, 10, 0))

  it("takes the sheet's month on a phone: 44px days and arrows", () => {
    phone.sheet = true
    const { day, back } = open()
    expect(day.className).toContain("size-11")
    expect(back.className).toContain("size-11")
  })

  it("keeps the computer's month in a popover", () => {
    const { day } = open()
    expect(day.className).not.toContain("size-11")
  })

  it("gives the trigger, the typed field and every time a finger's 44px, and the field 16px on a phone", () => {
    const { trigger } = open()
    expect(trigger.className).toContain("pointer-coarse:h-11")
    const field = screen.getByRole("textbox", { name: "Type a date and time" })
    expect(field.className).toContain("pointer-coarse:h-11")
    expect(field.className).toContain("max-sm:text-base")
    const times = screen.getAllByRole("option")
    expect(times.length).toBeGreaterThan(0)
    for (const t of times) expect(t.className).toContain("pointer-coarse:h-11")
  })

  // DESIGN-REVIEWER-1 (9 Dec, uxa3 #1): the phone's time list ran from 4px to 386px, its chosen time's
  // tint and bar against the screen's edge while the typed field sat 12px in, and it kept the computer's
  // 160px window, so 44px rows showed three and a half of 96 times. Under a finger its rows line up with
  // the field and its window shows five.
  it("lines the times up with the typed field under a finger, in a window of five", () => {
    open()
    const list = screen.getByRole("listbox", { name: "Time" })
    expect(list.className).toContain("pointer-coarse:px-3")
    expect(list.className).toContain("pointer-coarse:h-56")
  })
})
