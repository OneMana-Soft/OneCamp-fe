import { cleanup, render } from "@testing-library/react"
import { existsSync, readFileSync } from "fs"
import { afterEach, describe, expect, it } from "vitest"
import { firstScreen } from "../../scripts/fluidity/reach.mjs"
import type { GuestTaskCard } from "@/services/guestService"
import { GuestCard } from "./GuestReview"
import { pinTestClock } from "@/lib/testing/testClock"

afterEach(cleanup)

// Guests see no away state (calendar basecamp-37, F2): the server never sends a
// guest due_while_away, and the guest's task row neither shows a mark for it nor
// ships the code that would draw one. Only the members' rows import that code.
describe("a guest's task row and time off", () => {
  pinTestClock()
  it("shows the due date and no away mark, even when a payload carries due_while_away", () => {
    const task = {
      id: "t1",
      name: "Write the launch announcement",
      status: "inProgress",
      status_label: "In progress",
      due_date: "2026-12-02",
      assignee: "Maya Chen",
      comment_count: 0,
      due_while_away: true,
      task_assignee: { user_uuid: "maya", user_name: "Maya Chen" },
    } as GuestTaskCard
    const { container } = render(<GuestCard task={task} opened={false} showComments={false} canReview={false} onOpen={() => {}} onReview={async () => null} />)
    expect(container.querySelector("[data-due]")).not.toBeNull()
    expect(container.querySelector("[data-due-away]")).toBeNull()
    expect(container.innerHTML).not.toMatch(/Due while .* away/)
  })

  it("ships no away code on the guest project page's first screen", () => {
    const reached = [...(firstScreen("app/guest/p/[token]/page.tsx") as Map<string, string | null>).keys()]
    expect(reached).toContain("components/guest/GuestReview.tsx")
    expect(reached).toContain("components/task/DueLabel.tsx")
    const away = reached.filter((f) => /\.[jt]sx?$/.test(f) && existsSync(f) && /due_while_away|data-due-away/.test(readFileSync(f, "utf8")))
    expect(away).toEqual([])
  })
})
