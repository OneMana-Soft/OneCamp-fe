import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Shift+Esc's read of one conversation, outside the Inbox (lib/keys/chatKeys
 * "read-all"): its seen write goes where its own Mark as read sends it, and a
 * DM's goes through its other person, found from the signed-in person's cached
 * profile when it is read. Its counts clear in the cached lists once the
 * server has the write, and not when it fails, as services/channelService
 * markChannelSeen and hooks/useChatReceipts markChatSeen do; the hold and the
 * sidebar's counts go at once, as the rows' own Mark as read.
 */

const { post, profile, released, cleared } = vi.hoisted(() => ({
  post: vi.fn(() => Promise.resolve()),
  profile: { me: "me-1" as string | undefined },
  released: vi.fn(),
  cleared: vi.fn(),
}))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post } }))
vi.mock("@/lib/swrMutate", () => ({ cachedData: () => (profile.me ? { data: { user_uuid: profile.me } } : undefined) }))
vi.mock("@/lib/conversation/unreadHold", () => ({ releaseUnread: released }))
vi.mock("@/services/unreadCache", () => ({ clearChannelUnread: cleared, clearChatUnread: cleared }))

const { readConversation } = await import("@/lib/conversation/readConversation")

describe("reading one conversation, as its own Mark as read does", () => {
  const dispatch = vi.fn()
  beforeEach(() => {
    profile.me = "me-1"
    for (const f of [released, cleared, dispatch]) f.mockClear()
    post.mockReset()
    post.mockImplementation(() => Promise.resolve())
  })

  it("sends a channel's, a DM's (through its other person) and a group's seen write, and clears its counts once the server has it", async () => {
    let answer: () => void = () => {}
    const sent = new Promise<void>((resolve) => (answer = resolve))
    post.mockImplementation(() => sent)
    readConversation({ kind: "channel", id: "ch-1" }, dispatch)
    readConversation({ kind: "dm", id: "me-1 other-1" }, dispatch)
    readConversation({ kind: "dm", id: "other-2 me-1" }, dispatch)
    readConversation({ kind: "group", id: "grp-1" }, dispatch)
    expect(post.mock.calls.map((c) => (c as unknown[])[0])).toEqual(["/ch/markSeen/ch-1", "/dm/seen/other-1", "/dm/seen/other-2", "/groupChat/seen/grp-1"])
    expect(released.mock.calls.map((c) => c[0])).toEqual(["ch-1", "me-1 other-1", "other-2 me-1", "grp-1"])
    expect(dispatch).toHaveBeenCalledTimes(4)
    // The cached lists say read only once the server does.
    expect(cleared).not.toHaveBeenCalled()
    answer()
    await vi.waitFor(() => expect(cleared.mock.calls.map((c) => c[0])).toEqual(["ch-1", "me-1 other-1", "other-2 me-1", "grp-1"]))
  })

  it("leaves the cached counts when the write fails, silently", async () => {
    post.mockImplementation(() => Promise.reject(new Error("offline")))
    readConversation({ kind: "channel", id: "ch-1" }, dispatch)
    readConversation({ kind: "group", id: "grp-1" }, dispatch)
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(cleared).not.toHaveBeenCalled()
    expect([released, dispatch].map((f) => f.mock.calls.length)).toEqual([2, 2])
  })

  it("leaves a DM as it is when who is signed in isn't known: its other person can't be told", () => {
    profile.me = undefined
    readConversation({ kind: "dm", id: "me-1 other-1" }, dispatch)
    expect([post, released, cleared, dispatch].map((f) => f.mock.calls.length)).toEqual([0, 0, 0, 0])
    readConversation({ kind: "group", id: "grp-1" }, dispatch)
    expect(post).toHaveBeenCalledTimes(1)
  })
})
