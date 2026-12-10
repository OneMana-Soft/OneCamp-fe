"use client"

import { memo } from "react"
import { THREAD_COMPOSER_PLACEHOLDER } from "@/lib/utils/composerPlaceholders"
import MinimalTiptapTextInput from "@/components/textInput/textInput"
import { Checkbox } from "@/components/ui/checkbox"
import { ChannelCommentFileUpload } from "@/components/fileUpload/channelCommentFileUpload"
import { ChatCommentFileUpload } from "@/components/fileUpload/chatCommentFileUpload"
import { GroupChatCommentFileUpload } from "@/components/fileUpload/groupChatCommentFileUpload"
import { SendHorizontal } from "@/lib/icons"
import { getGroupingId } from "@/lib/utils/getGroupingId"
import { mentionPlaceAttrs } from "@/lib/conversation/mentionPlace"
import { ThreadCommandSurface, threadSurfaceKey } from "@/components/command/ThreadCommandSurface"
import { useThreadReply, type ThreadKind } from "@/components/conversation/useThreadReply"

/**
 * A thread's reply box, for a channel's, a DM's or a group's thread (chat A1:
 * one composer for every thread, ahead of CHAT-A1B folding the thread panels
 * in). Its own component because it is the only part of a thread that changes
 * as someone types: the draft is read here, so the thread's message and every
 * reply above it no longer re-render on each keystroke (a long thread drew
 * 11,484 components a key, scripts/fluidity's chat scenario).
 *
 * conversation is the channel's uuid, a DM's other person or a group's id, as
 * today's routes and slices name them; thread is the root message's id.
 * channelName names a channel for "Also send to #channel".
 */
export const ThreadReplyBox = memo(function ThreadReplyBox({ kind, conversation, thread, channelName }: {
    kind: ThreadKind
    conversation: string
    thread: string
    channelName?: string
}) {
    const { draft, revision, me, send, onChange, onActionFiles, openUpload, setAlsoSend } = useThreadReply(kind, conversation, thread, true)
    return (
        <div className="shrink-0 px-3 pb-3 pt-1" data-command-surface={threadSurfaceKey(thread)} {...mentionPlaceAttrs(kind, kind === "dm" ? getGroupingId(conversation, me) : conversation, true)}>
            <ThreadCommandSurface kind={kind} conversation={conversation} thread={thread} />
            <MinimalTiptapTextInput
                throttleDelay={300}
                attachmentOnclick={openUpload}
                onActionFiles={onActionFiles}
                ButtonIcon={SendHorizontal}
                hasAttachments={draft.files.length > 0}
                buttonOnclick={send}
                variant="chat"
                compact
                output="html"
                placeholder={THREAD_COMPOSER_PLACEHOLDER}
                editable={true}
                editorClassName="focus:outline-none"
                onChange={onChange}
                content={draft.body || null}
                contentRevision={revision}
            >
                {kind === "channel" ? <ChannelCommentFileUpload channelId={conversation} threadId={thread} />
                    : kind === "dm" ? <ChatCommentFileUpload chatUUID={conversation} chatMessageUUID={thread} />
                        : <GroupChatCommentFileUpload grpId={conversation} chatMessageUUID={thread} />}
            </MinimalTiptapTextInput>

            {kind === "channel" && (
                <label className="mt-2 flex h-5 cursor-pointer select-none items-center gap-2 px-1 text-ui-sm text-ink-2">
                    <Checkbox
                        checked={draft.alsoSend}
                        onCheckedChange={(v) => setAlsoSend(v === true)}
                    />
                    {channelName ? `Also send to #${channelName}` : "Also send to channel"}
                </label>
            )}
        </div>
    )
})
