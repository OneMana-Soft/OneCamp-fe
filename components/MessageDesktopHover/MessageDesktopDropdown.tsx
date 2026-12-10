"use client"

import type { AddOnAction } from "@/lib/addOns/core"
import { useEffect, useRef, useState, type ReactNode } from "react"
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Button } from "@/components/ui/button"
import { DeleteConfirm } from "@/components/message/deleteConfirm"
import { AlarmClock, Copy, Forward, Link, ListTodo, MoreHorizontal, Pencil, Quote, Reply, Trash2 } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { ACTION_TIP_END } from "@/components/MessageDesktopHover/actionTip"
import { useLaterActions, useSavedEntry } from "@/hooks/useLater"
import { reminderChoices } from "@/lib/utils/later"
import type { LaterTarget } from "@/components/later/SaveForLater"
import { useToast } from "@/hooks/use-toast"
import { htmlToPreviewText } from "@/lib/utils/htmlToPreviewText"
import { canDo, type MessageActionId, type MessageCan } from "@/lib/conversation/messageActions"
import { loadedMenu, loadMenu } from "@/components/MessageDesktopHover/moreMenuLoad"
import type { MessageMoreIcons, MessageMoreParts } from "@/components/MessageDesktopHover/messageMoreMenu"

/**
 * The open menu's icons stay here, in the page's first load, and go to the body as a prop: a lazy
 * body that drew icons the page lacks would re-key them and re-merge the task panel's pool
 * (TABLE-282's icon rule). The delete ask's frame (DeleteConfirm) goes the same way: other pages
 * load it statically, so a body that imported it would give it a copy of its own.
 */
const MENU_ICONS: MessageMoreIcons = { quote: Reply, forward: Forward, "copy-link": Link, task: ListTodo, request: Quote, "copy-text": Copy, edit: Pencil, remind: AlarmClock, delete: Trash2 }
/**
 * The open menu's drawing pieces go the same way: the trigger loads components/ui/dropdown-menu and
 * components/ui/button with the page anyway, and a body that imported them made its lazy group reach
 * @radix-ui/react-popper and floatMark, which re-cut the layout's chunks (MAIN 00:4x 3 Dec).
 */
const MENU_PARTS: MessageMoreParts = {
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    Button,
}

interface MessageDesktopDropdownProps {
    setIsDropdownOpen: (open: boolean) => void
    /** Follow or unfollow the message's thread (components/conversation FollowMenuItem). */
    followSlot?: ReactNode
    /** Opens the task form drafted from this message. */
    onMakeTask?: () => void
    /** Add as a request (linear-25): handed only to a member, where the message can be quoted. */
    onAddRequest?: () => void
    /** Arms the composer to reply to this message, quoting it. */
    onReply?: () => void
    onForward?: () => void
    /** What an edition adds to the menu (lib/addOns). */
    addOns?: AddOnAction[]
    /** Where the message lives, for Copy link. */
    link?: string
    /** Saving it to Later with a reminder. */
    laterTarget?: LaterTarget | null
    /** The message's words, for Copy text. */
    messageText?: string
    /** Save to memory's row, where AI is on; its kinds load with its side menu. */
    memorySlot?: ReactNode
    /** Pin or unpin, drawn where the message is in a conversation (components/conversation/pins). */
    pinSlot?: ReactNode
    /** Mark unread from here, where the message is in a conversation (conversation/desktopUnread). */
    unreadSlot?: ReactNode
    editMessage: () => void
    isAdmin?: boolean
    isOwner: boolean
    deleteMessage: () => void
    /** The trigger's class: the toolbar's 26px button. */
    triggerClassName?: string
}

/** The menu's rows, which the More trigger lists for the keys (data-actions). */
const MENU: MessageActionId[] = ["quote", "forward", "copy-link", "task", "request", "remind", "pin", "unread", "copy-text", "follow", "edit", "delete"]

/**
 * Fetches it ahead of the press: as a pointer comes near, as the trigger takes focus, as it is pressed, once the page is idle.
 * The idle fetch is the trigger's hidden build: the rows build the toolbar once, hidden, at the page's idle moment
 * (components/message/primeActions), so the trigger imports no idle helper of its own (lib/whenIdle is the layout's;
 * every message page that imported it here re-cut the layout's chunks, MAIN 00:4x 3 Dec).
 */
const warm = () => void loadMenu().catch(() => {})

let primed = false
/**
 * Fetches the open menu at the page's first quiet moment after a message list has drawn (MAIN 02:5x 3 Dec):
 * a list whose rows build no toolbar ahead (a task's comments, a doc's thread: components/rightPanel/messageContent)
 * asks as its rows first mount, so the first press finds the menu here, even on a slow line. Once per page, with
 * the browser's own idle callback, as the rows' hidden build does (components/message/primeActions): lib/whenIdle
 * is the layout's, and a page that imported it re-cut the layout's chunks. Browsers without one (and tests) fetch
 * it on hover, focus or press, as before.
 */
export function primeMoreMenu() {
    if (primed || typeof window.requestIdleCallback !== "function") return
    primed = true
    window.requestIdleCallback(warm, { timeout: 2000 })
}

/** The Remind me row's Later calls, handed to the open menu so its chunk imports no service; runs only while that row is drawn. */
function useRemind(target: LaterTarget) {
    const saved = useSavedEntry(target.itemType, target.itemId)
    const { save, remind } = useLaterActions()
    return (at: Date) =>
        void (saved
            ? remind(saved.id, at)
            : save({ item_type: target.itemType, item_id: target.itemId, link: target.link, title: target.title, context: target.context, remind_at: at.toISOString() })
        ).catch(() => {})
}

/**
 * A message's More menu (design v3 chat, C20): the trigger, the menu's rule
 * (lib/conversation/messageActions) and what its rows act with. The open menu
 * (messageMoreMenu: its four groups, Remind me, the in-place delete ask) is a
 * chunk of its own, fetched before the press; a press that comes first opens
 * the menu as the chunk lands, whole, never an empty menu. When it can't come,
 * the press says so in a lazy overlay's words and the next press asks again.
 */
export default function MessageDesktopDropdown({
    isOwner,
    isAdmin,
    setIsDropdownOpen,
    followSlot,
    onMakeTask,
    onAddRequest,
    onReply,
    onForward,
    addOns,
    link,
    laterTarget,
    messageText,
    memorySlot,
    pinSlot,
    unreadSlot,
    editMessage,
    deleteMessage,
    triggerClassName,
}: MessageDesktopDropdownProps) {
    const [open, setOpen] = useState(false)
    const [confirming, setConfirming] = useState(false)
    const Open = loadedMenu()
    const { toast } = useToast()
    const trigger = useRef<HTMLButtonElement>(null)
    // Built hidden: the rows' idle build of the toolbar (primeActions). That build fetches the open menu.
    useEffect(() => {
        if (trigger.current?.closest("[hidden]")) warm()
    }, [])
    // The registered rows' rule (lib/conversation/messageActions): what this menu was handed, and who you are to it.
    const can: MessageCan = {
        isOwner,
        isAdmin,
        has: { quote: onReply, forward: onForward, "copy-link": link, task: onMakeTask, request: onAddRequest, remind: laterTarget, pin: pinSlot, unread: unreadSlot, "copy-text": messageText, follow: followSlot },
    }
    const on = (id: MessageActionId) => canDo(id, can)

    const copy = (text: string, done: string) => {
        void navigator.clipboard?.writeText(text).then(
            () => toast({ title: done }),
            () => toast({ title: "Couldn't copy", variant: "destructive" }),
        )
    }

    const show = (next: boolean) => {
        if (!next) setConfirming(false)
        setOpen(next)
        setIsDropdownOpen(next)
    }
    const ask = (next: boolean) => {
        if (!next || loadedMenu()) return show(next)
        // A press before the chunk is here opens the menu as it lands, whole.
        void loadMenu().then(
            () => show(true),
            () => toast({ title: "Couldn't open More actions", description: "Check your connection, then try again.", variant: "destructive" }),
        )
    }

    return (
        <DropdownMenu open={open} onOpenChange={ask}>
            {/* Labelled by a CSS tip (actionTip.ts): the toolbar this sits in is
                built on every hover, and a Radix tooltip here cost more than the
                menu's trigger itself. */}
            <DropdownMenuTrigger asChild>
                <Button
                    ref={trigger}
                    aria-label="More actions"
                    data-tip="More actions"
                    data-actions={MENU.filter(on).join(" ")}
                    variant="ghost"
                    size="icon"
                    className={cn("h-8 w-8", triggerClassName, ACTION_TIP_END)}
                    onPointerEnter={warm}
                    onPointerDown={warm}
                    onFocus={warm}
                >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            {Open && (
                <Open
                    on={on}
                    icons={MENU_ICONS}
                    parts={MENU_PARTS}
                    deleteConfirm={DeleteConfirm}
                    onReply={onReply}
                    onForward={onForward}
                    onCopyLink={link ? () => copy(new URL(link, window.location.origin).toString(), "Link copied") : undefined}
                    onMakeTask={onMakeTask}
                    onAddRequest={onAddRequest}
                    laterTarget={laterTarget}
                    useRemind={useRemind}
                    choices={reminderChoices}
                    pinSlot={pinSlot}
                    unreadSlot={unreadSlot}
                    memorySlot={memorySlot}
                    addOns={addOns}
                    onCopyText={messageText ? () => copy(htmlToPreviewText(messageText), "Text copied") : undefined}
                    followSlot={followSlot}
                    editMessage={editMessage}
                    deleteMessage={deleteMessage}
                    confirming={confirming}
                    setConfirming={setConfirming}
                />
            )}
        </DropdownMenu>
    )
}
