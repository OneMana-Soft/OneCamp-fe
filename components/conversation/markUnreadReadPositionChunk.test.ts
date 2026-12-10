import { describe, expect, it, vi } from "vitest"
import type { Toast } from "@/hooks/use-toast"
import { apiErrorMessage, apiErrorStatus } from "@/lib/utils/apiError"

// MARK UNREAD when the read position's own chunk can't load (CR-706, the lead's
// ruling on H1's residual): offline after the work's chunk came, the chunk that
// moves the read position fails. The person reads the plain words, with Try
// again, never the loader's "Failed to load chunk ...".

vi.mock("@/lib/conversation/readPosition", () => {
  throw new Error("Failed to load chunk /_next/static/chunks/readPosition.js")
})

const { markUnreadIn } = await import("@/components/conversation/markUnread")

const FAILED: Toast = { title: "Couldn't mark it unread", description: "Check your connection and try again.", variant: "destructive" }

describe("Mark unread whose read position can't load", () => {
  it("says the plain words, with Try again", async () => {
    const toast = vi.fn()
    const retry = vi.fn(() => "try-again" as unknown as Toast["action"])
    const kit = {
      dispatch: vi.fn(), toast, threadFollow: {} as never, cachedData: vi.fn() as never,
      failed: FAILED, said: apiErrorMessage, status: apiErrorStatus, retry,
    }
    await markUnreadIn(kit, { conversation: { kind: "channel", id: "ch1" } }, "p2")
    expect(toast).toHaveBeenCalledTimes(1)
    const said = toast.mock.calls[0][0] as Toast
    expect(said.title).toBe("Couldn't mark it unread")
    expect(said.description).toBe("Check your connection and try again.")
    expect(String(said.description)).not.toMatch(/chunk/i)
    expect(said.action).toBe("try-again")
    expect(kit.dispatch).not.toHaveBeenCalled()
  })
})
