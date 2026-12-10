import { describe, expect, it } from "vitest"
import { pinTestClock } from "@/lib/testing/testClock"
import { isSnoozed, queueLine } from "./triageSnooze"

// The queue's line counts what the server's count does (domain/Triage CountAwake): a request is awake
// unless a snooze holds it back now (snoozed_until IS NULL OR snoozed_until <= NOW()).
const NOW = new Date("2026-11-19T10:00:00Z")
const awake = { snoozed_until: undefined }
const later = { snoozed_until: "2026-11-19T11:00:00Z" }
const past = { snoozed_until: "2026-11-19T09:00:00Z" }

pinTestClock(NOW)

describe("isSnoozed (V-1260)", () => {
  it("is snoozed only while its time is still ahead", () => {
    expect(isSnoozed(later, NOW)).toBe(true)
    expect(isSnoozed(awake, NOW)).toBe(false)
    expect(isSnoozed(past, NOW)).toBe(false)
    expect(isSnoozed({ snoozed_until: NOW.toISOString() }, NOW)).toBe(false)
  })
})

describe("queueLine (V-1260)", () => {
  it("one awake and one snoozed: 1 waiting, 1 snoozed", () => {
    expect(queueLine([awake, later], NOW)).toBe("1 waiting, 1 snoozed")
  })
  it("all snoozed says so, none waiting", () => {
    expect(queueLine([later, later], NOW)).toBe("2 snoozed, none waiting")
  })
  it("none snoozed keeps its words; a snooze whose time has passed is awake", () => {
    expect(queueLine([awake, past], NOW)).toBe("2 waiting, oldest first")
  })
  it("an empty queue has no line", () => {
    expect(queueLine([], NOW)).toBe("")
  })
})
