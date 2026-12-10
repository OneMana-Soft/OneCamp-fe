import { describe, expect, it } from "vitest"

import { topModifierList } from "@/lib/search/query"
import { DATE_FIELDS, DATE_PRESETS, hasDate, modifierLabel } from "@/lib/search/queryChips"

const labels = (text: string) => topModifierList(text).map(modifierLabel)

describe("what a filter chip says", () => {
  it("reads each modifier as a person would say it", () => {
    expect(labels("launch from:@sam in:#launch")).toEqual(["From @sam", "In #launch"])
    expect(labels("from:me type:doc -type:task")).toEqual(["From me", "Only docs", "No tasks"])
    expect(labels("on:today during:past_7_days before:2026-10-01")).toEqual(["Today", "Past 7 days", "Before 1 Oct 2026"])
    expect(labels(`-from:@ana in:"Q4 launch" title:onboarding`)).toEqual(["Not from @ana", "In Q4 launch", "Title has “onboarding”"])
    // A field the chips have no words for reads as written (status: has its own, asana-13).
    expect(labels("estimate:3")).toEqual(["estimate: 3"])
  })

  it("offers dates that every replace the one there", () => {
    for (const p of DATE_PRESETS) expect(DATE_FIELDS).toContain(p.field)
    expect(hasDate(topModifierList("launch after:-7d"))).toBe(true)
    expect(hasDate(topModifierList("launch from:@sam"))).toBe(false)
  })
})

// asana-13: a task's fields read as words on their chips.
describe("task field chips", () => {
  it("says status, priority, assignee, project and is: as words", () => {
    const label = (t: string) => modifierLabel(topModifierList(t)[0])
    expect(label("status:in_progress")).toBe("Status in progress")
    expect(label("status:inProgress")).toBe("Status in progress")
    expect(label("priority:urgent")).toBe("Priority urgent")
    expect(label("priority:>=high")).toBe("Priority high or higher")
    expect(label("priority:<medium")).toBe("Priority below medium")
    expect(label("assignee:@sam")).toBe("Assigned to @sam")
    expect(label(`project:"Q4 launch"`)).toBe("Project Q4 launch")
    expect(label("is:open")).toBe("Open tasks")
    expect(label("is:thread")).toBe("Is thread")
    expect(label("-status:done")).toBe("Not status done")
  })
})
