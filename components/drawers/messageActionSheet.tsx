"use client"

import * as React from "react"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { useRouter } from "next/navigation"
import {
    AlarmClock,
    Bell,
    BellOff,
    Bookmark,
    BookmarkCheck,
    Copy,
    Forward,
    Link,
    ListTodo,
    Loader2,
    Mail,
    MessageSquareText,
    Pencil,
    Quote,
    SmilePlus,
    Reply,
    Trash2,
    X,
} from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard"
import { COPIED } from "@/lib/chat/messageActionLabels"
import { useMessageAddOn } from "@/lib/addOns/messages"
import { useLaterActions, useSavedEntry } from "@/hooks/useLater"
import { reminderChoices } from "@/lib/utils/later"
import type { LaterTarget } from "@/components/later/SaveForLater"
import { ChatFace } from "@/components/message/chatFace"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { REMOVE_PREVIEWS_EVENT } from "@/lib/links/externalLinks"
import { feedback } from "@/lib/ui/feedback"
import { clockTime } from "@/lib/utils/date/clock"
import { noteReaction, quickReactions, readRecentReactions, type QuickReaction } from "@/lib/chat/recentReactions"
import { Button } from "@/components/ui/button"
import { DeleteConfirm } from "@/components/message/deleteConfirm"
import { PinSheetRow } from "@/components/conversation/pins/PinSheetRow"
import type { ConversationRef } from "@/lib/conversation/types"
import { useThreadFollow } from "@/components/conversation/useThreadFollow"
import { canDo, type MessageActionId } from "@/lib/conversation/messageActions"
import { MESSAGE_WORDS } from "@/lib/conversation/messageWords"
import store from "@/store/store"
import { openUI } from "@/store/slice/uiSlice"
import { useIsMember } from "@/hooks/useIsMember"
import type { MessageRef } from "@/lib/customers/requests"

/** The phone's words, where its tile is short or its row does a phone's own version; the rest are the menu's (lib/conversation/messageWords). */
export const PHONE_WORDS: Partial<Record<MessageActionId, string>> = { thread: "Thread", react: "Pick another reaction", save: "Save", quote: "Quote", remind: "Remind me tomorrow morning" }
const says = (id: MessageActionId) => PHONE_WORDS[id] ?? MESSAGE_WORDS[id]

/** A message's link cards drawn on the page: their box carries the message's id (components/message/linkPreviewsBody). */
const drawnPreviews = (id: string) =>
    [...document.querySelectorAll("[data-previews-of]")]
        .filter((box) => box.getAttribute("data-previews-of") === id)
        .reduce((n, box) => n + box.querySelectorAll("[data-link-preview]").length, 0)

/** The message the sheet acts on, drawn lifted above it (C61). */
export interface MessageSheetPreview {
    name: string
    profileKey?: string
    userUUID?: string
    isBot?: boolean
    html: string
    createdAt: string
}

/**
 * The phone's six quick reactions until you have used six of your own: your
 * six most recent, as the desktop toolbar's three (lib/chat/recentReactions).
 */
export const SHEET_EMOJIS: readonly QuickReaction[] = [
    { id: "white_check_mark", native: "✅", label: "done" },
    { id: "eyes", native: "👀", label: "looking" },
    { id: "raised_hands", native: "🙌", label: "nice work" },
    { id: "rocket", native: "🚀", label: "rocket" },
    { id: "tada", native: "🎉", label: "celebrate" },
    { id: "+1", native: "👍", label: "thumbs up" },
]

export interface MessageActionSheetProps {
    open: boolean
    onOpenChange: (open: boolean) => void
    preview?: MessageSheetPreview | null
    /** The message's own thread, for Reply in thread and Copy link; a reply has none. */
    threadPath?: string
    /** On the thread's own page: no tile to open the thread it is on. */
    inThread?: boolean
    forwardPath?: string
    laterTarget?: LaterTarget | null
    onReply?: () => void
    onAddEmoji: () => void
    handleEmojiClick: (emojiId: string) => void
    makeTask?: () => void
    copyText: () => void
    editMessage: () => void
    deleteMessage: () => void
    isOwner?: boolean
    isAdmin?: boolean
    messageText?: string
    /** The message's id, for "Remove preview" on its link cards (chat P4): its sender or an admin. */
    linkPreviewsOf?: string
    /** The conversation the message may be pinned in (chat B25), and the message. */
    pin?: { conversation: ConversationRef | null; messageId: string }
    /** The thread the message roots (its own id), for Follow thread: replies yet or not. */
    followRoot?: string
    /** Mark unread (or Mark thread unread), worked out by the host (useSheetUnread): the sheet only draws the row. */
    unread?: { label: string; busy?: boolean; run: () => void } | null
    /** What Add as a request quotes where the sheet has no laterTarget (a thread's reply): its text and its ids. */
    quoted?: Quoted | null
}

/** A message as Add as a request quotes it: its text (HTML) and its ids, which the dialog makes the source of. */
export interface Quoted {
    html?: string
    message: MessageRef
}

/** A saved-for-later target as Add as a request quotes it: a message, a chat message or a comment by its own kind; nothing else is quoted. */
export function quotedOf(target: LaterTarget | null | undefined, html?: string): Quoted | null {
    if (!target) return null
    const link = target.link
    if (target.itemType === "post") return { html, message: { postUUID: target.itemId, link } }
    if (target.itemType === "chat") return { html, message: { chatMessageID: target.itemId, link } }
    if (target.itemType === "comment") return { html, message: { commentUUID: target.itemId, link } }
    return null
}

function Tile({ action, icon: Icon, label, onClick, active }: { action: MessageActionId; icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; active?: boolean }) {
    return (
        <button
            type="button"
            data-action={action}
            onClick={onClick}
            className={cn(
                "flex h-[72px] flex-1 flex-col items-center justify-center gap-1.5 rounded-[14px] bg-sunken text-ui-sm font-medium text-ink transition-colors active:bg-press",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
            )}
        >
            <Icon className={cn("size-[22px]", active ? "text-brand-text" : "text-ink-2")} />
            {label}
        </button>
    )
}

function Row({ action, icon: Icon, label, onClick, danger, busy, buttonRef }: { action?: MessageActionId; icon: React.ComponentType<{ className?: string }>; label: string; onClick: () => void; danger?: boolean; busy?: boolean; buttonRef?: React.Ref<HTMLButtonElement> }) {
    return (
        <button
            ref={buttonRef}
            type="button"
            data-action={action}
            // Busy (V-699, DB-123 F3): it says so and takes no tap until its work is known.
            aria-busy={busy || undefined}
            onClick={() => {
                if (!busy) onClick()
            }}
            className={cn(
                "flex h-12 w-full items-center gap-3 border-b border-line px-1 text-left text-ui last:border-b-0 active:bg-hover",
                "focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring",
                danger ? "text-danger-ink" : "text-ink",
            )}
        >
            {busy ? <Loader2 className="size-[18px] animate-spin text-ink-3" /> : <Icon className={cn("size-[18px]", danger ? "text-danger-ink" : "text-ink-3")} />}
            {label}
        </button>
    )
}

/**
 * "Follow thread" or "Unfollow thread" (V-699): the More menu's
 * FollowMenuItem as a sheet row, on the one standing (useThreadFollow). The
 * sheet closes as it follows; the thread page's bell shows the standing.
 */
function FollowRow({ root, onDone }: { root: string; onDone: () => void }) {
    const { following, loading, label, toggle } = useThreadFollow(root)
    return (
        <Row
            action="follow"
            icon={following ? BellOff : Bell}
            label={label}
            busy={loading}
            onClick={() => {
                onDone()
                void toggle()
            }}
        />
    )
}

/**
 * The phone's long-press sheet (design v3 chat, C61). The pressed message is
 * lifted above the sheet as a copy on the raised surface (iMessage's
 * pattern), so you see what you act on; the sheet is the shared one
 * (components/ui/drawer: the pop step at e4, 20px top corners, the 36×5
 * grabber and its one scrim, 32% ink with no blur): six recent reactions at
 * 44px and a "+", three 72px tiles (Reply in thread, Reply with quote, Save),
 * then 48px rows. Edit and Delete are yours only; Delete is in danger ink and
 * asks first. A light buzz marks the threshold where the phone has one.
 * Reduced motion: it simply appears. A phone's thread page opens it too, for
 * its root (inThread) and its replies (no threadPath: no tiles, no link).
 */
export function MessageActionSheet({
    open,
    onOpenChange,
    preview,
    threadPath,
    inThread,
    forwardPath,
    laterTarget,
    onReply,
    onAddEmoji,
    handleEmojiClick,
    makeTask,
    copyText,
    editMessage,
    deleteMessage,
    isOwner,
    isAdmin,
    messageText,
    linkPreviewsOf,
    pin,
    followRoot,
    unread,
    quoted,
}: MessageActionSheetProps) {
    const router = useRouter()
    const copyToClipboard = useCopyToClipboard()
    // What an edition adds to a message (lib/addOns): rows here, and what shows under them.
    const addOn = useMessageAddOn(messageText || "")
    // The message's link cards (components/message/linkPreviewsBody), which its
    // sender or an admin may take off: the cards listen for this event. Counted
    // as drawn on the page, so a link with no card (previews switched off, a
    // page the server couldn't read) offers nothing to take off.
    const previewCount = open && linkPreviewsOf && (isOwner || isAdmin) ? drawnPreviews(linkPreviewsOf) : 0
    // Delete asks here, in the sheet, as a computer's More menu does (SD-5).
    const [confirmingDelete, setConfirmingDelete] = React.useState(false)
    // The question takes the asking row's place, so the focus goes with it:
    // to its Cancel, and back to the row when it's cancelled. Left on the
    // removed row, a keyboard or a screen reader lost its place in the sheet.
    const cancelDeleteRef = React.useRef<HTMLButtonElement>(null)
    const deleteRowRef = React.useRef<HTMLButtonElement>(null)
    const askedDelete = React.useRef(false)
    React.useEffect(() => {
        if (confirmingDelete) cancelDeleteRef.current?.focus()
        else if (askedDelete.current && open) deleteRowRef.current?.focus()
        askedDelete.current = confirmingDelete
    }, [confirmingDelete, open])
    const saved = useSavedEntry(laterTarget?.itemType ?? "post", laterTarget?.itemId ?? "")
    const { save, remove } = useLaterActions()

    React.useEffect(() => {
        // The long press that opened the sheet (mobile F3: impact).
        if (open) feedback("impact")
        if (!open) setConfirmingDelete(false)
    }, [open])

    // Read as the sheet opens: the reaction you used last is first.
    const emojis = React.useMemo(() => (open ? quickReactions(readRecentReactions(), SHEET_EMOJIS, SHEET_EMOJIS.length) : SHEET_EMOJIS), [open])

    const close = () => onOpenChange(false)
    // Add as a request (linear-25): a member's, for a message that can be quoted (one that has its place to come back to).
    const member = useIsMember()
    // The dialog quotes the text and makes the source of the message's ids (lib/customers/requests).
    const quote = quoted ?? quotedOf(laterTarget, messageText)
    const addRequest = member && quote ? () => store.dispatch(openUI({ key: "customerRequest", data: quote })) : undefined
    const then = (fn: () => void, delay = 0) => () => {
        close()
        if (delay) window.setTimeout(fn, delay)
        else fn()
    }

    const toggleSave = () => {
        if (!laterTarget) return
        close()
        const run = saved
            ? remove(saved.id)
            : save({ item_type: laterTarget.itemType, item_id: laterTarget.itemId, link: laterTarget.link, title: laterTarget.title, context: laterTarget.context, remind_at: null })
        run.catch(() => {})
    }
    const remindTomorrow = () => {
        if (!laterTarget) return
        close()
        const at = reminderChoices(new Date()).find((c) => c.key === "tomorrow")!.at
        const run = saved
            ? Promise.resolve()
            : save({ item_type: laterTarget.itemType, item_id: laterTarget.itemId, link: laterTarget.link, title: laterTarget.title, context: laterTarget.context, remind_at: at.toISOString() })
        run.catch(() => {})
    }

    return (
        // The shared sheet (components/ui/drawer): its one scrim, which leaves the
        // page when a close is interrupted (the long-press sheet's own could
        // stay over it and take every tap), its grabber and its motion.
        <Drawer open={open} onOpenChange={onOpenChange} detent="medium" shouldScaleBackground={false}>
            <DrawerContent
                data-message-sheet=""
                aria-describedby={undefined}
                className="max-h-[80dvh]"
                above={preview && (
                    <div data-sheet-preview="" className="pointer-events-none absolute inset-x-3 bottom-full mb-3 animate-preview-lift rounded-2xl bg-raised p-3 shadow-e3">
                        <div className="flex items-start gap-2.5">
                            <ChatFace name={preview.name} profileKey={preview.profileKey} userUUID={preview.userUUID} isBot={preview.isBot} size={32} />
                            <div className="min-w-0 flex-1">
                                <div className="flex h-5 items-center gap-2">
                                    <span className="truncate text-ui font-semibold text-ink">{preview.name}</span>
                                    <span className="shrink-0 text-meta tabular-nums text-ink-3">{clockTime(preview.createdAt)}</span>
                                </div>
                                <p className="line-clamp-4 whitespace-pre-line text-body text-ink">{htmlToPreviewText(preview.html)}</p>
                            </div>
                        </div>
                    </div>
                )}
            >
                <DrawerTitle className="sr-only">Message actions</DrawerTitle>
                <div className="flex flex-col gap-4 px-4 pb-4 pt-3">
                    <div className="flex items-center justify-between">
                        {emojis.map((e) => (
                            <button
                                key={e.id}
                                type="button"
                                aria-label={`React with ${e.label}`}
                                onClick={then(() => {
                                    noteReaction(e)
                                    handleEmojiClick(e.id)
                                })}
                                className="flex size-11 items-center justify-center rounded-xl text-2xl transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-ring"
                            >
                                {e.native}
                            </button>
                        ))}
                        <button
                            type="button"
                            data-action="react"
                            aria-label={says("react")}
                            onClick={() => onAddEmoji()}
                            className="flex size-11 items-center justify-center rounded-xl bg-sunken text-ink-2 focus-visible:outline-2 focus-visible:outline-ring"
                        >
                            <SmilePlus className="size-5" />
                        </button>
                    </div>

                    {((threadPath && !inThread) || onReply || laterTarget) && (
                        <div className="flex gap-2">
                            {threadPath && !inThread && <Tile action="thread" icon={MessageSquareText} label={says("thread")} onClick={then(() => router.push(threadPath))} />}
                            {onReply && <Tile action="quote" icon={Reply} label={says("quote")} onClick={then(onReply)} />}
                            {laterTarget && <Tile action="save" icon={saved ? BookmarkCheck : Bookmark} label={saved ? "Saved" : says("save")} active={!!saved} onClick={toggleSave} />}
                        </div>
                    )}

                    <div className="flex flex-col">
                        <Row action="copy-text" icon={Copy} label={says("copy-text")} onClick={then(copyText)} />
                        {threadPath && (
                            <Row
                                action="copy-link"
                                icon={Link}
                                label={says("copy-link")}
                                onClick={then(() => copyToClipboard.copy(`${window.location.protocol}//${window.location.host}${threadPath}`, COPIED.link))}
                            />
                        )}
                        {makeTask && <Row action="task" icon={ListTodo} label={says("task")} onClick={then(makeTask, 150)} />}
                        {addRequest && <Row action="request" icon={Quote} label={says("request")} onClick={then(addRequest, 150)} />}
                        {laterTarget && !saved && <Row action="remind" icon={AlarmClock} label={says("remind")} onClick={remindTomorrow} />}
                        {followRoot && <FollowRow root={followRoot} onDone={close} />}
                        {forwardPath && <Row action="forward" icon={Forward} label={says("forward")} onClick={then(() => router.push(forwardPath))} />}
                        {pin && <PinSheetRow conversation={pin.conversation} messageId={pin.messageId} onDone={close} />}
                        {/* Mail, the envelope of "mark as unread": the app's shell already loads it, so the sheet's
                            lazy group brings no icon of its own (CircleDot would re-cut the task panel's chunks). */}
                        {unread && (
                            <Row
                                action="unread"
                                icon={Mail}
                                label={unread.label}
                                busy={unread.busy}
                                onClick={() => {
                                    close()
                                    unread.run()
                                }}
                            />
                        )}
                        {addOn.actions.map(({ key, label, icon, busy, run }) => (
                            <Row key={key} icon={icon} label={label} busy={busy} onClick={run} />
                        ))}
                        {previewCount > 0 && (
                            <Row
                                icon={X}
                                label={previewCount > 1 ? "Remove previews" : "Remove preview"}
                                onClick={then(() => window.dispatchEvent(new CustomEvent(REMOVE_PREVIEWS_EVENT, { detail: linkPreviewsOf })))}
                            />
                        )}
                        {canDo("edit", { isOwner: !!isOwner, isAdmin, has: {} }) && <Row action="edit" icon={Pencil} label={says("edit")} onClick={then(editMessage)} />}
                        {canDo("delete", { isOwner: !!isOwner, isAdmin, has: {} }) &&
                            (confirmingDelete ? (
                                <DeleteConfirm className="py-3">
                                    <Button ref={cancelDeleteRef} size="lg" variant="ghost" onClick={() => setConfirmingDelete(false)}>
                                        Cancel
                                    </Button>
                                    <Button size="lg" variant="destructive" onClick={then(deleteMessage, 100)}>
                                        Delete
                                    </Button>
                                </DeleteConfirm>
                            ) : (
                                <Row action="delete" icon={Trash2} label={says("delete")} danger onClick={() => setConfirmingDelete(true)} buttonRef={deleteRowRef} />
                            ))}
                    </div>

                    {addOn.below}
                </div>
            </DrawerContent>
        </Drawer>
    )
}
