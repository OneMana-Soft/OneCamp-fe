"use client"

import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { MessageActionSheet, type MessageSheetPreview } from "@/components/drawers/messageActionSheet"
import { useSheetUnread } from "@/components/conversation/sheetUnread"
import { app_channel_path } from "@/types/paths"
import { forwardPath } from "@/lib/chat/forwardSource"

interface Props {
    postUUID: string
    channelUUID: string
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
export function ChannelMessageLongPressDrawer({ drawerOpenState, setOpenState, makeTask, onAddEmoji, copyTextToClipboard, postUUID, channelUUID, editMessage, deleteMessage, isAdmin, isOwner, handleEmojiClick, onReply, messageText, preview, inThread }: Props) {
    const threadPath = `${app_channel_path}/${channelUUID}/${postUUID}`
    const pin = { conversation: { kind: "channel" as const, id: channelUUID }, messageId: postUUID }
    const unread = useSheetUnread(pin)
    return (
        <MessageActionSheet
            open={drawerOpenState}
            onOpenChange={setOpenState}
            preview={preview}
            threadPath={threadPath}
            inThread={inThread}
            forwardPath={forwardPath({ kind: "channel", channelUUID, postUUID })}
            laterTarget={{ itemType: "post", itemId: postUUID, link: threadPath, title: htmlToPreviewText(messageText) || "A message" }}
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
            unread={unread}
            followRoot={postUUID}
            linkPreviewsOf={postUUID}
        />
    )
}
