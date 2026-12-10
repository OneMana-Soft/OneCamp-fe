import { boxOf, chatUnread, holds, type HeldState } from "@/lib/conversation/held"
import {
  clearGroupChatReplyTarget, createGroupChatReactionChatId, createOrUpdateGroupChatBody, deleteGroupChatPreviewFiles, mergeGroupChats, removeGroupChatReactionByChatId,
  removeGroupChatUploadedFiles, updateGroupChatReactionByChatId, updateGroupChatReactionId, updateGroupChats, updateGroupChatScrollToBottom,
} from "@/store/slice/groupChatSlice"
import type { ChatInfo } from "@/types/chat"

/**
 * What a group holds (lib/conversation/held), its own module so only a
 * group's page loads it (slack-23 W1, MAIN 18:5x): a channel's or a DM's page
 * never carries it. Its list, draft and unread count are kept by the group's id.
 */
export const groupHeld: HeldState<ChatInfo> = holds("group", {
  rows: (s, id) => s.groupChat.chatMessages[id],
  hold: (id, rows) => updateGroupChats({ grpId: id, chats: rows as ChatInfo[] }),
  mergeLatest: (id, rows, authority) => mergeGroupChats({ grpId: id, chats: rows as ChatInfo[], ...authority }),
  goesToEnd: (s, id) => !!s.groupChat.chatScrollToBottom[id]?.shouldScrollToBottom,
  goToEnd: (id, go) => updateGroupChatScrollToBottom({ grpId: id, scrollToBottom: go }),
  addReaction: (id, r) => createGroupChatReactionChatId({ grpId: id, ...r }),
  changeReaction: (id, r) => updateGroupChatReactionByChatId({ grpId: id, ...r }),
  settleReaction: (id, r) => updateGroupChatReactionId({ grpId: id, ...r }),
  dropReaction: (id, r) => removeGroupChatReactionByChatId({ grpId: id, ...r }),
  draft: (s, id) => {
    const d = s.groupChat.chatInputState[id]
    return boxOf(d, d?.chatBody, d?.filesPreview)
  },
  writeDraft: (id, html) => createOrUpdateGroupChatBody({ grpID: id, body: html }),
  clearReply: (id) => clearGroupChatReplyTarget({ grpId: id }),
  dropFile: (id, key) => [deleteGroupChatPreviewFiles({ grpId: id, key }), removeGroupChatUploadedFiles({ grpId: id, key })],
  unread: chatUnread,
})
