import { boxOf, holds, type HeldState } from "@/lib/conversation/held"
import {
  clearChannelReplyTarget, createPostReactionPostId, deleteChannelPreviewFiles, mergeChannelPosts, removeChannelUploadedFiles, removePostReactionByPostId,
  updateChannelInputText, updateChannelPosts, updateChannelScrollToBottom, updatePostReactionId, updatePostReactionPostId,
} from "@/store/slice/channelSlice"
import type { PostsRes } from "@/types/post"

/**
 * What a channel holds (lib/conversation/held), its own module so only a
 * channel's page loads it (slack-23 W1, MAIN 18:5x): a DM's or a group's page
 * never carries it. Its list, draft and unread count are kept by the channel's id.
 */
export const channelHeld: HeldState<PostsRes> = holds("channel", {
  rows: (s, id) => s.channel.channelPosts[id],
  hold: (id, rows) => updateChannelPosts({ channelId: id, posts: rows as PostsRes[] }),
  mergeLatest: (id, rows, authority) => mergeChannelPosts({ channelId: id, posts: rows as PostsRes[], ...authority }),
  goesToEnd: (s, id) => !!s.channel.channelScrollToBottom[id]?.shouldScrollToBottom,
  goToEnd: (id, go) => updateChannelScrollToBottom({ channelId: id, scrollToBottom: go }),
  addReaction: (id, r) => createPostReactionPostId({ channelId: id, postId: r.messageId, reactionId: r.reactionId, emojiId: r.emojiId, addedBy: r.addedBy }),
  changeReaction: (id, r) => updatePostReactionPostId({ channelId: id, postId: r.messageId, reactionId: r.reactionId, emojiId: r.emojiId }),
  settleReaction: (id, r) => updatePostReactionId({ channelId: id, postId: r.messageId, oldReactionId: r.oldReactionId, newReactionId: r.newReactionId }),
  dropReaction: (id, r) => removePostReactionByPostId({ channelId: id, postId: r.messageId, reactionId: r.reactionId }),
  draft: (s, id) => {
    const d = s.channel.channelInputState[id]
    return boxOf(d, d?.inputTextHTML, d?.filePreview)
  },
  writeDraft: (id, html) => updateChannelInputText({ channelId: id, inputTextHTML: html }),
  clearReply: (id) => clearChannelReplyTarget({ channelId: id }),
  dropFile: (id, key) => [deleteChannelPreviewFiles({ channelId: id, key }), removeChannelUploadedFiles({ channelId: id, key })],
  unread: (s, id) => s.users.userSidebar.userChannels.find((ch) => ch.ch_uuid === id)?.unread_post_count ?? 0,
})
