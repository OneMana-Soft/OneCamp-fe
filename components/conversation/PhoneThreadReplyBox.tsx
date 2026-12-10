"use client"

import { useState, type ReactNode } from "react"
import { THREAD_COMPOSER_PLACEHOLDER } from "@/lib/utils/composerPlaceholders"
import MinimalTiptapTextInput from "@/components/textInput/textInput"
import { PhoneComposerDrawer } from "@/components/textInput/phoneComposerDrawer"
import { ThreadCommandSurface } from "@/components/command/ThreadCommandSurface"
import { SendHorizontal } from "@/lib/icons"
import { useThreadReply, type ThreadKind } from "@/components/conversation/useThreadReply"

/**
 * A thread's reply box on its phone page, for a channel's, a DM's or a
 * group's thread: the phone composer around the same draft and send as the
 * computer's ThreadReplyBox (components/conversation/useThreadReply), so a
 * reply of only files is sent here too (UX review 7 Dec, A3). `files` is
 * the kind's own upload strip, handed in by the kind's wrapper, so a page
 * carries only its own kind's and not all three.
 */
export function PhoneThreadReplyBox({ kind, conversation, thread, files }: { kind: ThreadKind; conversation: string; thread: string; files: ReactNode }) {
    const [isExpanded, setIsExpanded] = useState(false)
    const { draft, revision, send, onChange, openUpload } = useThreadReply(kind, conversation, thread, false)
    return (
        <PhoneComposerDrawer
            expanded={isExpanded}
            onExpandedChange={setIsExpanded}
            answers={<ThreadCommandSurface kind={kind} conversation={conversation} thread={thread} />}
        >
            <MinimalTiptapTextInput
                key={thread}
                attachmentOnclick={openUpload}
                throttleDelay={300}
                variant="phone"
                expanded={isExpanded}
                onExpandedChange={setIsExpanded}
                output="html"
                content={draft.body || null}
                contentRevision={revision}
                placeholder={THREAD_COMPOSER_PLACEHOLDER}
                editable={true}
                buttonOnclick={send}
                ButtonIcon={SendHorizontal}
                hasAttachments={draft.files.length > 0}
                editorClassName="focus:outline-none"
                onChange={onChange}
            />
            <div className="px-3">{files}</div>
        </PhoneComposerDrawer>
    )
}
