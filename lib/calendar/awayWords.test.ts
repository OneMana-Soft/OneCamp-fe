import { describe, expect, it } from "vitest"
import { awayUntilWords, awayWords, dayInWords } from "@/lib/calendar/awayWords"
import { dueWhileAwayWords } from "@/components/task/dueWhileAwayWords"
import { pinTestClock } from "@/lib/testing/testClock"

// Time off where people work (calendar basecamp-37 W): the server says a
// member is away and the day they're back ("2026-12-01"); the web says it in
// the calendar's own day words, and says no day at all for one it can't read.
describe("time off in words", () => {
  pinTestClock()
  it("says a day as the calendar does, and nothing for what isn't a day", () => {
    expect(dayInWords("2026-12-01")).toBe("Tuesday 1 December")
    for (const bad of [undefined, null, "", "soon", "2026-02-30", "2026-13-01", "2026-12-01T00:00:00Z"]) expect(dayInWords(bad)).toBe("")
  })

  it("names the person by their first name and says the day they're back", () => {
    expect(awayWords("Maya Chen", "2026-12-01")).toBe("Maya is away until Tuesday 1 December.")
    expect(awayWords("", "2026-12-01")).toBe("They're away until Tuesday 1 December.")
    expect(awayWords(undefined, "2026-12-01")).toBe("They're away until Tuesday 1 December.")
  })

  it("says no day, never an invalid one, when the day back can't be read", () => {
    expect(awayWords("Maya Chen", "garbage")).toBe("Maya is away.")
    expect(awayWords("Maya Chen", undefined)).toBe("Maya is away.")
    expect(awayUntilWords("2026-12-01")).toBe("Away until Tuesday 1 December")
    for (const bad of [undefined, "", "not a day"]) expect(awayUntilWords(bad)).toBe("")
  })

  it("marks a task due while its assignee is away only when the server said so", () => {
    const maya = { user_uuid: "maya", user_name: "Maya Chen" }
    expect(dueWhileAwayWords({ due_while_away: true, task_assignee: maya })).toBe("Due while Maya is away")
    expect(dueWhileAwayWords({ due_while_away: true })).toBe("Due while they're away")
    // A guest's or a token's payload carries no due_while_away: no mark.
    expect(dueWhileAwayWords({ task_assignee: maya })).toBe("")
    expect(dueWhileAwayWords({ due_while_away: false, task_assignee: maya })).toBe("")
  })
})
