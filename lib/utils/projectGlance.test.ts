import { describe, expect, it } from "vitest"
import { projectGlanceParts } from "./projectGlance"

describe("projectGlanceParts", () => {
  it("says nothing for a project with no tasks", () => {
    expect(projectGlanceParts({ open: 0, overdue: 0, dueSoon: 0, done: 0 })).toBeNull()
  })
  it("celebrates quietly when everything is done", () => {
    expect(projectGlanceParts({ open: 0, overdue: 0, dueSoon: 0, done: 3 })).toEqual([{ text: "All 3 tasks done", tone: "default" }])
  })
  it("leaves out what is zero and marks what is late", () => {
    expect(projectGlanceParts({ open: 4, overdue: 1, dueSoon: 0, done: 2 })).toEqual([
      { text: "4 open", tone: "default" },
      { text: "1 overdue", tone: "late" },
      { text: "2 done", tone: "default" },
    ])
  })
})
