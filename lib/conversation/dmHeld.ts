import { boxOf, chatUnread, holds, type HeldState } from "@/lib/conversation/held"
import {
  clearChatReplyTarget, createChatReactionChatId, createOrUpdateChatBody, deleteChatPreviewFiles, mergeChats, removeChatReactionByChatId, removeChatUploadedFiles,
  updateChatReactionByChatId, updateChatReactionId, updateChats, updateChatScrollToBottom,
} from "@/store/slice/chatSlice"
import type { ChatInfo } from "@/types/chat"

/**
 * What a DM holds (lib/conversation/held), its own module so only a DM's page
 * loads it (slack-23 W1, MAIN 18:5x): a channel's or a group's page never
 * carries it. Its list and draft are kept by the other person's id, its
 * unread count by the DM's own.
 */
export const dmHeld: HeldState<ChatInfo> = holds("dm", {
  rows: (s, id) => s.chat.chatMessages[id],
  hold: (id, rows) => updateChats({ chatId: id, chats: rows as ChatInfo[] }),
  mergeLatest: (id, rows, authority) => mergeChats({ chatId: id, chats: rows as ChatInfo[], ...authority }),
  goesToEnd: (s, id) => !!s.chat.chatScrollToBottom[id]?.shouldScrollToBottom,
  goToEnd: (id, go) => updateChatScrollToBottom({ chatId: id, scrollToBottom: go }),
  addReaction: (id, r) => createChatReactionChatId({ chatId: id, ...r }),
  changeReaction: (id, r) => updateChatReactionByChatId({ chatId: id, ...r }),
  settleReaction: (id, r) => updateChatReactionId({ chatId: id, ...r }),
  dropReaction: (id, r) => removeChatReactionByChatId({ chatId: id, ...r }),
  draft: (s, id) => {
    const d = s.chat.chatInputState[id]
    return boxOf(d, d?.chatBody, d?.filesPreview)
  },
  writeDraft: (id, html) => createOrUpdateChatBody({ chatUUID: id, body: html }),
  clearReply: (id) => clearChatReplyTarget({ chatUUID: id }),
  dropFile: (id, key) => [deleteChatPreviewFiles({ chatUUID: id, key }), removeChatUploadedFiles({ chatUUID: id, key })],
  unread: chatUnread,
})
