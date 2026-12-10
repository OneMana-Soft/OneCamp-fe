"use client"

import { displayNameOf } from "@/lib/personName"
import { useCallback } from "react"
import { useDispatch } from "react-redux"
import { BaseMessageCard, mapChatInfoToBaseMessage } from "@/components/message/baseMessageCard"
import { GetEndpointUrl } from "@/services/endPoints"
import { setGroupChatReplyTarget } from "@/store/slice/groupChatSlice"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import type { ChatInfo } from "@/types/chat"
import { rowIds } from "@/lib/conversation/rowIds"

interface ChatMessageProps {
  chatInfo: ChatInfo
  isAdmin?: boolean
  addReaction: (emojiId: string, reactionId: string) => void
  removeReaction: (reactionId: string) => void
  removePost: () => void
  updatePost: (body: string) => void
  grpId: string
  priority?: boolean
  /** Continues the message above it (lib/messageGrouping). */
  continued?: boolean
  /** Arrived while the reader followed the end: it rises in once (C18). */
  arrived?: boolean
}

export const GroupChatMessage = ({ updatePost, grpId, chatInfo, addReaction, removeReaction, isAdmin, removePost, priority, continued, arrived }: ChatMessageProps) => {
  const dispatch = useDispatch()

  const handleReply = useCallback(() => {
    if (!chatInfo.chat_uuid) return
    dispatch(
      setGroupChatReplyTarget({
        grpId,
        uuid: chatInfo.chat_uuid,
        authorName: displayNameOf(chatInfo.chat_from) || "",
        text: htmlToPreviewText(chatInfo.chat_body_text),
      }),
    )
  }, [dispatch, grpId, chatInfo.chat_uuid, chatInfo.chat_from, chatInfo.chat_body_text])

  return (
    <BaseMessageCard
      message={mapChatInfoToBaseMessage(chatInfo)}
      mediaGetUrl={GetEndpointUrl.GetGroupChatMedia + "/" + grpId}
      source={{ srcKey: "grpChat", srcRef: grpId }}
      rightPanelConfig={{ chatMessageUUID: chatInfo.chat_uuid, groupUUID: grpId, chatUUID: "", channelUUID: "", postUUID: "", taskUUID: "", docUUID: "" }}
      // Its ids by the one rule a thread panel's root names its message by too (lib/conversation/rowIds).
      hoverOptionsConfig={rowIds({ kind: "group", id: grpId }, chatInfo.chat_uuid)}
      isAdmin={isAdmin}
      addReaction={addReaction}
      removeReaction={removeReaction}
      removePost={removePost}
      updatePost={updatePost}
      priority={priority}
      continued={continued}
      arrived={arrived}
      onReply={handleReply}
    />
  )
}
