"use client"

import MinimalTiptapTextInput from "@/components/textInput/textInput"
import { ForwardMessageDropdown } from "@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown"
import { MessagePreview } from "@/components/message/MessagePreview"
import { Skeleton } from "@/components/ui/skeleton"
import { SaysLoadFailure } from "@/lib/http/loadFailure"
import type { ForwardDraft } from "@/components/dialog/useForwardDraft"

/**
 * A forward's form, on a computer's dialog and a phone's page alike: the
 * places to send it to, a note, and the message itself. Its draft is the
 * host's (useForwardDraft), so it starts empty each time it opens.
 */
export function ForwardFields({ draft, toggleToolbar }: { draft: ForwardDraft; toggleToolbar?: boolean }) {
    return (
        <>
            <ForwardMessageDropdown onSelect={draft.setRecipients} />
            {/* Handed on at every key, with no delay: the draft keeps the note
                where typing redraws nothing, and Forward, outside the box, sent
                the words from before a 300 ms delay (CODE-REVIEWER-886 N2).
                Enter forwards on a computer, as a message box sends, with the
                box's latest words, once a place is chosen; before that, and
                on a phone, Enter is a new line (CODE-REVIEWER-897). */}
            <MinimalTiptapTextInput
                className="max-w-full rounded-xl h-auto border bg-secondary/20"
                editorContentClassName="overflow-auto"
                output="html"
                placeholder={"Add a message, if you'd like…"}
                editable={true}
                // Folded behind one Formatting button, as every message box
                // is: the dialog showed all thirteen formatting icons.
                toggleToolbar={toggleToolbar}
                editorClassName="focus:outline-none px-2 py-2"
                onChange={(content) => draft.setNote(content as string)}
                buttonOnclick={draft.recipients.length > 0 ? draft.send : undefined}
            />
            <div className="rounded-lg bg-muted/30 p-3 max-h-64 overflow-y-auto">
                {draft.previewLoading && (
                    <div className="space-y-2">
                        <div className="flex items-center space-x-2">
                            <Skeleton className="h-6 w-6 rounded-full" />
                            <Skeleton className="h-4 w-24" />
                        </div>
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-3/4" />
                    </div>
                )}
                {draft.previewError && !draft.previewLoading && (
                    <div className="text-sm text-muted-foreground text-center py-2">
                        {/* Said here, once: the draft's reads are quiet (OWN_ERRORS), so no toast says it too. */}
                        <SaysLoadFailure />
                        Couldn&apos;t load the message preview.
                    </div>
                )}
                {draft.preview && !draft.previewLoading && <MessagePreview {...draft.preview} />}
            </div>
        </>
    )
}
