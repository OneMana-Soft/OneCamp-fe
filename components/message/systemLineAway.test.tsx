import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

// The reader is Sam; Maya's profile is the one the DM already read.
vi.mock("@/hooks/useFetch", () => ({
  useFetchOnlyOnce: (url: string) => ({
    data: url === "/user/profile" ? { data: { user_uuid: "sam", user_name: "Sam Rivera" } } : url === "/user/profile/maya" ? { data: { user_uuid: "maya", user_name: "Maya Chen" } } : undefined,
  }),
}))

const { SystemLineRow } = await import("@/components/message/systemLineRow")
const { readSystemLine } = await import("@/lib/conversation/systemLine")

afterEach(cleanup)

// Writing to someone away (calendar basecamp-37 B/W): the server writes one
// line into the DM, {"kind":"person.away","actor":<uuid>,"back":"YYYY-MM-DD"},
// and the web says it as a sentence in the calendar's day words.
describe("a person-away line", () => {
  pinTestClock()
  it("reads the day they're back from the facts", () => {
    expect(readSystemLine(JSON.stringify({ kind: "person.away", actor: "maya", back: "2026-12-01" }))).toMatchObject({ kind: "person.away", actor: "maya", back: "2026-12-01" })
  })

  it("says who is away and until when, by first name, as a quiet line with no link", () => {
    const { container } = render(<SystemLineRow html="<p>Maya Chen is away.</p>" facts={JSON.stringify({ kind: "person.away", actor: "maya", back: "2026-12-01" })} />)
    expect(screen.getByText("Maya is away until Tuesday 1 December.")).toBeTruthy()
    expect(container.querySelector("[data-system-line]")).not.toBeNull()
    expect(container.querySelector("a")).toBeNull()
  })

  it("names the reader too, when the line is about their own time off", () => {
    render(<SystemLineRow html="<p>Sam Rivera is away.</p>" facts={JSON.stringify({ kind: "person.away", actor: "sam", back: "2026-12-01" })} />)
    expect(screen.getByText("Sam is away until Tuesday 1 December.")).toBeTruthy()
  })

  it("says no day when the day back is missing or unreadable, never an invalid date", () => {
    const { container } = render(<SystemLineRow html="<p>Maya Chen is away.</p>" facts={JSON.stringify({ kind: "person.away", actor: "maya", back: "someday" })} />)
    expect(container.textContent).toBe("Maya is away.")
    expect(container.textContent).not.toMatch(/invalid/i)
  })

  it("draws a kind it doesn't know as the server's words, as before", () => {
    const { container } = render(<SystemLineRow html="<p>Maya did something new.</p>" facts={JSON.stringify({ kind: "person.new_thing", actor: "maya", back: "2026-12-01" })} />)
    expect(container.textContent).toBe("Maya did something new.")
  })
})
