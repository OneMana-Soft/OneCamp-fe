import type { ConversationRef } from "@/lib/conversation/types"

/** The ids a message's toolbar names it by (components/MessageDesktopHover). */
export interface RowIds {
  channelUUID?: string
  postUUID?: string
  /** A DM's other person, never the message. */
  chatUUID?: string
  /** A DM's grouping id (both people's ids, sorted). */
  chatGrpID?: string
  groupUUID?: string
  /** A DM's or a group's message. */
  chatMessageID?: string
}

/**
 * A message's ids in its conversation, as each list hands its rows' toolbars
 * (chanelMessage, chatMessage, groupChatMessage): a channel's post with its
 * channel; a DM's message by its id, with the other person and the pair's
 * grouping id; a group's message by its id, with its group. Forward, Save for
 * later, Copy link, Make a task and Save to memory name the message by these.
 * A thread panel's root handed its DM or group message's id as the other
 * person, and named no message: it offered none of them (FWD-1). Pure.
 * The three lists build their rows' ids with it too (CR-899): a row and its
 * thread's root name their message by one rule, not by two copies kept alike.
 */
export function rowIds(conversation: ConversationRef, messageId: string): RowIds {
  switch (conversation.kind) {
    case "channel":
      return { channelUUID: conversation.id, postUUID: messageId }
    case "dm":
      return { chatUUID: conversation.other, chatGrpID: conversation.id, chatMessageID: messageId }
    case "group":
      return { groupUUID: conversation.id, chatMessageID: messageId }
  }
}
