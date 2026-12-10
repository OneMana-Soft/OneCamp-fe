/**
 * A system line's kind, and the one test for it: a row is a system line when
 * its post_kind or chat_kind is "system". The rest of what a system line is,
 * its facts and where it leads, is in lib/conversation/systemLine, which
 * re-exports these two, so this is their only definition.
 *
 * This file imports nothing, on purpose: the DM list
 * (components/chat/chatUserList) is in the chat layout's first load and only
 * needs to know whether a row's last message is a system line. Importing
 * systemLine there would pull the conversation route helpers into the first
 * load of every chat page.
 */

/** The kind the server writes on a system line's row. */
export const SYSTEM_KIND = "system"

/** Whether a row's kind is a system line's. Pure. */
export function isSystemLine(kind: string | null | undefined): boolean {
  return kind === SYSTEM_KIND
}
