import { beforeEach, describe, expect, it, vi } from "vitest"
import { OWN_ERRORS } from "@/lib/axiosInstance"

/**
 * The hold a thread marked unread on this page keeps (markedUnreadHere): the
 * Inbox's reading pane, at 1280, reads a thread it shows once the list says it
 * is unread, unless the thread is held. The Threads list's own Mark unread
 * (its row's tool, and U) says unread on screen before its write is sent, so
 * the hold is set before the write, and let go when the write fails: the
 * thread is read again on the server's word, not left held.
 */

const { put } = vi.hoisted(() => ({ put: vi.fn<(url: string, body: unknown) => Promise<unknown>>() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { put } }))
vi.mock("@/lib/swrMutate", () => ({ appMutate: vi.fn(), patchCached: vi.fn() }))

const { markedUnreadHere, setThreadRead } = await import("@/lib/conversation/threadFollow")

describe("a thread marked unread on this page", () => {
  beforeEach(() => put.mockReset())

  it("is held from the moment its write is sent, and let go once it is read", async () => {
    let answer: () => void = () => {}
    put.mockImplementationOnce(() => new Promise<void>((resolve) => (answer = resolve)))
    const marking = setThreadRead("root-1", false)
    // The list re-renders unread before the server answers: the pane must already see the hold.
    expect(markedUnreadHere("root-1")).toBe(true)
    expect(put).toHaveBeenCalledWith("/chat-threads/root-1/read", { read: false }, OWN_ERRORS)
    answer()
    await marking
    expect(markedUnreadHere("root-1")).toBe(true)
    put.mockResolvedValueOnce({})
    await setThreadRead("root-1", true)
    expect(markedUnreadHere("root-1")).toBe(false)
  })

  it("is not held when its write fails, and a hold from an earlier mark stays", async () => {
    put.mockRejectedValueOnce(new Error("offline"))
    await expect(setThreadRead("root-2", false)).rejects.toThrow("offline")
    expect(markedUnreadHere("root-2")).toBe(false)
    // Marked unread before, and its read failed: still unread on the server, so still held.
    put.mockResolvedValueOnce({})
    await setThreadRead("root-3", false)
    put.mockRejectedValueOnce(new Error("offline"))
    await expect(setThreadRead("root-3", true)).rejects.toThrow("offline")
    expect(markedUnreadHere("root-3")).toBe(true)
    // A second mark that fails leaves the first one's hold.
    put.mockRejectedValueOnce(new Error("offline"))
    await expect(setThreadRead("root-3", false)).rejects.toThrow("offline")
    expect(markedUnreadHere("root-3")).toBe(true)
  })
})
