import type { UnknownAction } from "@reduxjs/toolkit"
import type { RootState } from "@/store/store"
import type { ConversationRef } from "@/lib/conversation/types"
import type { LatestWindowAuthority } from "@/lib/utils/deletionTombstone"
import { isBlankDraft } from "@/lib/conversation/drafts"
import { heldOfKind, type BoxDraft, type HeldReaction, type HeldState } from "@/lib/conversation/held"
import type { ChatInfo } from "@/types/chat"
import type { PostsRes } from "@/types/post"
import type { UserProfileDataInterface } from "@/types/user"

export type { BoxDraft } from "@/lib/conversation/held"

/**
 * The conversations' store (chat A1 host, PROGRAM.md §3.6: frozen once A1
 * merges): what's held for each conversation, read by its ConversationRef
 * whichever slice holds it.
 *
 * Step 1 (A1): a reader over today's per-kind slices (channel, chat,
 * groupChat), which still hold the lists and drafts. CHAT-A1B makes this the
 * one keyed store (lists by keyOf, messages by id, an LRU over lists, drafts
 * kept across reloads) and the slices go. New readers of a conversation's
 * messages read them here (app/chatStacks.test.ts).
 *
 * slack-23 W1: each kind's adapter owns what it holds (lib/conversation/held,
 * an adapter's `held`), and every reader here is a compatibility selector
 * over it: the same answers as when this file read the slices itself, which
 * it no longer names (lib/conversation/dmAdapterOwnsState.test.ts).
 */

/** The id today's slices keep a conversation's list under: a channel's or group's id, a DM's other person. Pure. */
export function listIdOf(ref: ConversationRef): string {
  return ref.kind === "dm" ? ref.other : ref.id
}

/**
 * What a conversation's kind holds: its adapter's own state (lib/conversation/
 * adapters `held` is the same object). Read at each call, so whatever the
 * adapter holds is what every selector here answers with. Each kind's is
 * found by its kind (lib/conversation/held heldOfKind), loaded by its own
 * kind's page, so no page carries another kind's.
 */
function heldOf(ref: ConversationRef): HeldState<PostsRes | ChatInfo> {
  return heldOfKind(ref.kind)
}

/**
 * The list held for a conversation, oldest first, or undefined while none is.
 * A list emptied by deletes is still held: it takes only new answers (chat
 * B27, lib/utils/recentlyLoaded holdLoaded).
 */
export function heldRows(state: RootState, ref: ConversationRef): PostsRes[] | ChatInfo[] | undefined {
  return heldOf(ref).rows(state, listIdOf(ref)) as PostsRes[] | ChatInfo[] | undefined
}

/** Holds these rows, oldest first, as the conversation's list. */
export function holdRows(ref: ConversationRef, rows: readonly unknown[]): UnknownAction {
  return heldOf(ref).hold(listIdOf(ref), rows)
}

/**
 * Brings the fresh latest window into the held list: within its time it adds,
 * edits and deletes, and it keeps older pages and sends in flight (the slices'
 * merge reducers, lib/utils/deletionTombstone reconcileLatestWindow).
 */
export function mergeLatest(ref: ConversationRef, rows: readonly unknown[], authority: LatestWindowAuthority): UnknownAction {
  return heldOf(ref).mergeLatest(listIdOf(ref), rows, authority)
}

/** Whether the list was asked to go to its end (after a send, Jump to latest). */
export function goesToEnd(state: RootState, ref: ConversationRef): boolean {
  return heldOf(ref).goesToEnd(state, listIdOf(ref))
}

/** Asks the list to go to its end, or, with false, says it went. */
export function goToEnd(ref: ConversationRef, go = true): UnknownAction {
  return heldOf(ref).goToEnd(listIdOf(ref), go)
}

/** Puts a reaction on a held message. */
export function addReaction(ref: ConversationRef, r: HeldReaction & { addedBy: UserProfileDataInterface }): UnknownAction {
  return heldOf(ref).addReaction(listIdOf(ref), r)
}

/** Gives a held reaction another emoji. */
export function changeReaction(ref: ConversationRef, r: HeldReaction): UnknownAction {
  return heldOf(ref).changeReaction(listIdOf(ref), r)
}

/** Gives a reaction made here the id the server made for it. */
export function settleReaction(ref: ConversationRef, r: { messageId: string; oldReactionId: string; newReactionId: string }): UnknownAction {
  return heldOf(ref).settleReaction(listIdOf(ref), r)
}

/** Takes a reaction off a held message. */
export function dropReaction(ref: ConversationRef, r: { messageId: string; reactionId: string }): UnknownAction {
  return heldOf(ref).dropReaction(listIdOf(ref), r)
}

/** The conversation's message box: the same object until it changes, and one empty draft for every box with none. */
export function heldDraft(state: RootState, ref: ConversationRef): BoxDraft {
  return heldOf(ref).draft(state, listIdOf(ref))
}

/**
 * Whether the conversation's box holds nothing to send: no words, picture,
 * file (uploading or done) or reply (lib/conversation/drafts isBlankDraft).
 */
export function boxIsBlank(state: RootState, ref: ConversationRef): boolean {
  const d = heldDraft(state, ref)
  return d.previews.length === 0 && isBlankDraft({ html: d.html, files: d.files, ...(d.replyToUuid ? { replyTo: { uuid: d.replyToUuid } } : {}) })
}

/**
 * The conversation's unread count as the sidebar holds it, by the
 * conversation's own id (a DM's grouping id, not its list's); none is 0.
 */
export function heldUnread(state: RootState, ref: ConversationRef): number {
  return heldOf(ref).unread(state, ref.id)
}

/** Puts these words in the conversation's message box. */
export function writeDraft(ref: ConversationRef, html: string): UnknownAction {
  return heldOf(ref).writeDraft(listIdOf(ref), html)
}

/** Takes the reply off the message box, keeping what's typed. */
export function clearDraftReply(ref: ConversationRef): UnknownAction {
  return heldOf(ref).clearReply(listIdOf(ref))
}

/** Takes a file out of the message box: its preview and, once uploaded, the upload. */
export function dropDraftFile(ref: ConversationRef, key: string): UnknownAction[] {
  return heldOf(ref).dropFile(listIdOf(ref), key)
}
