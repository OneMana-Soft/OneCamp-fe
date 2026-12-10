"use client"

import { useParams } from "next/navigation"
import { DmConversation } from "@/components/conversation/DmConversation"
import { ConversationView, useDmConversation } from "@/components/conversation/ConversationView"

export default function Page() {
    const params = useParams()
    const chatId = params?.["chat-id"] as string
    const conversation = useDmConversation(chatId)
    return (
        <ConversationView conversation={conversation}>
            <DmConversation chatId={chatId} />
        </ConversationView>
    )
}
