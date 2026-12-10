"use client"

import { useEffect, useRef, useState } from "react"
import { useFetch } from "@/hooks/useFetch"
import { usePost } from "@/hooks/usePost"
import { OWN_ERRORS } from "@/lib/axiosInstance"
import { forwardKey, type ForwardSource } from "@/lib/chat/forwardSource"
import { sendOnce, type WithSendId } from "@/lib/chat/sendOnce"
import { removeEmptyPTags } from "@/lib/utils/removeEmptyPTags"
import { PostEndpointUrl } from "@/services/endPoints"
import { ChatGet } from "@/services/endpoints/chat"
import type { ChatInfoRes } from "@/types/chat"
import type { PostsResRaw } from "@/types/post"
import type { ChannelAndUserListInterfaceResp, MessageFwdReq } from "@/types/user"

/**
 * A forward being written, on a computer (components/dialog/forwardMessage)
 * and on a phone (app/app/forward): the places chosen, the note and the send,
 * held by the form that shows them and gone with it (UX review 7 Dec, A1).
 * They lived in the store and were emptied only after a forward went: a note
 * typed and abandoned went out, unseen, with the next forward, and the
 * phone's "Send pressed" flag, never reset after a failure, sent the next
 * forward page at once, to no one. Nothing goes without a place chosen; a
 * failure keeps everything as it was, for Send again.
 *
 * The message is named by its kind (lib/chat/forwardSource), and its preview
 * is read by that kind's route. A forward goes with an id of its own, the same
 * on Send again while nothing in it changed, so a forward whose answer was lost
 * (it went; the app never heard) is not forwarded twice (CODE-REVIEWER-886 N4).
 */
export function useForwardDraft(source: ForwardSource, onSent: () => void) {
    const [recipients, setRecipients] = useState<ChannelAndUserListInterfaceResp[]>([])
    // The note as typed, to the last key. Its box draws it, and the draft only
    // reads it on Forward, so it is kept where typing redraws nothing. It came
    // through a 300 ms delay, and Forward, outside the box, sent the words from
    // before the last keys (CODE-REVIEWER-886 N2).
    const note = useRef("")
    const { makeRequest, isSubmitting } = usePost()
    // Whether the form is still up: a forward answered after it went (the page
    // left, the dialog closed and maybe another opened) does nothing more
    // there (CODE-REVIEWER-886 N3).
    const up = useRef(false)
    useEffect(() => {
        up.current = true
        return () => {
            up.current = false
        }
    }, [])

    // The message's own words, shown under the form, read by its kind's route; each says its own failure there.
    const chat = useFetch<ChatInfoRes>(source.kind === "dm" ? `${ChatGet.GetOnlyChatText}/${source.messageId}` : "", undefined, undefined, OWN_ERRORS)
    const group = useFetch<ChatInfoRes>(source.kind === "group" ? `${ChatGet.GetOnlyGroupChatText}/${source.messageId}` : "", undefined, undefined, OWN_ERRORS)
    const post = useFetch<PostsResRaw>(source.kind === "channel" ? `${ChatGet.GetOnlyPostText}/${source.channelUUID}/${source.postUUID}` : "", undefined, undefined, OWN_ERRORS)

    /** Forwards it; latestNote is the note's words when its box hands them on (Enter there). */
    const send = (latestNote?: string) => {
        if (recipients.length === 0 || isSubmitting) return
        const text = removeEmptyPTags(latestNote ?? note.current)
        // The forward's print is its places, each by its kind and id, in any
        // order, and its note. Printed as picked, the same places picked again
        // in another order after a failure got a new id, and a first try that
        // went was forwarded twice (CODE-REVIEWER-897).
        const places = recipients.map((r) => `${r.type}:${r.user_uuid || r.grp_id || r.channel_uuid}`).sort()
        sendOnce(forwardKey(source), [places, text], (client_msg_id) => makeRequest<WithSendId<MessageFwdReq>, unknown>({
            apiEndpoint: PostEndpointUrl.FwdMsgToChatOrChannel,
            payload: {
                fwd_list: recipients,
                fwd_attachments: [],
                fwd_channel_uuid: source.kind === "channel" ? source.channelUUID : "",
                fwd_post_uuid: source.kind === "channel" ? source.postUUID : "",
                // A direct message's or a group's, by its id: the server finds its conversation.
                fwd_chat_uuid: source.kind === "channel" ? "" : source.messageId,
                fwd_text: text,
                client_msg_id,
            },
            showToast: true,
        })).then(() => {
            if (up.current) onSent()
        }).catch(() => {
            // Not forwarded, and usePost has said so: the places, the note and the forward's id stay for Send again.
        })
    }

    const chatData = chat.data?.data || group.data?.data
    const postData = post.data?.data
    return {
        recipients,
        setRecipients,
        setNote: (words: string) => {
            note.current = words
        },
        send,
        sending: isSubmitting,
        previewLoading: chat.isLoading || group.isLoading || post.isLoading,
        previewError: (chat.isError && !chat.data) || (group.isError && !group.data) || (post.isError && !post.data),
        preview: postData || chatData ? {
            msgBy: postData?.post_by || chatData?.chat_from,
            msgText: postData?.post_text || chatData?.chat_body_text,
            msgChannelName: postData?.post_channel?.ch_name,
            msgChannelUUID: postData?.post_channel?.ch_uuid,
            msgUUID: postData?.post_uuid || chatData?.chat_uuid,
            msgCreatedAt: postData?.post_created_at || chatData?.chat_created_at,
        } : null,
    }
}

export type ForwardDraft = ReturnType<typeof useForwardDraft>
