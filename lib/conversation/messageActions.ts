import type { MESSAGE_WORDS } from "@/lib/conversation/messageWords"

/** The toolbar's thread word, drawn on the first load; the words' table (messageWords) takes it from here. */
export const THREAD_WORD = "Reply in thread"
export type MessageActionId = keyof typeof MESSAGE_WORDS

/** Who the person is to the message, and what its menu was handed. */
export type MessageCan = { isOwner: boolean; isAdmin?: boolean; has: Partial<Record<MessageActionId, unknown>> }

/** The menu's rule: edit is the author's, delete the author's or an admin's, any other is there where it was handed. */
export const canDo = (id: MessageActionId, c: MessageCan) => (id === "edit" ? c.isOwner : id === "delete" ? c.isOwner || !!c.isAdmin : !!c.has[id])
