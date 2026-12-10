import type { UnknownAction } from "@reduxjs/toolkit"
import type { RootState } from "@/store/store"
import type { LatestWindowAuthority } from "@/lib/utils/deletionTombstone"
import type { ConversationRef } from "@/lib/conversation/types"
import type { FilePreview } from "@/store/slice/channelSlice"
import type { AttachmentMediaReq } from "@/types/attachment"
import type { ChatInfo } from "@/types/chat"
import type { PostsRes } from "@/types/post"
import type { UserProfileDataInterface } from "@/types/user"

/**
 * What each kind of conversation holds (slack-23 W1): its messages, whether
 * its list follows the end, its message box's draft and its unread count,
 * with the actions that change them. Each kind's adapter owns its own
 * (lib/conversation/adapters: `held`), and store/conversations reads any
 * conversation through it, so no reader names a kind's slice. Lists and
 * drafts are kept by the list's id (store/conversations listIdOf: a DM's is
 * the other person), an unread count by the conversation's own id (the
 * sidebar's), as today's state keeps them.
 *
 * Each kind's is its own module (lib/conversation/channelHeld, dmHeld,
 * groupHeld; MAIN 18:5x), so a page loads only its own kind's: this one is
 * what the three share, and where each puts itself when it loads (`holds`)
 * for the readers that take any kind (`heldOfKind`). A kind's page loads its
 * module before anything reads it there (Channel/Dm/GroupConversation import
 * theirs).
 */
export interface HeldState<Row> {
  rows(state: RootState, id: string): Row[] | undefined
  hold(id: string, rows: readonly unknown[]): UnknownAction
  mergeLatest(id: string, rows: readonly unknown[], authority: LatestWindowAuthority): UnknownAction
  goesToEnd(state: RootState, id: string): boolean
  goToEnd(id: string, go: boolean): UnknownAction
  addReaction(id: string, r: HeldReaction & { addedBy: UserProfileDataInterface }): UnknownAction
  changeReaction(id: string, r: HeldReaction): UnknownAction
  settleReaction(id: string, r: { messageId: string; oldReactionId: string; newReactionId: string }): UnknownAction
  dropReaction(id: string, r: { messageId: string; reactionId: string }): UnknownAction
  draft(state: RootState, id: string): BoxDraft
  writeDraft(id: string, html: string): UnknownAction
  clearReply(id: string): UnknownAction
  dropFile(id: string, key: string): UnknownAction[]
  /** By the conversation's own id; none is 0. */
  unread(state: RootState, conversationId: string): number
}

/** A reaction on a held message: its emoji and its id, a temporary one until the server gives it one. */
export interface HeldReaction {
  messageId: string
  reactionId: string
  emojiId: string
}

/** A conversation's message box as every kind reads it: its words, its files, the message it answers. */
export interface BoxDraft {
  html: string
  /** Uploads that finished: they go with the message. */
  files: AttachmentMediaReq[]
  /** Every file in the box, uploading or done, as it shows. */
  previews: FilePreview[]
  replyToUuid?: string
  replyToAuthorName?: string
  replyToText?: string
  /** Moves each time a message that wasn't sent is put back (the editor's contentRevision). */
  restoredUnsent?: number
}

const NO_DRAFT: BoxDraft = { html: "", files: [], previews: [] }

// One reading per slice entry, so a box redraws only when its own draft changes.
const boxes = new WeakMap<object, BoxDraft>()

type HeldBox = { filesUploaded?: AttachmentMediaReq[]; replyToUuid?: string; replyToAuthorName?: string; replyToText?: string; restoredUnsent?: number }

/** A kind's slice entry for a box, read as the one draft shape (each kind's `draft`). */
export function boxOf(raw: HeldBox | undefined, html: string | undefined, previews: FilePreview[] | undefined): BoxDraft {
  if (!raw) return NO_DRAFT
  let box = boxes.get(raw)
  if (!box) {
    box = {
      html: html ?? "",
      files: raw.filesUploaded ?? NO_DRAFT.files,
      previews: previews ?? NO_DRAFT.previews,
      replyToUuid: raw.replyToUuid,
      replyToAuthorName: raw.replyToAuthorName,
      replyToText: raw.replyToText,
      restoredUnsent: raw.restoredUnsent,
    }
    boxes.set(raw, box)
  }
  return box
}

/** A DM's or a group's unread count: the sidebar's entry for it. */
export const chatUnread = (state: RootState, id: string): number => state.users.userSidebar.userChats.find((c) => c.dm_grouping_id === id)?.dm_unread ?? 0

type Kind = ConversationRef["kind"]

const byKind: Partial<Record<Kind, HeldState<PostsRes | ChatInfo>>> = {}

/** Puts a kind's held state where the readers of any kind find it; its module does, as it loads. */
export function holds<Row extends PostsRes | ChatInfo>(kind: Kind, held: HeldState<Row>): HeldState<Row> {
  byKind[kind] = held
  return held
}

/**
 * A kind's held state, the same object its module made. One that hasn't
 * loaded is a page reading a kind it never imported: said by name, never
 * answered as empty.
 */
export function heldOfKind<Row extends PostsRes | ChatInfo = PostsRes | ChatInfo>(kind: Kind): HeldState<Row> {
  const held = byKind[kind]
  if (!held) throw new Error(`lib/conversation/held: the ${kind} kind's held state isn't loaded (lib/conversation/${kind}Held)`)
  return held as HeldState<Row>
}
