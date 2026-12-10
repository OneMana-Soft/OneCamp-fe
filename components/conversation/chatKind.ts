import type { UnknownAction } from "@reduxjs/toolkit"
import type { ReactNode } from "react"
import type { ConversationKind, SendBody } from "@/components/conversation/ConversationBody"
import type { PendingSendConfig } from "@/components/views/usePendingSend"
import type { HeldState } from "@/lib/conversation/held"
import type { ChatInfo, CreateChatRes, CreateOrUpdateChatsReq } from "@/types/chat"
import type { UserProfileDataInterface } from "@/types/user"

/** A DM or a group as the conversation body takes it. */
export type ChatKind = ConversationKind<ChatInfo, CreateOrUpdateChatsReq, CreateChatRes>

/**
 * What a DM and a group each do their own way (slack-23 W1). The rest of
 * their kind, from the message drawn while it sends to whether the sender has
 * a message here, is the same for both and is chatKind's, once.
 */
export interface ChatKindOwn {
    kind: "dm" | "group"
    /** The list's id: the other person's, the group's. */
    id: string
    /** What the kind's adapter holds (lib/conversation/held). */
    held: HeldState<ChatInfo>
    missing: ChatKind["missing"]
    latestKey: string
    linkParam: ChatKind["linkParam"]
    endpoint: string
    /** Who a message goes to: the other person, or the group. */
    to: Pick<CreateOrUpdateChatsReq, "to_uuid" | "grp_id">
    /** Where a message in flight goes instead, when `to` doesn't name it yet (a group the server hasn't made). */
    sendTo?: () => Partial<CreateOrUpdateChatsReq> | undefined
    /** The send in flight's actions on the kind's list. */
    actions: Pick<PendingSendConfig<ChatInfo, CreateOrUpdateChatsReq, CreateChatRes>, "add" | "confirm" | "fail" | "retry" | "remove" | "restore">
    clearDraft: UnknownAction
    /** Who the message is to, as the list draws it while it sends. */
    chatTo: UserProfileDataInterface
    schedule: ChatKind["schedule"]
    notOnServer?: ChatKind["notOnServer"]
    sent?: ChatKind["sent"]
    closed?: ReactNode
    pages: ChatKind["pages"]
}

/** A DM's or a group's kind for the conversation body (components/conversation/ConversationBody). Pure. */
export function chatKind(own: ChatKindOwn): ChatKind {
    // What isn't taken here (its id, missing state, keys, draft action, schedule, sent, closed, pages) goes to the body as given.
    const { held, endpoint, to, sendTo, actions, chatTo, ...given } = own
    const { id } = given
    // The body a send or a send later posts; a message in flight posts the same (pending payloadOf).
    const bodyOf = ({ html, files, replyToUuid }: SendBody): CreateOrUpdateChatsReq => ({
        media_attachments: files,
        ...to,
        text_html: html,
        ...(replyToUuid ? { reply_to_uuid: replyToUuid } : {}),
    })
    return {
        ...given,
        pending: {
            endpoint,
            ...actions,
            find: (state, localId) => held.rows(state, id)?.find((c) => c.chat_local_id === localId),
            payloadOf: (chat) => ({
                ...bodyOf({ html: chat.chat_body_text, files: chat.chat_attachments, replyToUuid: chat.chat_reply_to?.chat_uuid }),
                // Try again after a lost answer is the same message, not a second one.
                ...(chat.chat_local_id ? { client_msg_id: chat.chat_local_id } : {}),
                ...sendTo?.(),
            }),
            draftOf: (chat) => ({
                html: chat.chat_body_text,
                files: chat.chat_attachments || [],
                previews: [],
                replyToUuid: chat.chat_reply_to?.chat_uuid,
                replyToAuthorName: chat.chat_reply_to?.chat_from?.user_name,
                replyToText: chat.chat_reply_to?.chat_body_text,
            }),
        },
        // The box as the adapter holds it (store/conversations heldDraft reads the same).
        draftOf: (state) => {
            const d = held.draft(state, id)
            return { inputTextHTML: d.html, filesUploaded: d.files, filePreview: d.previews, replyToUuid: d.replyToUuid, replyToAuthorName: d.replyToAuthorName, replyToText: d.replyToText }
        },
        bodyOf,
        sending: (localId, { html, files, replyToUuid, draft, self }) => ({
            chat_uuid: localId,
            chat_local_id: localId,
            chat_send_state: "sending",
            chat_added_locally: true,
            chat_from: self,
            chat_to: chatTo,
            chat_created_at: new Date().toISOString(),
            chat_body_text: html,
            chat_attachments: files,
            chat_reply_to: replyToUuid
                ? {
                      chat_uuid: replyToUuid,
                      chat_body_text: draft.replyToText || "",
                      chat_from: { user_name: draft.replyToAuthorName || "" } as UserProfileDataInterface,
                      chat_to: {} as UserProfileDataInterface,
                      chat_created_at: "",
                      chat_attachments: [],
                      chat_comment_count: 0,
                  }
                : undefined,
            chat_comment_count: 0,
        }),
        hasMine: (state, self) => (held.rows(state, id) || []).some((c) => c.chat_from?.user_uuid === self),
        afterSend: held.goToEnd(id, true),
    }
}
