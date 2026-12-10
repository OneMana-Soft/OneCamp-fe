import { afterEach, describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"

// Later's remind() toasts the time it set; { quiet: true } leaves the words to its caller, as save's
// does: the Inbox's snooze speaks with its own Undo toast (MAIN 18:1x 2 Dec). It is how the snooze
// reaches Later's service, through useLater, the service's one importer (app/inboxSnoozeLazy.test).
// MAIN 18:2x: the quiet path still saves the time (the same request the snooze sent itself before)
// and still says a failure in the request layer's words, and rejects, so the snooze puts its row back.
const toasts: { title?: string; description?: string; variant?: string }[] = []
vi.mock("@/hooks/use-toast", () => {
  const toast = (t: { title?: string; description?: string; variant?: string }) => {
    toasts.push(t)
    return { id: String(toasts.length), dismiss: () => {}, update: () => {} }
  }
  return { toast, useToast: () => ({ toast }) }
})

const { default: axiosInstance } = await import("@/lib/axiosInstance")
const { PostEndpointUrl } = await import("@/services/endPoints")
const { errorToastCopy } = await import("@/lib/utils/errorToast")
const { useLaterActions } = await import("@/hooks/useLater")
const AT = new Date(Date.now() + 2 * 86_400_000)

/** What the server was sent to /later/update, and its one answer to every request. */
const updates: unknown[] = []
function serverAnswers(status: number, data: unknown) {
  const previous = axiosInstance.defaults.adapter
  axiosInstance.defaults.adapter = async (config) => {
    if (config.url?.endsWith(PostEndpointUrl.LaterUpdate)) updates.push(typeof config.data === "string" ? JSON.parse(config.data) : config.data)
    const res = { data, status, statusText: String(status), headers: {}, config }
    if (status < 400) return res as never
    const { AxiosError } = await import("axios")
    throw new AxiosError("Request failed", String(status), config, undefined, res as never)
  }
  return () => {
    axiosInstance.defaults.adapter = previous
  }
}

let restore: () => void = () => {}
afterEach(() => {
  restore()
  toasts.length = 0
  updates.length = 0
  vi.useRealTimers()
})

describe("Later's remind()", () => {
  it("sets the time and says so", async () => {
    restore = serverAnswers(200, { data: { id: "l-1", remind_at: AT.toISOString() } })
    const { result } = renderHook(() => useLaterActions())
    await act(() => result.current.remind("l-1", AT))
    expect(updates).toEqual([{ id: "l-1", remind_at: AT.toISOString() }])
    expect(toasts).toEqual([expect.objectContaining({ title: expect.stringMatching(/^Reminder set: \S/) })])
  })

  it("asked to be quiet, still saves the time, and its clearing, and leaves the words to its caller", async () => {
    restore = serverAnswers(200, { data: { id: "l-1" } })
    const { result } = renderHook(() => useLaterActions())
    await act(() => result.current.remind("l-1", AT, { quiet: true }))
    await act(() => result.current.remind("l-1", null, { quiet: true }))
    expect(updates).toEqual([
      { id: "l-1", remind_at: AT.toISOString() },
      { id: "l-1", clear_remind: true },
    ])
    expect(toasts).toEqual([])
  })

  it("asked to be quiet, still fails out loud: the request layer's words, and a rejection for its caller", async () => {
    // The request layer says a write's failure a task later (lib/http/writeFailure): the timers are held.
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    restore = serverAnswers(500, { msg: "The disk is full" })
    const { result } = renderHook(() => useLaterActions())
    let failed: unknown = null
    await act(async () => {
      await result.current.remind("l-1", AT, { quiet: true }).catch((e: unknown) => {
        failed = e
      })
    })
    await vi.runOnlyPendingTimersAsync()
    expect(failed).toBeInstanceOf(Error)
    expect(updates).toEqual([{ id: "l-1", remind_at: AT.toISOString() }])
    expect(toasts).toEqual([{ variant: "destructive", ...errorToastCopy(500, "The disk is full") }])
  })
})
