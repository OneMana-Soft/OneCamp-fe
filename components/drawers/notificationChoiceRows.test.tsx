import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { NotificationChoiceRows } from "./notificationChoiceRows"

afterEach(cleanup)

// DESIGN-REVIEWER-1 (9 Dec, uxa1 #2): the phone sheets' three level rows
// ("Everything" / "Mentions and threads you're in" / "Nothing (muted)") sat in
// a card that said only to a screen reader what they were (SheetGroup's label
// is aria-label), so a sighted person saw a bare "Everything" mid-sheet. The
// group is named on screen too, as the house's other captioned sheet groups
// are (Move to, My calendars), and keeps its name for a screen reader.
describe("the phone sheets' notification levels", () => {
  it("are named on screen by a caption over their group, which keeps its own name", () => {
    render(<NotificationChoiceRows level="all" onChoose={() => {}} />)
    const group = screen.getByRole("group", { name: "Notifications" })
    const caption = group.previousElementSibling
    expect(caption?.textContent).toBe("Notifications")
    // Said once to a screen reader: by the group's name, not the caption too.
    expect(caption?.getAttribute("aria-hidden")).toBe("true")
  })
})
