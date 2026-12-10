"use client"

import type { ComponentType, ReactNode } from "react"
import type * as Menu from "@/components/ui/dropdown-menu"
import type { Button as UiButton } from "@/components/ui/button"
import type { AddOnAction } from "@/lib/addOns/core"
import type { MessageActionId } from "@/lib/conversation/messageActions"
import { MESSAGE_WORDS } from "@/lib/conversation/messageWords"
import type { LaterTarget } from "@/components/later/SaveForLater"
import type { reminderChoices } from "@/lib/utils/later"

/**
 * The open More menu of a message (MessageDesktopDropdown), a chunk of its own:
 * the page carries the trigger and the menu's rule, and this comes as the
 * trigger is approached, focused or pressed, or once the page is idle. It
 * draws; everything it acts with comes from the trigger as props (the
 * registry's rule, the Later calls, the copies), so it imports no
 * service and nothing the page's shared code holds. The registry's words it
 * brings itself (lib/conversation/messageWords): only an open menu, the phone's
 * sheet and the keys draw them, so no first load carries them (MAIN 23:0x 2 Dec).
 */
export interface MessageMoreMenuProps {
    /** The menu's rule for a row (canDo over what the trigger was handed). */
    on: (id: MessageActionId) => boolean
    /** The rows' icons. The trigger imports them and hands them in, so this open body brings no icon the page doesn't already load (TABLE-282's icon rule). */
    icons: MessageMoreIcons
    /** The menu's drawing pieces, which the trigger loads with the page and hands in: a body that imported them made its lazy group reach @radix-ui/react-popper and components/ui/floatMark and re-cut the layout's chunks (MAIN 00:4x 3 Dec). */
    parts: MessageMoreParts
    onReply?: () => void
    onForward?: () => void
    onCopyLink?: () => void
    onMakeTask?: () => void
    /** Add as a request (linear-25): a member's, where the message can be quoted. */
    onAddRequest?: () => void
    laterTarget?: LaterTarget | null
    /** The Remind me row's Later calls: the trigger's hook, run only while the menu is open. */
    useRemind: (target: LaterTarget) => (at: Date) => void
    /** The Remind me row's choices (lib/utils/later). */
    choices: typeof reminderChoices
    pinSlot?: ReactNode
    unreadSlot?: ReactNode
    memorySlot?: ReactNode
    addOns?: AddOnAction[]
    onCopyText?: () => void
    followSlot?: ReactNode
    editMessage: () => void
    deleteMessage: () => void
    /** Whether Delete is asking "Delete for everyone?" in place. */
    confirming: boolean
    setConfirming: (asking: boolean) => void
    /** The in-place ask's frame (components/message/deleteConfirm). The trigger imports it and hands it in: other pages load it statically, so a body that imported it would give it a copy of its own (TABLE-282's rule). */
    deleteConfirm: ComponentType<{ children: ReactNode; className?: string }>
}

const ITEM_ICON = "text-ink-3"

/** An icon a row draws. */
type Icon = ComponentType<{ className?: string; "aria-hidden"?: "true" }>
/** The actions whose rows draw an icon. */
type IconRow = "quote" | "forward" | "copy-link" | "task" | "request" | "copy-text" | "edit" | "remind" | "delete"
/** The icons this menu draws its rows with, by the row's action: handed in by the trigger. */
export type MessageMoreIcons = Record<IconRow, Icon>
/** The pieces this menu draws with (components/ui/dropdown-menu, components/ui/button): handed in by the trigger. */
export type MessageMoreParts = Pick<
    typeof Menu,
    | "DropdownMenuContent"
    | "DropdownMenuGroup"
    | "DropdownMenuItem"
    | "DropdownMenuSeparator"
    | "DropdownMenuShortcut"
    | "DropdownMenuSub"
    | "DropdownMenuSubContent"
    | "DropdownMenuSubTrigger"
> & { Button: typeof UiButton }

/** A row drawn by its own component (pin, unread, follow), stamped with its id for the keys. */
const Slotted = ({ id, children }: { id: MessageActionId; children: ReactNode }) => (
    <div data-action={id} className="contents">
        {children}
    </div>
)

/** "Remind me ›": saves the message to Later with a reminder, one click a time. */
function RemindMeItems({ target, useRemind, choices, word, icon: AlarmClock, parts }: { target: LaterTarget; useRemind: MessageMoreMenuProps["useRemind"]; choices: typeof reminderChoices; word: string; icon: Icon; parts: MessageMoreParts }) {
    const { DropdownMenuItem, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } = parts
    const pick = useRemind(target)
    return (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger data-action="remind">
                <AlarmClock className={ITEM_ICON} aria-hidden="true" /> {word}
            </DropdownMenuSubTrigger>
            {/* Each choice on one line, as Save for later's (D1 N1): at w-60 "Tomorrow morning" and its
                time wrapped to a 52px row among 32px ones. */}
            <DropdownMenuSubContent className="pop-surface w-64 p-1">
                {choices(new Date()).map((c) => (
                    <DropdownMenuItem key={c.key} onSelect={() => pick(c.at)}>
                        {c.label}
                        <DropdownMenuShortcut className="whitespace-nowrap tabular-nums">{c.hint}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    )
}

/**
 * The menu, in four groups: answering the message (reply with a quote,
 * forward, copy link), keeping it (make a task, remind me, pin, mark unread,
 * save to memory, an edition's rows, copy text), following it, and changing it
 * (edit, delete). Delete asks in place, inside the menu ("Delete for
 * everyone?"), not in a dialog over the page. Destructive items are danger
 * ink, never a red fill.
 */
/**
 * As the menu leaves, Radix hands focus back to its trigger. An action that has already moved it keeps it
 * (Edit's box, which takes the caret as it opens; a dialog's field): focus goes back only from nowhere.
 * Without this, Edit chosen from the keys (E) lost its caret to the trigger once the menu's exit ended, and
 * Escape no longer reached the box (slack-11 H4).
 */
const keepMovedFocus = (e: Event) => {
    const at = document.activeElement
    if (at && at !== document.body) e.preventDefault()
}

export default function MessageMoreMenu(p: MessageMoreMenuProps) {
    const { on } = p
    const { DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator, Button } = p.parts
    const Trash2 = p.icons.delete
    const DeleteConfirm = p.deleteConfirm
    /** A row of the registered actions, by its words and its icon. */
    const row = (id: IconRow, onSelect: (() => void) | undefined) => {
        if (!onSelect || !on(id)) return null
        const Icon = p.icons[id]
        return (
            <DropdownMenuItem data-action={id} onSelect={onSelect}>
                <Icon className={ITEM_ICON} aria-hidden="true" /> {MESSAGE_WORDS[id]}
            </DropdownMenuItem>
        )
    }
    const canEdit = on("edit")
    const canDelete = on("delete")
    const answering = on("quote") || on("forward") || on("copy-link")
    const keeping = on("task") || on("request") || on("remind") || !!p.memorySlot || on("pin") || on("unread") || !!p.addOns?.length || on("copy-text")

    return (
        // data-more-menu: the open menu's own mark (e2e/coldChunks holds this chunk by it, for a truly cold open).
        <DropdownMenuContent data-more-menu="" className="pop-surface w-60 p-1" align="end" onCloseAutoFocus={keepMovedFocus}>
            {answering && (
                <DropdownMenuGroup>
                    {row("quote", p.onReply)}
                    {row("forward", p.onForward)}
                    {row("copy-link", p.onCopyLink)}
                </DropdownMenuGroup>
            )}
            {answering && keeping && <DropdownMenuSeparator />}
            {keeping && (
                <DropdownMenuGroup>
                    {row("task", p.onMakeTask)}
                    {row("request", p.onAddRequest)}
                    {p.laterTarget && on("remind") && <RemindMeItems target={p.laterTarget} useRemind={p.useRemind} choices={p.choices} word={MESSAGE_WORDS.remind} icon={p.icons.remind} parts={p.parts} />}
                    {on("pin") && <Slotted id="pin">{p.pinSlot}</Slotted>}
                    {on("unread") && <Slotted id="unread">{p.unreadSlot}</Slotted>}
                    {p.memorySlot}
                    {p.addOns?.map(({ key, label, icon: Icon, busy, run }) => (
                        <DropdownMenuItem key={key} onSelect={run} disabled={busy}>
                            <Icon className={ITEM_ICON} aria-hidden="true" /> {label}
                        </DropdownMenuItem>
                    ))}
                    {row("copy-text", p.onCopyText)}
                </DropdownMenuGroup>
            )}
            {on("follow") && (
                <>
                    <DropdownMenuSeparator />
                    <Slotted id="follow">{p.followSlot}</Slotted>
                </>
            )}
            {(canEdit || canDelete) && (answering || keeping || on("follow")) && <DropdownMenuSeparator />}
            {canEdit && row("edit", p.editMessage)}
            {canDelete &&
                (p.confirming ? (
                    <DeleteConfirm className="px-2 pb-1.5 pt-1">
                        <DropdownMenuItem asChild onSelect={(e) => { e.preventDefault(); p.setConfirming(false) }}>
                            <Button size="xs" variant="ghost">
                                Cancel
                            </Button>
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild onSelect={p.deleteMessage}>
                            <Button size="xs" variant="destructive">
                                Delete
                            </Button>
                        </DropdownMenuItem>
                    </DeleteConfirm>
                ) : (
                    <DropdownMenuItem
                        data-action="delete"
                        className="text-danger-ink focus:text-danger-ink [&_svg]:text-danger-ink"
                        onSelect={(e) => {
                            // Ask here, in the menu, and keep it open.
                            e.preventDefault()
                            p.setConfirming(true)
                        }}
                    >
                        <Trash2 aria-hidden="true" /> {MESSAGE_WORDS.delete}
                    </DropdownMenuItem>
                ))}
        </DropdownMenuContent>
    )
}
