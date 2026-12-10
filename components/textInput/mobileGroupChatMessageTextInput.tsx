"use client"

import { PhoneThreadReplyBox } from "@/components/conversation/PhoneThreadReplyBox"
import { GroupChatCommentFileUpload } from "@/components/fileUpload/groupChatCommentFileUpload"

/** A group thread's reply box on its phone page (components/conversation/PhoneThreadReplyBox). */
export const MobileGroupChatMessageTextInput = ({ grpId, chatMessageUUID }: { grpId: string, chatMessageUUID: string }) => (
    <PhoneThreadReplyBox kind="group" conversation={grpId} thread={chatMessageUUID} files={<GroupChatCommentFileUpload grpId={grpId} chatMessageUUID={chatMessageUUID} />} />
)
