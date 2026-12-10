import { afterEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

// fluid-03: the reading ahead's code (lib/conversation/warmNext) is out of a conversation's first load; this hook asks
// for it a second after the first open, then starts it for each conversation open.
const store = { getState: () => ({}) }
const stop = vi.fn()
const startWarmNext = vi.fn<(...args: unknown[]) => () => void>(() => stop)
vi.mock("react-redux", () => ({ useStore: () => store }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }))
vi.mock("@/lib/conversation/warmNext", () => ({ startWarmNext }))

afterEach(() => {
  vi.useRealTimers()
  startWarmNext.mockClear()
  stop.mockClear()
})

describe("the reading ahead's code, loaded after the first open", () => {
  it("is not asked without you", async () => {
    vi.resetModules()
    vi.useFakeTimers()
    const { useWarmNext } = await import("@/lib/conversation/warmNextAtIdle")
    renderHook(() => useWarmNext("channel", "b", undefined, true))
    await vi.advanceTimersByTimeAsync(3_000)
    expect(startWarmNext).not.toHaveBeenCalled()
  })

  it("starts once it is in, a second after the first open and at once after, and stops when the conversation closes", async () => {
    vi.resetModules()
    vi.useFakeTimers()
    const { useWarmNext } = await import("@/lib/conversation/warmNextAtIdle")
    const first = renderHook(({ kind, id }) => useWarmNext(kind, id, "me", true), { initialProps: { kind: "channel" as "channel" | "dm", id: "a" } })
    expect(startWarmNext).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(900)
    expect(startWarmNext).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(200)
    await vi.waitFor(() => expect(startWarmNext).toHaveBeenCalledTimes(1))
    expect(startWarmNext.mock.calls[0].slice(3)).toEqual(["channel", "a", "me", true])
    first.rerender({ kind: "dm", id: "b" })
    expect(stop).toHaveBeenCalledTimes(1)
    expect(startWarmNext).toHaveBeenCalledTimes(2)
    expect(startWarmNext.mock.calls[1].slice(3)).toEqual(["dm", "b", "me", true])
    first.unmount()
    expect(stop).toHaveBeenCalledTimes(2)
  })

  it("starts nothing for a conversation closed before its code came", async () => {
    vi.resetModules()
    vi.useFakeTimers()
    const { useWarmNext } = await import("@/lib/conversation/warmNextAtIdle")
    renderHook(() => useWarmNext("channel", "a", "me", true)).unmount()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(startWarmNext).not.toHaveBeenCalled()
  })
})
