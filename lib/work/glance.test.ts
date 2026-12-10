import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GLANCE_BURST_MS, glancePath, rereadGlance } from "@/lib/work/glance"

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
})

describe("a project's glance address", () => {
  it("names the project and the reader's zone", () => {
    expect(glancePath("p1", "America/Los_Angeles")).toBe("/project/p1/glance?tz=America%2FLos_Angeles")
  })
})

describe("reading a glance again", () => {
  it("reads the project's once for a burst of its changes, after the burst", () => {
    const read = vi.fn()
    for (let i = 0; i < 5; i++) rereadGlance("p1", read)
    vi.advanceTimersByTime(GLANCE_BURST_MS - 1)
    expect(read).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(read).toHaveBeenCalledTimes(1)
    // A change after the burst is a new one.
    rereadGlance("p1", read)
    vi.advanceTimersByTime(GLANCE_BURST_MS)
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("keeps projects' bursts apart", () => {
    const one = vi.fn()
    const two = vi.fn()
    rereadGlance("p1", one)
    rereadGlance("p2", two)
    rereadGlance("p1", two)
    vi.advanceTimersByTime(GLANCE_BURST_MS)
    expect([one.mock.calls.length, two.mock.calls.length]).toEqual([1, 1])
  })
})
