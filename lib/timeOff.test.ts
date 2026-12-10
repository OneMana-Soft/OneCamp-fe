import { describe, expect, it } from "vitest"
import { awayByPerson, awayWorkingDays, capacityAfterTimeOff, wholeDays } from "@/lib/timeOff"

const at = (d: number, h = 0, m = 0) => new Date(2026, 9, d, h, m)
// A day in the reader's own time zone, month counted from 1.
const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h)

describe("whole days", () => {
  it("stretch a span to midnight before and after", () => {
    expect(wholeDays(at(12, 10), at(14, 11))).toEqual({ start: at(12), end: at(15) })
  })
  it("treat an end at midnight as the end of the day before", () => {
    expect(wholeDays(at(12), at(15))).toEqual({ start: at(12), end: at(15) })
  })
  it("make an hour on one day that day", () => {
    expect(wholeDays(at(12, 9), at(12, 10))).toEqual({ start: at(12), end: at(13) })
  })
})

describe("working days away", () => {
  // The week of Monday 12 Oct 2026.
  const monday = at(12)
  it("count the weekdays a span covers", () => {
    expect(awayWorkingDays([{ start: at(12), end: at(15) }], monday)).toBe(3)
  })
  it("leave weekends out", () => {
    expect(awayWorkingDays([{ start: at(16), end: at(19) }], monday)).toBe(1)
  })
  it("count a day when time off covers most of it", () => {
    expect(awayWorkingDays([{ start: at(12), end: at(14) }, { start: at(14), end: at(14, 13) }], monday)).toBe(3)
    expect(awayWorkingDays([{ start: at(14, 9), end: at(14, 15) }], monday)).toBe(0)
  })
  it("count a day off marked in another time zone once, not twice", () => {
    // Midnight to midnight five and a half hours away: 13.5 hours of one of
    // the reader's days and 10.5 of the next.
    expect(awayWorkingDays([{ start: at(13, 10, 30), end: at(14, 10, 30) }], monday)).toBe(1)
  })
  it("count nothing outside the week", () => {
    expect(awayWorkingDays([{ start: at(5), end: at(10) }], monday)).toBe(0)
  })
})

describe("capacity after time off", () => {
  it("takes the days' share", () => {
    expect(capacityAfterTimeOff(5, 0)).toBe(5)
    expect(capacityAfterTimeOff(5, 2)).toBe(3)
    expect(capacityAfterTimeOff(10, 1)).toBe(8)
    expect(capacityAfterTimeOff(5, 5)).toBe(0)
  })
})

// V-1704: the one grouping of time off by person, which the workload's weeks and the projects' Lineup both read.
describe("awayByPerson", () => {
  it("groups time off by person, each one's spans in the order the server sent them", () => {
    const bob1 = { user_uuid: "bob", start: local(2026, 10, 12).toISOString(), end: local(2026, 10, 15).toISOString() }
    const alice = { user_uuid: "alice", start: local(2026, 10, 17).toISOString(), end: local(2026, 10, 26).toISOString() }
    const bob2 = { user_uuid: "bob", start: local(2026, 11, 2).toISOString(), end: local(2026, 11, 3).toISOString() }
    const away = awayByPerson({ away: [bob1, alice, bob2] })
    expect([...away.keys()]).toEqual(["bob", "alice"])
    expect(away.get("bob")).toEqual([
      { start: local(2026, 10, 12), end: local(2026, 10, 15) },
      { start: local(2026, 11, 2), end: local(2026, 11, 3) },
    ])
    expect(away.get("alice")).toEqual([{ start: local(2026, 10, 17), end: local(2026, 10, 26) }])
  })

  it("has nobody away when the server sends no time off", () => {
    expect(awayByPerson({}).size).toBe(0)
    expect(awayByPerson({ away: [] }).size).toBe(0)
  })
})
