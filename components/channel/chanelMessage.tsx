"use client"

import { displayNameOf } from "@/lib/personName"
import { useCallback } from "react"
import { useDispatch } from "react-redux"
import { BaseMessageCard, mapPostsResToBaseMessage } from "@/components/message/baseMessageCard"
import { GetEndpointUrl } from "@/services/endPoints"
import { openUI } from "@/store/slice/uiSlice"
import { setChannelReplyTarget } from "@/store/slice/channelSlice"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import type { PostsRes } from "@/types/post"
import { useRelayedAuthor } from "@/hooks/useRelayedAuthor"
import { rowIds } from "@/lib/conversation/rowIds"

interface ChannelMessageProps {
  /** The channel the row is in, from its list: never the address, which in split view is another conversation's. */
  channelId: string
  postInfo: PostsRes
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

export const ChannelMessage = ({ channelId, updatePost, postInfo, addReaction, removeReaction, isAdmin, removePost, priority, continued, arrived }: ChannelMessageProps) => {
  const dispatch = useDispatch()
  // Replying to a guest or Slack person quotes them by name (see lib/relayedAuthor).
  const relayed = useRelayedAuthor(postInfo.post_by, postInfo.post_text)

  const handleUserClick = useCallback(() => {
    dispatch(openUI({ key: "otherUserProfile", data: { userUUID: postInfo.post_by.user_uuid } }))
  }, [dispatch, postInfo.post_by.user_uuid])

  const handleReply = useCallback(() => {
    if (!postInfo.post_uuid) return
    dispatch(
      setChannelReplyTarget({
        channelId,
        uuid: postInfo.post_uuid,
        authorName: relayed ? relayed.name : displayNameOf(postInfo.post_by),
        text: htmlToPreviewText(relayed ? relayed.body : postInfo.post_text),
      }),
    )
  }, [dispatch, channelId, postInfo.post_uuid, postInfo.post_by, postInfo.post_text, relayed])

  return (
    <BaseMessageCard
      message={mapPostsResToBaseMessage(postInfo)}
      mediaGetUrl={GetEndpointUrl.GetChannelMedia + "/" + channelId}
      source={{ srcKey: "channel", srcRef: channelId }}
      rightPanelConfig={{ channelUUID: channelId, postUUID: postInfo.post_uuid || "", chatMessageUUID: "", chatUUID: "", taskUUID: "", groupUUID: "", docUUID: "" }}
      // Its ids by the one rule a thread panel's root names its message by too (lib/conversation/rowIds).
      hoverOptionsConfig={rowIds({ kind: "channel", id: channelId }, postInfo.post_uuid)}
      isAdmin={isAdmin}
      addReaction={addReaction}
      removeReaction={removeReaction}
      removePost={removePost}
      updatePost={updatePost}
      priority={priority}
      continued={continued}
      arrived={arrived}
      onAvatarClick={handleUserClick}
      onReply={handleReply}
    />
  )
}
