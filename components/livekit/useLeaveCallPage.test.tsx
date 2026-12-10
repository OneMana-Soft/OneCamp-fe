import { afterEach, describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

// UX-REVIEW 7 Dec A25: Leave on a call page read window.history.length, which
// counts pages outside the app. Opened from a notification in the installed
// app, there was nothing behind the call and window.close() is ignored for a
// window no script opened: Leave did nothing. It now closes only a window a
// script opened for the call, and otherwise goes back in the app or up to the
// call's conversation (lib/navigation/back).

const router = { back: vi.fn(), replace: vi.fn(), push: vi.fn() }
let pathname = "/app/meet/ch/c0ffee00-0000-4000-8000-0000000000c1"
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => pathname }))

const { useLeaveCallPage } = await import("./useLeaveCallPage")
const { resetHistoryForTest } = await import("@/lib/navigation/back")

afterEach(() => {
  vi.restoreAllMocks()
  router.back.mockClear()
  router.replace.mockClear()
  Object.defineProperty(window, "opener", { value: null, configurable: true })
  resetHistoryForTest()
})

describe("leaving a call page", () => {
  it("opened from a notification (nothing of the app behind it): goes up to the call's conversation, even with pages before it in the tab", () => {
    resetHistoryForTest()
    // The browser's history has pages from before the app: they aren't the app's to go back to.
    vi.spyOn(window.history, "length", "get").mockReturnValue(3)
    const close = vi.spyOn(window, "close").mockImplementation(() => {})
    renderHook(() => useLeaveCallPage()).result.current()
    expect(close).not.toHaveBeenCalled()
    expect(router.back).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledWith("/app/channel/c0ffee00-0000-4000-8000-0000000000c1")
  })

  it("in a window a script opened just for the call: closes it", () => {
    Object.defineProperty(window, "opener", { value: {}, configurable: true })
    const close = vi.spyOn(window, "close").mockImplementation(() => {})
    renderHook(() => useLeaveCallPage()).result.current()
    expect(close).toHaveBeenCalledTimes(1)
    expect(router.replace).not.toHaveBeenCalled()
  })

  it("a direct message's call goes up to the conversation", () => {
    pathname = "/app/meet/chat/u-maya"
    vi.spyOn(window, "close").mockImplementation(() => {})
    renderHook(() => useLeaveCallPage()).result.current()
    expect(router.replace).toHaveBeenCalledWith("/app/chat/u-maya")
  })
})
