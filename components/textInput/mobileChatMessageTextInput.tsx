"use client"

import { PhoneThreadReplyBox } from "@/components/conversation/PhoneThreadReplyBox"
import { ChatCommentFileUpload } from "@/components/fileUpload/chatCommentFileUpload"

/** A DM thread's reply box on its phone page (components/conversation/PhoneThreadReplyBox). */
export const MobileChatMessageTextInput = ({ chatId, chatMessageUUID }: { chatId: string, chatMessageUUID: string }) => (
    <PhoneThreadReplyBox kind="dm" conversation={chatId} thread={chatMessageUUID} files={<ChatCommentFileUpload chatUUID={chatId} chatMessageUUID={chatMessageUUID} />} />
)
