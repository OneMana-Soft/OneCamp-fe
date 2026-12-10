"use client"

import { useEffect, useMemo } from "react"
import { useDispatch, useSelector, useStore } from "react-redux"
import { ConversationBody, type ConversationPageProps } from "@/components/conversation/ConversationBody"
import { chatKind, type ChatKind } from "@/components/conversation/chatKind"
import { OpenCount } from "@/components/conversation/openCount"
import { useListPreviewFill } from "@/components/conversation/useListPreviewFill"
import { ChatGrpIdDesktop } from "@/components/groupChat/chatGrpIdDesktop"
import { GrpChatIdMobile } from "@/components/groupChat/grpChatIdMobile"
import { viewingLinkedMessage } from "@/components/views/usePendingSend"
import { useInSplitPane } from "@/hooks/useLinkTarget"
import { useUnreadOnOpen } from "@/hooks/useUnreadOnOpen"
import { groupHeld } from "@/lib/conversation/groupHeld"
import { displayNameOf } from "@/lib/personName"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"
import { clearChatUnread } from "@/services/unreadCache"
import { UpdateMessageInChatList, UpdateUnreadCountToZero } from "@/store/slice/chatSlice"
import {
    addPendingGroupChat, clearGroupChatInputState, confirmPendingGroupChat, failPendingGroupChat, groupNotYetOnServer, removePendingGroupChat, restoreUnsentGroupChatMessage,
    retryPendingGroupChat, UpdateGrpChatLocally,
} from "@/store/slice/groupChatSlice"
import { resetUserChatUnread } from "@/store/slice/userSlice"
import type { RootState } from "@/store/store"
import { app_chat_path } from "@/types/paths"
import type { UserProfileDataInterface } from "@/types/user"

// The group's pages, declared once so a count arriving never remounts them.
const Computer = ({ id, handleSend }: ConversationPageProps) => <ChatGrpIdDesktop grpId={id} handleSend={handleSend} />
const Phone = ({ id, handleSend }: ConversationPageProps) => <GrpChatIdMobile grpId={id} handleSend={handleSend} />

/**
 * A group as the conversation body takes it (slack-23 W1). onServer is false
 * for a group made here whose first message hasn't gone: the server makes the
 * group with that message, from its participants, and it can't be scheduled yet.
 */
export function groupKind(grpId: string, onServer: boolean, getState: () => RootState): ChatKind {
    return chatKind({
        kind: "group",
        id: grpId,
        held: groupHeld,
        // A group that isn't there, or that you're not in: one state on a
        // computer and a phone (QA F-10, F-11).
        missing: { noun: "conversation", back: { label: "Back to messages", href: app_chat_path }, noAccessDetail: "You're not in this group. Ask someone in it to add you." },
        latestKey: grpId ? `${GetEndpointUrl.GetGroupChatLatestMessage}/${grpId}` : "",
        // A send from a linked message goes into the group's list as any other.
        linkParam: null,
        endpoint: PostEndpointUrl.CreateGroupChatMessage,
        to: { grp_id: grpId },
        sendTo: () => {
            const info = groupNotYetOnServer(getState().groupChat, grpId)
            return info ? { participants: info.participants.map((t) => t.uid || ""), grp_id: "" } : undefined
        },
        actions: {
            add: (chat) => addPendingGroupChat({ grpId, chat }),
            confirm: (localId, res) => confirmPendingGroupChat({ grpId, localId, chatUUID: res?.uuid || "", createdAt: res?.chat_created_at }),
            fail: (localId) => failPendingGroupChat({ grpId, localId }),
            retry: (localId) => retryPendingGroupChat({ grpId, localId }),
            remove: (localId) => removePendingGroupChat({ grpId, localId }),
            restore: (unsent) => restoreUnsentGroupChatMessage({ grpId, unsent }),
        },
        clearDraft: clearGroupChatInputState({ grpId }),
        chatTo: {} as UserProfileDataInterface,
        schedule: onServer ? { kind: "group", target: grpId } : null,
        notOnServer: !onServer,
        // The messages list's preview names the message, and a group made here is on the server now.
        sent: (chat, res, { self, state }) => [
            UpdateMessageInChatList({
                name: displayNameOf(self) || "",
                msgTime: res?.chat_created_at || chat.chat_created_at,
                attachments: chat.chat_attachments,
                msg: chat.chat_body_text,
                chatUuid: res?.uuid || "",
                grpId,
            }),
            ...(groupNotYetOnServer(state.groupChat, grpId) ? [UpdateGrpChatLocally({ grpId })] : []),
        ],
        pages: { computer: Computer, phone: Phone },
    })
}

/**
 * A group on screen (slack-23 W1): the conversation body with the group's
 * kind, and what opening a group does to its unread count. It took
 * GroupChatView's place.
 */
export function GroupConversation({ grpId }: { grpId: string }) {
    const dispatch = useDispatch()
    const store = useStore<RootState>()
    const inPane = useInSplitPane()
    const onServer = useSelector((state: RootState) => !groupNotYetOnServer(state.groupChat, grpId))
    const latestKey = grpId ? `${GetEndpointUrl.GetGroupChatLatestMessage}/${grpId}` : ""
    useListPreviewFill({ kind: "group", id: grpId })
    // How many were unread on opening, read once (hooks/useUnreadOnOpen).
    const unreadOnOpen = useUnreadOnOpen(grpId, (s) => s.users.userSidebar.userChats.find((chat) => chat.dm_grouping_id === grpId)?.dm_unread,
        (a) => a.data?.user_dms?.find((d) => d.dm_grouping_id === grpId)?.dm_unread, inPane || !viewingLinkedMessage("messageId") ? latestKey : "")
    const unreadKnown = unreadOnOpen !== undefined
    useEffect(() => {
        if (!grpId || !unreadKnown) return
        dispatch(UpdateUnreadCountToZero({ grpId }))
        dispatch(resetUserChatUnread({ dm_grouping_id: grpId }))
        clearChatUnread(grpId)
    }, [grpId, unreadKnown, dispatch])
    // The count reaches only the list and the catch-up banner (components/
    // conversation/openCount): the body, made once per group, isn't redrawn when it lands.
    const body = useMemo(() => <ConversationBody kind={groupKind(grpId, onServer, store.getState)} />, [grpId, onServer, store])
    return <OpenCount.Provider value={unreadOnOpen}>{body}</OpenCount.Provider>
}
