"use client"

import type { ComponentProps } from "react"
import { useSelector } from "react-redux"
import type { RootState } from "@/store/store"
import { ChatMessageLongPressDrawer } from "@/components/drawers/chatMessageLongPressDrawer"

/** A DM thread's root on its phone page: the list's sheet, as postMessageLongPressDrawer is a channel's. */
export function DmChatMessageLongPressDrawer(props: ComponentProps<typeof ChatMessageLongPressDrawer>) {
    // The root's words and face come from the sheet's own data (mobileMessage),
    // not through the shell's props, which handed on neither: Save for later
    // stored "A message" (UX review 7 Dec, A22).
    const held = useSelector((state: RootState) => state.ui.dmChatMessageLongPress.data)
    return <ChatMessageLongPressDrawer {...props} messageText={props.messageText ?? held?.messageText} preview={props.preview ?? held?.preview} inThread />
}
