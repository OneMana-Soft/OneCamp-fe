"use client"

import { PhoneThreadReplyBox } from "@/components/conversation/PhoneThreadReplyBox"
import { ChannelCommentFileUpload } from "@/components/fileUpload/channelCommentFileUpload"

/** A channel thread's reply box on its phone page (components/conversation/PhoneThreadReplyBox). */
export const MobileChannelPostTextInput = ({ channelId, postUUID }: { channelId: string, postUUID: string }) => (
    <PhoneThreadReplyBox kind="channel" conversation={channelId} thread={postUUID} files={<ChannelCommentFileUpload channelId={channelId} threadId={postUUID} />} />
)
