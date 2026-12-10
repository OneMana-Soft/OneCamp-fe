import { describe, expect, it } from "vitest"
import { rowIds } from "./rowIds"
import { messageLink } from "@/lib/utils/later"
import { parse, route } from "@/lib/conversation/route"
import type { ConversationRef } from "./types"

// A message's ids in its conversation, as each list hands its rows' toolbars (FWD-1): a thread panel's root
// names its message by the thread it heads with these, so its toolbar's actions are its row's.
const ME = "aaaa"
const conversations: [string, ConversationRef, object][] = [
  // components/channel/chanelMessage: { channelUUID, postUUID }
  ["a channel's post", { kind: "channel", id: "c1" }, { channelUUID: "c1", postUUID: "m1" }],
  // components/chat/chatMessage: { chatUUID: the other person, chatMessageID, chatGrpID }
  ["a DM's message", { kind: "dm", id: "aaaa bbbb", other: "bbbb" }, { chatUUID: "bbbb", chatGrpID: "aaaa bbbb", chatMessageID: "m1" }],
  // components/groupChat/groupChatMessage: { groupUUID, chatMessageID }
  ["a group's message", { kind: "group", id: "g1" }, { groupUUID: "g1", chatMessageID: "m1" }],
]

describe("a message's ids in its conversation", () => {
  it.each(conversations)("%s: as its list hands them", (_, conversation, want) => {
    expect(rowIds(conversation, "m1")).toEqual(want)
  })

  it.each(conversations)("%s: Save for later's link opens the message in its conversation", (_, conversation) => {
    const link = messageLink(rowIds(conversation, "m1"))
    expect(link).toBe(route({ conversation, message: "m1" }))
    expect(parse(link!, ME)).toEqual({ conversation, message: "m1" })
  })
})
