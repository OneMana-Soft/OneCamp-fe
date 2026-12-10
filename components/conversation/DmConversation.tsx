"use client"

import { useEffect, useMemo } from "react"
import { useDispatch } from "react-redux"
import { ChatIdDesktop } from "@/components/chat/chatIdDesktop"
import { ChatIdMobile } from "@/components/chat/chatIdMobile"
import { ConversationBody, type ConversationPageProps } from "@/components/conversation/ConversationBody"
import { chatKind, type ChatKind } from "@/components/conversation/chatKind"
import { OpenCount } from "@/components/conversation/openCount"
import { useListPreviewFill } from "@/components/conversation/useListPreviewFill"
import { EmptyState } from "@/components/ui/empty-state"
import { viewingLinkedMessage } from "@/components/views/usePendingSend"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { useInSplitPane } from "@/hooks/useLinkTarget"
import { useUnreadOnOpen } from "@/hooks/useUnreadOnOpen"
import { dmHeld } from "@/lib/conversation/dmHeld"
import { dmWith } from "@/lib/conversation/route"
import { Lock } from "@/lib/icons"
import { displayNameOf } from "@/lib/personName"
import { getGroupingId } from "@/lib/utils/getGroupingId"
import { isExternalUser } from "@/lib/utils/isExternalUser"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"
import { clearChatUnread } from "@/services/unreadCache"
import {
    AddUserInChatList, addPendingChat, clearChatInputState, confirmPendingChat, failPendingChat, removePendingChat, restoreUnsentChatMessage, retryPendingChat,
    updateChatCallStatus, UpdateMessageInChatList, UpdateUnreadCountToZero,
} from "@/store/slice/chatSlice"
import { addUserToUserChatList, resetUserChatUnread } from "@/store/slice/userSlice"
import { NotificationType } from "@/types/channel"
import { app_chat_path } from "@/types/paths"
import type { UserProfileDataInterface, UserProfileInterface } from "@/types/user"

// The DM's pages, declared once so a count arriving never remounts them.
const Computer = ({ id, handleSend }: ConversationPageProps) => <ChatIdDesktop chatId={id} handleSend={handleSend} />
const Phone = ({ id, handleSend }: ConversationPageProps) => <ChatIdMobile chatId={id} handleSend={handleSend} />

// Block DMs to external users client-side. The BE also rejects this on
// CreateChatMessage as defence-in-depth, but rendering an inert chat
// surface for an external recipient lets users land here from a stale
// link/back button without sending requests that will only fail.
const EXTERNAL = (
    <div className="flex h-full items-center justify-center p-6">
        <EmptyState
            icon={Lock}
            title="Direct messages aren't available"
            description="This contact is external to your workspace. Mention them in a task or comment to collaborate instead."
        />
    </div>
)

/** A DM as the conversation body takes it (slack-23 W1): chatId is the other person, other their profile once it's read. */
export function dmKind(chatId: string, other: UserProfileDataInterface | undefined): ChatKind {
    return chatKind({
        kind: "dm",
        id: chatId,
        held: dmHeld,
        // Nobody by that id, on a computer and a phone: no message box for a
        // person who isn't there (QA F-09, F-10).
        missing: { noun: "conversation", back: { label: "Back to messages", href: app_chat_path }, goneDetail: "We couldn't find that person. The link may be old or mistyped." },
        latestKey: chatId ? `${GetEndpointUrl.GetChatLatestMessage}/${chatId}` : "",
        linkParam: "messageId",
        endpoint: PostEndpointUrl.CreateChatMessage,
        to: { to_uuid: chatId },
        actions: {
            add: (chat) => addPendingChat({ dmId: chatId, chat }),
            confirm: (localId, res) => confirmPendingChat({ dmId: chatId, localId, chatUUID: res?.uuid || "", createdAt: res?.chat_created_at }),
            fail: (localId) => failPendingChat({ dmId: chatId, localId }),
            retry: (localId) => retryPendingChat({ dmId: chatId, localId }),
            remove: (localId) => removePendingChat({ dmId: chatId, localId }),
            restore: (unsent) => restoreUnsentChatMessage({ chatUUID: chatId, unsent }),
        },
        clearDraft: clearChatInputState({ chatUUID: chatId }),
        chatTo: other || ({} as UserProfileDataInterface),
        schedule: { kind: "dm", target: chatId },
        // The DM list's preview names the message once the server has it.
        sent: (chat, res, { self }) => [
            UpdateMessageInChatList({
                name: displayNameOf(self) || "",
                msgTime: res?.chat_created_at || chat.chat_created_at,
                attachments: chat.chat_attachments,
                msg: chat.chat_body_text,
                chatUuid: res?.uuid || "",
                grpId: getGroupingId(chatId, self?.user_uuid || ""),
            }),
        ],
        // Never a send to an external recipient, even if the UI reaches it: the server enforces it too.
        closed: isExternalUser(other) ? EXTERNAL : undefined,
        pages: { computer: Computer, phone: Phone },
    })
}

/**
 * A DM on screen (slack-23 W1): the conversation body with the DM's kind,
 * and what opening a DM does to the sidebar and its unread count. It took
 * ChatView's place.
 */
export function DmConversation({ chatId }: { chatId: string }) {
    const dispatch = useDispatch()
    // Beside the page, the address's link is the main view's, never this one's (FE-BUG-12).
    const inPane = useInSplitPane()
    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)
    const me = selfProfile.data?.data.user_uuid
    const latestKey = chatId ? `${GetEndpointUrl.GetChatLatestMessage}/${chatId}` : ""
    const grouping = me && chatId ? getGroupingId(chatId, me) : undefined
    useListPreviewFill(dmWith(chatId, me))
    // How many were unread on opening, read once (hooks/useUnreadOnOpen); at a link, no latest page is read.
    const unreadOnOpen = useUnreadOnOpen(grouping, (s) => s.users.userSidebar.userChats.find((chat) => chat.dm_grouping_id === grouping)?.dm_unread,
        (a) => a.data?.user_dms?.find((d) => d.dm_grouping_id === grouping)?.dm_unread, inPane || !viewingLinkedMessage("messageId") ? latestKey : "")
    const other = useFetchOnlyOnce<UserProfileInterface>(chatId ? `${GetEndpointUrl.SelfProfile}/${chatId}` : "").data?.data
    useEffect(() => {
        const self = selfProfile.data?.data
        if (!other || !self) return
        // Don't add external users to the user's DM sidebar — they aren't
        // messageable contacts. We still want to render the inert empty
        // state, but no sidebar pollution.
        if (isExternalUser(other)) return
        const d = {
            dm_unread: 0,
            dm_grouping_id: getGroupingId(other.user_uuid, self.user_uuid),
            dm_participants: [other],
            dm_notification_type: other.notification_type || NotificationType.NotificationAll,
        }
        dispatch(addUserToUserChatList({ chatUserDm: d }))
        dispatch(AddUserInChatList({ usersDm: d }))
        // Use the proper grouping ID (space-separated UUID pair) to match dm_grouping_id
        dispatch(updateChatCallStatus({ grpId: getGroupingId(self.user_uuid || "", chatId), callStatus: other.user_call_active || false }))
        // Once per read of the other person's profile, as the DM always did.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [other])
    useEffect(() => {
        if (!chatId || !me) return
        const grpId = getGroupingId(chatId, me)
        dispatch(UpdateUnreadCountToZero({ grpId }))
        dispatch(resetUserChatUnread({ dm_grouping_id: grpId }))
        // The server marker is advanced by the chat fetch itself, but the SWR caches
        // that hydrate these badges are not, and on a remount they re-seed Redux from
        // a payload recorded before the read. See services/unreadCache.ts.
        clearChatUnread(grpId)
    }, [chatId, me, dispatch])
    // The count reaches only the list and the catch-up banner (components/
    // conversation/openCount): the body, made once per DM and profile, isn't redrawn when it lands.
    const body = useMemo(() => <ConversationBody kind={dmKind(chatId, other)} />, [chatId, other])
    return <OpenCount.Provider value={unreadOnOpen}>{body}</OpenCount.Provider>
}
