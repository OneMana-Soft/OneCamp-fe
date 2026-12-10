import type { Dispatch } from "@reduxjs/toolkit"
import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { releaseUnread } from "@/lib/conversation/unreadHold"
import { clearChannelUnread, clearChatUnread } from "@/services/unreadCache"
import { cachedData } from "@/lib/swrMutate"
import { GetEndpointUrl } from "@/services/endPoints"
import { ChatPost } from "@/services/endpoints/chat"
import { resetUserChannelUnread, resetUserChatUnread } from "@/store/slice/userSlice"

/**
 * One of the person's conversations with something unread (lib/keys/chatKeys
 * unreadConversations): a channel, a DM (read through its other person) or a
 * group, by the id its count is kept under.
 */
export type UnreadConversation = { kind: "channel" | "dm" | "group"; id: string }

/**
 * Reads one conversation as its own Mark as read does (components/conversation
 * ChannelRows, ChatRows): a hold from Mark unread let go, its seen write (best
 * effort and silent, as every automatic mark), and its counts cleared, in the
 * sidebar at once and in the cached lists once the server has the write.
 * Shift+Esc's, outside the Inbox (slack-11: Slack's "Mark all messages as
 * read"); the key table loads it on the confirm.
 */
export function readConversation(c: UnreadConversation, dispatch: Dispatch): void {
  // A DM is read through its other person (lib/chat/readReceipts receiptsKey): the one of its id's two who isn't the
  // signed-in person, from their cached profile. Not knowing who is signed in, a DM can't be read so: it is left.
  let other = ""
  if (c.kind === "dm") {
    const me = cachedData<{ data?: { user_uuid?: string } }>(GetEndpointUrl.SelfProfile)?.data?.user_uuid
    if (!me) return
    const people = c.id.split(" ").filter(Boolean)
    other = people.find((p) => p !== me) ?? people[0]
  }
  releaseUnread(c.id)
  const url = c.kind === "channel" ? `${ChatPost.MarkChannelSeen}/${c.id}` : c.kind === "dm" ? `${GetEndpointUrl.DmSeen}/${other}` : `${GetEndpointUrl.GroupChatSeen}/${c.id}`
  // The cached counts clear only once the server has the write, and stay when it fails: the rule of
  // services/channelService markChannelSeen and hooks/useChatReceipts markChatSeen, which clear the same keys.
  // Not imported: their modules (channelService, readReceipts, nameList, whenOnScreen) were copied into this lazy
  // chunk and the group page's editor chunk was re-cut (modcopies REGROUP 73 against 5, slack-11 CR-860).
  const clear = c.kind === "channel" ? clearChannelUnread : clearChatUnread
  void axiosInstance.post(url, undefined, OWN_ERRORS).then(() => clear(c.id)).catch(() => {})
  if (c.kind === "channel") dispatch(resetUserChannelUnread({ ch_uuid: c.id }))
  else dispatch(resetUserChatUnread({ dm_grouping_id: c.id }))
}
