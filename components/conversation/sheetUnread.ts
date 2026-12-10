import { useMarkUnread } from "@/components/conversation/useMarkUnread"
import type { ConversationRef } from "@/lib/conversation/types"

/** A message's long-press sheet: a reply marks its thread unread, any other message the conversation it is in. Its host calls this and hands the sheet the row. */
export function useSheetUnread(pin?: { conversation: ConversationRef | null; messageId: string }, reply?: { root: string; id: string }) {
  return useMarkUnread(reply ? { thread: reply.root } : pin?.conversation ? { conversation: pin.conversation } : null, reply ? reply.id : pin?.messageId)
}
