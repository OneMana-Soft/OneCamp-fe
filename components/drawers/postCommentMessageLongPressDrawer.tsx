"use client"

import { usePathname } from "next/navigation"
import { useSelector } from "react-redux"
import type { RootState } from "@/store/store"
import { MessageActionSheet } from "@/components/drawers/messageActionSheet"
import { useSheetUnread } from "@/components/conversation/sheetUnread"

export interface ReplySheetProps {
    drawerOpenState: boolean
    setOpenState: (state: boolean) => void
    onAddEmoji: () => void
    copyTextToClipboard: () => void
    editMessage: () => void
    deleteMessage: () => void
    handleEmojiClick: (emojiId: string) => void
    isAdmin?: boolean
    isOwner?: boolean
    /** Its thread's root and its own id, for Mark thread unread. */
    reply?: { root: string; id: string }
    /** Its text (HTML), for Add as a request (a member's; the reply is quoted as the comment it is). */
    html?: string
}

/**
 * A thread's reply, long-pressed on its phone page: the list's sheet with
 * what a reply takes (reactions, Copy text, Mark thread unread, Add as a
 * request, and its author's Edit and Delete, which asks first).
 */
export function ReplySheet({ drawerOpenState, setOpenState, onAddEmoji, copyTextToClipboard, editMessage, deleteMessage, handleEmojiClick, isAdmin, isOwner, reply, html }: ReplySheetProps) {
    const unread = useSheetUnread(undefined, reply)
    // A reply is read on its thread's page, so that page is its way back.
    const path = usePathname()
    const quoted = reply ? { html, message: { commentUUID: reply.id, link: path?.startsWith("/app/") ? path : undefined } } : null
    return (
        <MessageActionSheet
            open={drawerOpenState}
            onOpenChange={setOpenState}
            onAddEmoji={onAddEmoji}
            handleEmojiClick={handleEmojiClick}
            copyText={copyTextToClipboard}
            editMessage={editMessage}
            deleteMessage={deleteMessage}
            isOwner={isOwner}
            isAdmin={isAdmin}
            unread={unread}
            quoted={quoted}
        />
    )
}

/**
 * A channel thread's reply. Its props are UnifiedUIManager's, as they were;
 * the reply it is comes from the sheet's data (mobileMessage), so the shell,
 * on every route, carries nothing for it.
 */
export function PostCommentMessageLongPressDrawer(props: ReplySheetProps) {
    const held = useSelector((state: RootState) => state.ui.postCommentLongPress.data)
    return <ReplySheet {...props} reply={props.reply ?? held?.reply} html={props.html ?? held?.html} />
}
