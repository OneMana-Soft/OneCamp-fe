import { describe, expect, it } from "vitest"
import { configureStore } from "@reduxjs/toolkit"
import chatSlice, {
    CreateUserChatList, RemoveMessageFromChatList, RestoreMessageInChatList, UpdateMessageInChatList,
    removeChatByChatId, updateChats,
} from "@/store/slice/chatSlice"
import type { ChatInfo } from "@/types/chat"
import type { UserDMInterface } from "@/types/user"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// V-1700: a DM list row's preview follows its newest message as it arrives,
// kind included: a live system line ("Jonas is away until Friday 4
// December") marks the row's last message as the server's, and a person's
// message after it is theirs again, so the row never keeps the kind of the
// message before (components/chat/chatUserList reads chat_kind for its author).
describe("a live message in the DM list's preview", () => {
    const store = () => {
        const s = configureStore({ reducer: { chat: chatSlice.reducer } })
        s.dispatch(CreateUserChatList({
            userDmList: [{
                dm_grouping_id: "jonas me",
                dm_participants: [],
                dm_chats: [{ chat_uuid: "msg-0", chat_created_at: "2026-12-01T09:00:00Z", chat_body_text: "Morning" }],
            } as unknown as UserDMInterface],
        }))
        return s
    }
    const last = (s: ReturnType<typeof store>) => s.getState().chat.latestChatList[0].dm_chats![0]
    const live = (chatUuid: string, msg: string, kind?: string) => UpdateMessageInChatList({
        grpId: "jonas me", name: "Maya Chen", msgTime: "2026-12-01T10:00:00Z", attachments: [], chatUuid, msg, kind,
    })

    it("carries a system line's kind, and a person's message after it clears it", () => {
        const s = store()
        s.dispatch(live("line-1", "Jonas is away until Friday 4 December", "system"))
        expect(last(s).chat_kind).toBe("system")
        s.dispatch(live("msg-2", "Thanks"))
        expect(last(s).chat_body_text).toBe("Thanks")
        expect(last(s).chat_kind).toBeUndefined()
    })

    // A delete takes the row back to the message before it, as
    // hooks/useDeleteMessage dispatches it: a DM's from its loaded messages, a
    // group's from the caller's fallback. That message's kind comes with it,
    // and a refused delete's restore brings back the deleted message's own.
    const maya = { user_name: "Maya Chen", user_uuid: "maya", user_profile_object_key: "" }
    const awayLine = {
        chat_uuid: "line-1", chat_body_text: "Jonas is away until Friday 4 December",
        chat_created_at: "2026-12-01T10:00:00Z", chat_from: maya, chat_kind: "system",
    } as ChatInfo
    const oneMore = {
        chat_uuid: "msg-2", chat_body_text: "One more thing", chat_created_at: "2026-12-01T10:00:00Z", chat_from: maya,
    } as ChatInfo

    it("a delete that falls back to a system line names nobody, and a refused delete's restore names the writer again", () => {
        const s = store()
        s.dispatch(updateChats({ chatId: "jonas-chat", chats: [awayLine, oneMore] }))
        s.dispatch(live("line-1", awayLine.chat_body_text, "system"))
        s.dispatch(live("msg-2", oneMore.chat_body_text))
        s.dispatch(removeChatByChatId({ chatId: "jonas-chat", messageId: "msg-2" }))
        s.dispatch(RemoveMessageFromChatList({ grpId: "jonas me", messageId: "msg-2", chatKey: "jonas-chat" }))
        expect(last(s).chat_uuid).toBe("line-1")
        expect(last(s).chat_kind).toBe("system")
        s.dispatch(RestoreMessageInChatList({ grpId: "jonas me", message: oneMore }))
        expect(last(s).chat_uuid).toBe("msg-2")
        expect(last(s).chat_kind).toBeUndefined()
    })

    it("a group's delete that falls back to a system line names nobody", () => {
        const s = store()
        s.dispatch(live("msg-2", oneMore.chat_body_text))
        s.dispatch(RemoveMessageFromChatList({
            grpId: "jonas me", messageId: "msg-2", chatKey: "design-group", fallbackMessage: awayLine,
        }))
        expect(last(s).chat_uuid).toBe("line-1")
        expect(last(s).chat_kind).toBe("system")
    })
})

// A conversation's row in the chat list shows its newest message. Deleting the
// only loaded message left the row with an empty preview list, and the next
// message, sent or received, then threw inside the reducer: the row stopped
// moving and kept its old words (V-1735).
const first = {
  chat_uuid: "m1",
  chat_body_text: "<p>only one</p>",
  chat_created_at: "2026-12-02T09:00:00Z",
  chat_from: { user_name: "Asha", user_uuid: "", user_profile_object_key: "" },
  chat_attachments: [],
}
const next = {
  grpId: "",
  name: "Ravi",
  msg: "<p>a new one</p>",
  msgTime: "2026-12-02T09:05:00Z",
  chatUuid: "m2",
  attachments: [],
}
const row = (id: string, chats?: unknown[]) =>
  ({ dm_grouping_id: id, dm_chats: chats, dm_unread: 0, dm_participants: [], dm_notification_type: "all" }) as never

const store = (target: unknown) => {
  const s = configureStore({ reducer: { chat: chatSlice.reducer } })
  s.dispatch(CreateUserChatList({ userDmList: [row("other", [{ ...first, chat_uuid: "o1" }]), target] as never }))
  return s
}
const list = (s: ReturnType<typeof store>) => s.getState().chat.latestChatList

const expectPreviewOfNext = (s: ReturnType<typeof store>, id: string) => {
  expect(list(s)[0].dm_grouping_id).toBe(id)
  expect(list(s)[0].dm_chats).toHaveLength(1)
  expect(list(s)[0].dm_chats![0]).toMatchObject({
    chat_uuid: "m2",
    chat_body_text: "<p>a new one</p>",
    chat_created_at: "2026-12-02T09:05:00Z",
    chat_from: { user_name: "Ravi" },
  })
}

describe("a chat row's preview after its only message is deleted", () => {
  it("a DM's row shows the next message", () => {
    const s = store(row("dm1", [structuredClone(first)]))
    s.dispatch(updateChats({ chatId: "u2", chats: [structuredClone(first)] as never }))
    s.dispatch(removeChatByChatId({ chatId: "u2", messageId: "m1" }))
    s.dispatch(RemoveMessageFromChatList({ grpId: "dm1", messageId: "m1", chatKey: "u2" }))
    expect(list(s).find((d) => d.dm_grouping_id === "dm1")!.dm_chats).toEqual([])

    expect(() => s.dispatch(UpdateMessageInChatList({ ...next, grpId: "dm1" }))).not.toThrow()
    expectPreviewOfNext(s, "dm1")
  })

  it("a group's row shows the next message", () => {
    const s = store(row("g1", [structuredClone(first)]))
    s.dispatch(RemoveMessageFromChatList({ grpId: "g1", messageId: "m1", chatKey: "g1", fallbackMessage: null }))
    expect(list(s).find((d) => d.dm_grouping_id === "g1")!.dm_chats).toEqual([])

    expect(() => s.dispatch(UpdateMessageInChatList({ ...next, grpId: "g1" }))).not.toThrow()
    expectPreviewOfNext(s, "g1")
  })

  it("a row that never had a preview still takes its first message", () => {
    const s = store(row("dm2"))
    s.dispatch(UpdateMessageInChatList({ ...next, grpId: "dm2" }))
    expectPreviewOfNext(s, "dm2")
  })
})
