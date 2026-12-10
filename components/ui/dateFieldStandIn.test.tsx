import { afterEach, describe, expect, it } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import { pinTestClock } from "@/lib/testing/testClock"

import { DateField } from "./date-field"

afterEach(cleanup)
pinTestClock()

// A file of its own: the first open here must be the popover parts' first load (CR-685 F2). The stand-in
// trigger toggles on what it shows (open with its picker in), as popoverOnDemand's does, so a second press
// while the parts load, with the field still reading closed, keeps it opening.
describe("a date field pressed twice before its popover's parts land", () => {
  it("still opens once they land", { timeout: 20000 }, async () => {
    render(<DateField aria-label="Due" value="2026-11-01" onChange={() => {}} />)
    const due = screen.getByRole("button", { name: "Due, Sun 1 Nov 2026" })
    fireEvent.click(due)
    fireEvent.click(due)
    const grid = await screen.findByRole("grid", {}, { timeout: 8000 })
    expect(grid.closest('[data-overlay="float"]')).toBeTruthy()
  })
})
