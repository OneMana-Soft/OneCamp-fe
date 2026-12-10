import { describe, expect, it } from "vitest"
import { reportAnswerCSV } from "./reportCSV"
import type { Report } from "./reports"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// The server leaves a report's hours out when it couldn't read the time logged (Report.Hours is omitzero). The
// CSV keeps its Hours column, blank, so its columns don't depend on whether one read failed.
describe("a report's CSV", () => {
  const report = { weeks: ["2026-09-28", "2026-10-05"], done: [3, 1], added: [2, 4], projects: [], people: [], priorities: [], all_projects: [] } as unknown as Report
  const name = () => ""
  const blank = "Week starting,Done,Added,Hours\n2026-09-28,3,2,\n2026-10-05,1,4,\n"

  it("keeps the Hours column, blank, when the hours couldn't be read", () => {
    expect(reportAnswerCSV(report, name, ["weeks"])).toBe(blank)
    expect(reportAnswerCSV({ ...report, hours: null }, name, ["weeks"])).toBe(blank)
  })

  it("writes the hours it read", () => {
    expect(reportAnswerCSV({ ...report, hours: [1.5, 0] }, name, ["weeks"])).toBe("Week starting,Done,Added,Hours\n2026-09-28,3,2,1.5\n2026-10-05,1,4,0\n")
  })
})
