"use client"

import { displayNameOf } from "@/lib/personName"
import React, { useCallback } from "react"
import { useDispatch } from "react-redux"
import { BaseMessageCard, mapChatInfoToBaseMessage } from "@/components/message/baseMessageCard"
import { GetEndpointUrl } from "@/services/endPoints"
import { getGroupingId } from "@/lib/utils/getGroupingId"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { setChatReplyTarget } from "@/store/slice/chatSlice"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import type { UserProfileInterface } from "@/types/user"
import type { ChatInfo } from "@/types/chat"
import { rowIds } from "@/lib/conversation/rowIds"

interface ChatMessageProps {
  /** The person the DM is with, from its list: never the address, which in split view is another conversation's. */
  otherUserUUID: string
  chatInfo: ChatInfo
  isAdmin?: boolean
  addReaction: (emojiId: string, reactionId: string) => void
  removeReaction: (reactionId: string) => void
  removePost: () => void
  updatePost: (body: string) => void
  priority?: boolean
  /** Continues the message above it (lib/messageGrouping). */
  continued?: boolean
  /** Arrived while the reader followed the end: it rises in once (C18). */
  arrived?: boolean
}

export const ChatMessage = React.memo(({ otherUserUUID, updatePost, chatInfo, addReaction, removeReaction, isAdmin, removePost, priority, continued, arrived }: ChatMessageProps) => {
  const dispatch = useDispatch()
  const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)
  const selfUUID = selfProfile?.data?.data?.user_uuid || ""
  // DM memory scope is the grouping id (sorted pair of user uuids), matching
  // how DM content is scoped server-side.
  const chatGrpID = selfUUID && otherUserUUID ? getGroupingId(otherUserUUID, selfUUID) : ""

  const handleReply = useCallback(() => {
    if (!chatInfo.chat_uuid) return
    dispatch(
      setChatReplyTarget({
        chatUUID: otherUserUUID,
        uuid: chatInfo.chat_uuid,
        authorName: displayNameOf(chatInfo.chat_from) || "",
        text: htmlToPreviewText(chatInfo.chat_body_text),
      }),
    )
  }, [dispatch, otherUserUUID, chatInfo.chat_uuid, chatInfo.chat_from, chatInfo.chat_body_text])

  return (
    <BaseMessageCard
      message={mapChatInfoToBaseMessage(chatInfo)}
      mediaGetUrl={GetEndpointUrl.GetChatMedia + "/" + otherUserUUID}
      source={{ srcKey: "chat", srcRef: otherUserUUID }}
      rightPanelConfig={{ chatMessageUUID: chatInfo.chat_uuid, chatUUID: otherUserUUID, channelUUID: "", postUUID: "", taskUUID: "", groupUUID: "", docUUID: "" }}
      // Its ids by the one rule a thread panel's root names its message by too (lib/conversation/rowIds).
      hoverOptionsConfig={rowIds({ kind: "dm", id: chatGrpID, other: otherUserUUID }, chatInfo.chat_uuid)}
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
})

ChatMessage.displayName = "ChatMessage"
