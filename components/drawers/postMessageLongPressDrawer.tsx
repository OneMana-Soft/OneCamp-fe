"use client"

import type { ComponentProps } from "react"
import { useSelector } from "react-redux"
import type { RootState } from "@/store/store"
import { ChannelMessageLongPressDrawer } from "@/components/drawers/channelMessageLongPressDrawer"

/**
 * A channel thread's root, long-pressed on its phone page: the list's sheet
 * (Delete asks first, Follow thread), with no tile for the thread it is on.
 * Its props are UnifiedUIManager's, as they were.
 */
export function PostMessageLongPressDrawer(props: ComponentProps<typeof ChannelMessageLongPressDrawer>) {
    // The root's words and face come from the sheet's own data (mobileMessage),
    // not through the shell's props, which handed on neither: Save for later
    // stored "A message" (UX review 7 Dec, A22).
    const held = useSelector((state: RootState) => state.ui.postMessageLongPress.data)
    return <ChannelMessageLongPressDrawer {...props} messageText={props.messageText ?? held?.messageText} preview={props.preview ?? held?.preview} inThread />
}
