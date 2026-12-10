import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { CustomRepeatSheet } from "./customRepeatSheet"
import { customFor } from "@/lib/calendar/repeat"
import { pinTestClock } from "@/lib/testing/testClock"

// Custom repeat is drawn (repeatControl) inside the event's form (eventForm, in New event's <form> and the
// event panel's edit <form>), and React carries its own form's submit through the dialog's portal to the
// event's (CODE-REVIEWER-894, 9 Dec): Done made the event with the rule from before the pick. The dialog's
// edge stops it.
pinTestClock()
afterEach(cleanup)
const tue = new Date(2026, 9, 13, 10, 0)

describe("Custom repeat inside the event's form", () => {
  it("Done sets the repeat and never sends the event's form", async () => {
    const outer = vi.fn((e: React.FormEvent) => e.preventDefault())
    const done = vi.fn()
    render(
      <form onSubmit={outer}>
        <CustomRepeatSheet start={tue} initial={customFor(tue)} onDone={done} onCancel={() => {}} />
      </form>,
    )
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Done" })))
    expect({ done: done.mock.calls.length, outer: outer.mock.calls.length }).toEqual({ done: 1, outer: 0 })
  })
})
