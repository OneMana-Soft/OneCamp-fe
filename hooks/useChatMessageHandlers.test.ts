import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

const dispatched: { type: string; payload: unknown }[] = []
vi.mock("react-redux", () => ({ useDispatch: () => (a: { type: string; payload: unknown }) => dispatched.push(a) }))
vi.mock("@/hooks/useFetch", () => ({ useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }) }))

const { MqttActionType } = await import("@/services/mqttService")
const { useChatMessageHandlers } = await import("@/hooks/useChatMessageHandlers")

// A forward into a DM or a group was left out of the conversation: the live
// handler skipped every message carrying a forward, though its own comment
// said forwards must land there (the sender's tab shows none of its own).
function forward(grp: string) {
  return JSON.stringify({
    type: 4,
    data: {
      type: MqttActionType.Create,
      chat_uuid: "fwd-1",
      chat_grp_id: grp,
      chat_html_text: "",
      chat_created_at: "2026-10-13T09:00:00Z",
      user_uuid: "maya",
      user_full_name: "Maya",
      chat_fwd_msg_post: { post_uuid: "p1", post_text: "<p>the numbers for Q4</p>" },
    },
  })
}

describe("a forward", () => {
  it("lands live in an open DM", () => {
    dispatched.length = 0
    const { result } = renderHook(() => useChatMessageHandlers({ userUuid: "me" }))
    result.current.handleChatMessage(forward("maya me"))
    const added = dispatched.find((a) => a.type.endsWith("/createChat"))
    expect(added).toBeTruthy()
    expect((added?.payload as { fwdPost?: { post_uuid: string } }).fwdPost?.post_uuid).toBe("p1")
  })

  it("lands live in an open group", () => {
    dispatched.length = 0
    const { result } = renderHook(() => useChatMessageHandlers({ userUuid: "me" }))
    result.current.handleChatMessage(forward("grp-hash-1"))
    const added = dispatched.find((a) => a.type.endsWith("/createGroupChat"))
    expect(added).toBeTruthy()
    expect((added?.payload as { fwdPost?: { post_uuid: string } }).fwdPost?.post_uuid).toBe("p1")
  })
})

// An edit that arrives live carries the server's time of it, and the message
// or reply says "(edited)" with it; a change that is no edit (a link preview
// taken off, chat P4) comes with none and marks nothing.
describe("a live update", () => {
  const live = (time: Record<string, unknown>) => {
    dispatched.length = 0
    const { result } = renderHook(() => useChatMessageHandlers({ userUuid: "me" }))
    result.current.handleChatMessage(JSON.stringify({
      type: 4,
      data: { type: MqttActionType.Update, chat_uuid: "m1", chat_grp_id: "maya me", chat_html_text: "<p>fixed</p>", user_uuid: "maya", chat_updated_at: time.chat },
    }))
    // A group's message: its chat_grp_id is one word.
    result.current.handleChatMessage(JSON.stringify({
      type: 4,
      data: { type: MqttActionType.Update, chat_uuid: "m2", chat_grp_id: "grp-1", chat_html_text: "<p>fixed</p>", user_uuid: "maya", chat_updated_at: time.group },
    }))
    result.current.handleChatCommentMessage(JSON.stringify({
      type: 4,
      data: { type: MqttActionType.Update, comment_uuid: "c1", message_id: "m1", chat_grp_id: "maya me", body_text: "<p>fixed</p>", user_uuid: "maya", updated_at: time.reply },
    }))
    return dispatched
      .filter((a) => /updateChatByChatId|updateGroupChatByChatId|updateChatCommentByCommentId/.test(a.type))
      .map((a) => [a.type.split("/").pop(), (a.payload as { updatedAt?: string }).updatedAt])
  }

  it("of a message, a group's message or a reply is held with the server's time of an edit", () => {
    const at = "2026-12-07T11:00:00Z"
    expect(live({ chat: at, group: at, reply: at })).toEqual([
      ["updateChatByChatId", at],
      ["updateGroupChatByChatId", at],
      ["updateChatCommentByCommentId", at],
    ])
  })

  it("marks nothing for a change that is no edit", () => {
    expect(live({})).toEqual([
      ["updateChatByChatId", undefined],
      ["updateGroupChatByChatId", undefined],
      ["updateChatCommentByCommentId", undefined],
    ])
  })
})
