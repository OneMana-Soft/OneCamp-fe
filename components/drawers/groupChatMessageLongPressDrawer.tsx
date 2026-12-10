"use client"

import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { MessageActionSheet, type MessageSheetPreview } from "@/components/drawers/messageActionSheet"
import { useSheetUnread } from "@/components/conversation/sheetUnread"
import { app_grp_chat_path } from "@/types/paths"
import { forwardPath } from "@/lib/chat/forwardSource"

interface Props {
    grpId: string
    chatUUID: string
    drawerOpenState: boolean
    setOpenState: (state: boolean) => void
    /** Opens the task form drafted from this message. */
    makeTask?: () => void
    onAddEmoji: () => void
    copyTextToClipboard: () => void
    editMessage: () => void
    deleteMessage: () => void
    handleEmojiClick: (emojiId: string) => void
    // Arms the composer for a Discord-style inline reply (distinct from
    // "Thread", which opens the message's thread view).
    onReply?: () => void
    isOwner?: boolean
    isAdmin?: boolean
    messageText?: string
    /** The pressed message, lifted above the sheet (C61). */
    preview?: MessageSheetPreview | null
    /** The thread's root on its own phone page (the thread page's drawers). */
    inThread?: boolean
}

/** A message's actions on a phone: the v3 sheet (components/drawers/messageActionSheet). */
export function GroupChatMessageLongPressDrawer({ drawerOpenState, setOpenState, makeTask, onAddEmoji, copyTextToClipboard, grpId, chatUUID, editMessage, deleteMessage, isAdmin, isOwner, handleEmojiClick, onReply, messageText, preview, inThread }: Props) {
    const threadPath = `${app_grp_chat_path}/${grpId}/${chatUUID}`
    const pin = { conversation: { kind: "group" as const, id: grpId }, messageId: chatUUID }
    const unread = useSheetUnread(pin)
    return (
        <MessageActionSheet
            open={drawerOpenState}
            onOpenChange={setOpenState}
            preview={preview}
            threadPath={threadPath}
            inThread={inThread}
            // A group's message, read and forwarded as one (CODE-REVIEWER-886 N1).
            forwardPath={forwardPath({ kind: "group", messageId: chatUUID })}
            laterTarget={{ itemType: "chat", itemId: chatUUID, link: threadPath, title: htmlToPreviewText(messageText) || "A message" }}
            onReply={onReply}
            onAddEmoji={onAddEmoji}
            handleEmojiClick={handleEmojiClick}
            makeTask={makeTask}
            copyText={copyTextToClipboard}
            editMessage={editMessage}
            deleteMessage={deleteMessage}
            isOwner={isOwner}
            isAdmin={isAdmin}
            messageText={messageText}
            pin={pin}
            linkPreviewsOf={chatUUID}
            unread={unread}
            followRoot={chatUUID}
        />
    )
}
