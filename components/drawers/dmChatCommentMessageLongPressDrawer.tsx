"use client"

import { useSelector } from "react-redux"
import type { RootState } from "@/store/store"
import { ReplySheet, type ReplySheetProps } from "@/components/drawers/postCommentMessageLongPressDrawer"

/**
 * A DM thread's reply on its phone page: a channel reply's sheet. UnifiedUIManager
 * hands this one no owner, so its opener's (the sheet's data) decides Edit and
 * Delete: the old drawer offered Edit to anyone and Delete to no one. The reply
 * it is (for Mark thread unread) comes from there too.
 */
export function DmChatCommentMessageLongPressDrawer(props: ReplySheetProps) {
    const held = useSelector((state: RootState) => state.ui.dmChatCommentLongPress.data)
    return <ReplySheet {...props} isOwner={props.isOwner ?? held?.isOwner} isAdmin={props.isAdmin ?? held?.isAdmin} reply={props.reply ?? held?.reply} html={props.html ?? held?.html} />
}
