import type { MessageActionId } from "@/lib/conversation/messageActions"
import { MESSAGE_WORDS } from "@/lib/conversation/messageWords"
import type { APP_KEYS_ASK } from "@/hooks/useAppKeys"

/**
 * A conversation's message keys (slack-11 H4), as Slack's, in their own chunk: the list is one Tab stop,
 * Up/Down/Home/End move between messages, Enter opens the focused message's More menu, the letters the
 * keys below name act on it, and Up in an empty composer edits your own last message.
 * components/conversation/useMessageFocus loads it, and the layout hands it what it acts with (the Go-to
 * chord's state, the shortcuts list: appMessageKeys), so this chunk imports nothing of the app's but the registered words
 * (lib/conversation/messageWords), which come with it: no first load carries them (MAIN 23:0x 2 Dec).
 *
 * Every key acts through the message's own controls: its toolbar's buttons and its More menu's items, which
 * draw only what the person may do (the menu's rule), so a key the message doesn't offer does nothing.
 * Esc is H3's (lib/keys/escape): an open menu closes first.
 */

type Rows = { keys: string; does: string }[]
export interface MessageKeysDeps {
    /** lib/goKeys: the key after G is the Go-to chord's. */
    goArmed: () => boolean
    /** lib/shortcuts/pageGroups: the shortcuts list's page groups. */
    showPageKeys: (group: { title: string; rows: Rows }) => () => void
}
export type MessageKeys = ReturnType<typeof messageFocusKeys>

const ROW = "[data-message-row]:not([data-failed])"
/** The list's scroller (components/message/MessageListVirtua): a Tab stop of its own until the keys bind. */
const VIEWPORT = "[data-message-viewport]"
/** Where focus goes when a message's control opens something over the page: a menu, a picker, a dialog. */
const OVER = "[role=menu],[role=dialog],[role=listbox]"
/** A field takes the caret it is given (Edit's box, a note): focus coming to one is never moved. */
const FIELD = 'input,textarea,select,[contenteditable="true"]'
const MOVES = ["ArrowUp", "ArrowDown", "Home", "End"]
const KEY_WORDS: Record<string, string> = { ArrowRight: "→", Delete: "Delete", Backspace: "Backspace", Enter: "Enter" }

/** The keys that act on a focused message (KeyboardEvent.key; letters lower case), in the menu's order. */
export const MESSAGE_KEYS: Partial<Record<MessageActionId, string[]>> = {
    thread: ["t", "ArrowRight"],
    react: ["r"],
    save: ["a"],
    forward: ["f"],
    remind: ["m"],
    pin: ["p"],
    unread: ["u"],
    edit: ["e"],
    // A Mac's delete key sends Backspace, which the app takes as Delete elsewhere too (calendar/planWeek, block-commands).
    delete: ["Delete", "Backspace"],
}
const KEYED = Object.entries(MESSAGE_KEYS) as [MessageActionId, string[]][]

/** The toolbar's actions; every other is the More menu's. */
const TOOLBAR: MessageActionId[] = ["thread", "react", "save"]

/** The Message group's other rows: moving between messages and opening More. */
export const MESSAGE_FOCUS_ROWS: Readonly<Rows> = [
    { keys: "↑ or ↓", does: "Previous or next message" },
    { keys: "Home or End", does: "First or last message" },
    { keys: "Enter", does: "More actions for the message" },
    { keys: "↑ in an empty composer", does: "Edit your last message" },
]

/** Keys are a computer's: a touch phone never hears them; its long-press sheet draws the same rows. */
const fine = () => window.matchMedia?.("(hover: hover) and (pointer: fine)").matches ?? true

const bare = (e: KeyboardEvent) => !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey

/** Hands what `find` finds to `then`, trying a frame at a time for about half a second. */
function when<T>(find: () => T | null | undefined, then: (t: T) => void, tries = 30) {
    const t = find()
    if (t) then(t)
    else if (tries > 1) requestAnimationFrame(() => when(find, then, tries - 1))
}

/** The row's toolbar while it shows (it mounts as focus comes into the row). */
const toolbarOf = (row: HTMLElement) => {
    const bar = row.querySelector<HTMLElement>("[data-message-toolbar]")
    return bar && !bar.closest("[hidden]") ? bar : null
}
const moreOf = (row: HTMLElement) => toolbarOf(row)?.querySelector<HTMLElement>('[aria-label="More actions"]')

/** Presses a control, or the first one a slot's wrapper holds. */
const press = (el: HTMLElement) => (el.matches('button,[role="menuitem"]') ? el : el.querySelector<HTMLElement>('button,[role="menuitem"]'))?.click()

/** Opens a menu as a keyboard's Enter on its `trigger` does (a click never opens Radix's), and hands it the open menu. */
function openMenu(trigger: HTMLElement, then?: (menu: HTMLElement) => void) {
    trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    // The open menu is a chunk of its own (MessageDesktopDropdown): it opens as that lands, so wait for it (up to ~10 s).
    if (then) when(() => document.getElementById(trigger.getAttribute("aria-controls") ?? ""), then, 600)
}

/** Opens the message's own More menu, as a keyboard's Enter on its trigger does, and hands it the open menu. */
function openMore(row: HTMLElement, then?: (menu: HTMLElement) => void) {
    when(
        () => moreOf(row),
        (trigger) => openMenu(trigger, then),
    )
}

/**
 * The message keys as a page runs them: with the layout's Go-to chord (lib/goKeys) and keys list
 * (lib/shortcuts/pageGroups), which the layout hands over at run time (hooks/useAppKeys answers
 * APP_KEYS_ASK in the dispatch), so no chat page's first load imports them (a chat page that did
 * re-cut the layout's chunks: MAIN 00:4x 3 Dec) and neither does this chunk (one that did gave them
 * one more chunk group and re-cut them too: MAIN 03:0x 3 Dec). Asked when first used and kept; with no
 * layout listening (a phone's, which has no Go-to chord) G arms nothing and the list shows no group.
 */
export function appMessageKeys() {
    const ASK: typeof APP_KEYS_ASK = "onecamp:app-keys"
    let handed: MessageKeysDeps | undefined
    const layout = () => {
        if (!handed) document.dispatchEvent(new CustomEvent<(keys: MessageKeysDeps) => void>(ASK, { detail: (keys) => (handed = keys) }))
        return handed
    }
    return messageFocusKeys({
        goArmed: () => layout()?.goArmed() ?? false,
        showPageKeys: (group) => layout()?.showPageKeys(group) ?? (() => {}),
    })
}

/** The message keys, acting with what they are handed (appMessageKeys, or a test's own). */
export function messageFocusKeys({ goArmed, showPageKeys }: MessageKeysDeps) {
    /** The action a key names (letters in either case, no modifier), if any. */
    const actionForKey = (e: KeyboardEvent) =>
        e.ctrlKey || e.metaKey || e.altKey ? undefined : KEYED.find(([, keys]) => keys.includes(e.key.length === 1 ? e.key.toLowerCase() : e.key))?.[0]

    /** The shortcuts list's Message group: each keyed action, by the menu's words. */
    const messageKeyRows = (say: (key: string) => string = (k) => k): Rows =>
        KEYED.map(([id, keys]) => ({ keys: keys.map((k) => KEY_WORDS[k] ?? say(k.toUpperCase())).join(" or "), does: MESSAGE_WORDS[id] }))

    /**
     * Runs a registered action on a message through its own control: the toolbar's button, or the More
     * menu's item. A toolbar draws only the buttons the person may use, and the More trigger lists the
     * menu's (data-actions): a row left out is a key that does nothing.
     */
    function runAction(row: HTMLElement, id: MessageActionId) {
        when(
            () => toolbarOf(row),
            (bar) => {
                if (TOOLBAR.includes(id)) {
                    const el = bar.querySelector<HTMLElement>(`[data-action="${id}"]`)
                    // Save for later's bookmark is a menu's trigger, which a click never opens: Enter opens it, and a
                    // message not saved yet is saved at once by its first item (Save, no reminder), as Slack's A; a
                    // saved one's menu stays open for its choices (a reminder, done, remove).
                    const menu = el?.matches('[aria-haspopup="menu"]') ? el : el?.querySelector<HTMLElement>('[aria-haspopup="menu"]')
                    if (menu) openMenu(menu, menu.hasAttribute("data-saved") ? undefined : (m) => when(() => m.querySelector<HTMLElement>('[role="menuitem"]'), press))
                    else if (el) press(el)
                } else if (moreOf(row)?.dataset.actions?.split(" ").includes(id)) {
                    openMore(row, (menu) => when(() => menu.querySelector<HTMLElement>(`[data-action="${id}"]`), press))
                }
            },
        )
    }

    /** A key on the focused message `row`: Enter opens More, a letter above runs its action. True when the key was the message's. The key after G is the Go-to chord's. */
    function messageKeyDown(e: KeyboardEvent, row: HTMLElement): boolean {
        if (e.defaultPrevented || e.repeat || !fine() || goArmed()) return false
        if (e.key === "Enter" && bare(e)) {
            openMore(row)
        } else {
            const id = actionForKey(e)
            if (!id) return false
            runAction(row, id)
        }
        e.preventDefault()
        return true
    }

    // The Message group, a page's own while a conversation's list is up: one however many lists are up (split view).
    const KEYS = { title: "Message", rows: [...MESSAGE_FOCUS_ROWS, ...messageKeyRows()] }
    let listsUp = 0
    let hideKeys = () => {}
    function showMessageKeys() {
        if (listsUp++ === 0) hideKeys = showPageKeys(KEYS)
        return () => {
            if (--listsUp === 0) hideKeys()
        }
    }

    /** Binds the keys on a conversation's `list`; `first` is the latest event while they were on their way (a key is handled as if bound). Returns the unbind. */
    function bind(list: HTMLElement, first?: Event): () => void {
        // The one row that takes Tab; until there is one, the list takes it and hands it to the newest.
        let current: HTMLElement | null = null
        const rows = () => [...list.querySelectorAll<HTMLElement>(ROW)]
        // The list is ONE Tab stop (slack-11 gap 3). Its scroller is a stop of its own for Page Up and Down
        // until the keys bind; once bound it takes none (Page Up and Down still reach it from a message), or
        // Shift+Tab from the composer and Tab from the top, once a message was current, stopped on it, where
        // the arrows do nothing and no message woke. A scroller drawn again later is quieted the same way.
        const quieted = new Set<HTMLElement>()
        const quiet = () => {
            for (const v of list.querySelectorAll<HTMLElement>(VIEWPORT)) {
                if (v.tabIndex >= 0 && !quieted.has(v)) {
                    quieted.add(v)
                    v.tabIndex = -1
                }
            }
        }
        const stop = () => {
            list.tabIndex = current?.isConnected ? -1 : 0
            quiet()
        }
        const take = (row: HTMLElement) => {
            if (current && current !== row) current.removeAttribute("tabindex")
            current = row
            row.tabIndex = 0
            stop()
        }
        const go = (row?: HTMLElement) => {
            if (!row) return
            take(row)
            row.focus({ preventScroll: true })
            row.scrollIntoView?.({ block: "nearest" })
        }
        const toCurrent = () => {
            const all = rows()
            go(current?.isConnected ? current : all[all.length - 1])
        }
        // Focus on the list is handed to the current message (or the newest) only when a keyboard brought it: a
        // click on a message's words or between messages focuses the list too (its nearest focusable), and
        // handing that on moved focus and the scroll to another message, where the next letter acted. The
        // list's scroller is the list (a click lands there too). A keyboard that comes into the list from
        // elsewhere onto a control in a message (Shift+Tab from the composer reaches the newest message's last
        // button first) lands on the current message too: the list is one stop.
        const focusOn = (at: EventTarget | null) => {
            const el = at as HTMLElement
            if (at === list || el?.matches?.(VIEWPORT)) {
                if (el.matches(":focus-visible")) toCurrent()
                return
            }
            const row = el?.closest?.<HTMLElement>(ROW)
            if (!row) return
            if (at === row) take(row)
            else if (!el.matches(FIELD) && el.matches(":focus-visible")) toCurrent()
        }
        // Where focus was when a message's control opened something over the page (More, the reaction
        // picker, a dialog the menu opened), and that message (openerRow); null when focus left the list for
        // anywhere else. It goes once focus is back in the list (onFocusIn), or has gone from what was opened
        // to a place outside the list, or to the page (onLeaveOver).
        let opener: Element | null = null
        let openerRow: HTMLElement | null = null
        // Shift+Tab on a message leaves the list, so it is one stop either way.
        let leaving = false
        const onFocusIn = (e: FocusEvent) => {
            const at = e.target as HTMLElement
            const from = e.relatedTarget as Node | null
            const back = opener
            opener = null
            if (leaving) return
            if (from && list.contains(from)) {
                // Within the list: the list (or its scroller) and a row, as ever; a control in a message that a
                // Tab from the message reached keeps the focus.
                if (at === list || at.matches?.(VIEWPORT) || at.matches?.(ROW)) focusOn(at)
                return
            }
            // Back from over the page: Radix hands focus to the control that opened it (the More button, the
            // reaction button) as it closes, or onLeaveOver hands it to the opener when what it held was gone.
            // When focus was on the message, it goes back to the message, so
            // the arrows and letters go on from there (slack-11 gap 2): it landed on the More button, where
            // they stopped. One rule for every menu, picker and dialog a message opens; a field (Edit's box)
            // keeps the caret it was given.
            if (back) {
                const row = back.matches?.(ROW) ? (back as HTMLElement) : null
                if (row && row !== at && row.contains(at) && !at.matches(FIELD)) go(row)
                else if (at === list || at.matches?.(VIEWPORT) || at.matches?.(ROW)) focusOn(at)
                return
            }
            focusOn(at)
        }
        const onFocusOut = (e: FocusEvent) => {
            const to = e.relatedTarget as Element | null
            if (to && !list.contains(to) && to.closest?.(OVER)) {
                opener = e.target as Element
                openerRow = opener.closest<HTMLElement>(ROW)
            }
        }
        // A press, not a key, moved things last: focus is handed back only after a key, as every overlay's own
        // close focus is (components/ui/returnFocus), never to undo where a press put it.
        let pressed = false
        const onInput = (e: Event) => (pressed = e.type === "pointerdown")
        // What a message opened gave focus back to nothing as it closed: a dialog a More item opens remembers
        // what had focus as it opened, which can be the menu's row (when the dialog's field took focus before
        // the menu's close handed it back), gone by the time the dialog closes, so focus fell to the page and
        // the list never heard of it (Forward: F, then Esc; CODE-REVIEWER-837). Two frames on, past Radix's own
        // return (a task its overlay queues as it leaves), focus still on the page after a key goes back to the
        // opener: the control itself, or the message when it was the message or the control went with its
        // toolbar. Focus going from what was opened to a place outside the list lets the opener go.
        const onLeaveOver = (e: FocusEvent) => {
            const from = e.target as Element
            if (!opener || list.contains(from) || !from.closest?.(OVER)) return
            const to = e.relatedTarget as Element | null
            if (to) {
                if (!list.contains(to) && !to.closest?.(OVER)) opener = null
                return
            }
            requestAnimationFrame(() =>
                requestAnimationFrame(() => {
                    const back = opener
                    if (!back || document.activeElement !== document.body) return
                    // The focusin this hands over takes the opener (its back branch); a press, or nothing to hand to, lets it go.
                    if (!pressed && back.isConnected && !back.matches(ROW)) (back as HTMLElement).focus({ preventScroll: true })
                    else if (!pressed && openerRow?.isConnected) go(openerRow)
                    opener = null
                }),
            )
        }
        const onKeyDown = (e: KeyboardEvent) => {
            const row = e.target as HTMLElement
            if (!row.matches?.(ROW) || e.defaultPrevented || !fine()) return
            // Shift+Tab on a message: focus steps onto the list itself for the browser's own move, which then
            // goes to what comes before the list, never back through the older messages' buttons.
            if (e.key === "Tab" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                leaving = true
                list.focus({ preventScroll: true })
                setTimeout(() => (leaving = false))
                return
            }
            if (MOVES.includes(e.key) && bare(e)) {
                e.preventDefault()
                const all = rows()
                const i = all.indexOf(row)
                go(e.key === "ArrowUp" ? all[i - 1] : e.key === "ArrowDown" ? all[i + 1] : e.key === "Home" ? all[0] : all[all.length - 1])
                return
            }
            messageKeyDown(e, row)
        }
        // A row the list scrolled out of the page takes no Tab: the list takes it again.
        const onScroll = () => {
            if (current && !current.isConnected) {
                current = null
                stop()
            }
        }
        // Up in this conversation's empty composer edits your last message, through its own Edit.
        const scope = list.closest("[data-conversation]")
        const onComposerKey = (e: Event) => {
            const k = e as KeyboardEvent
            if (k.key !== "ArrowUp" || !bare(k) || k.defaultPrevented || !fine()) return
            const box = (k.target as Element).closest?.<HTMLElement>('[contenteditable="true"]')
            if (!box || list.contains(box) || box.textContent?.trim() || box.querySelector("img,[data-type]")) return
            const mine = list.querySelectorAll<HTMLElement>(`${ROW}[data-own]`)
            const last = mine[mine.length - 1]
            if (!last) return
            k.preventDefault()
            go(last)
            runAction(last, "edit")
        }
        stop()
        list.addEventListener("focusin", onFocusIn)
        list.addEventListener("focusout", onFocusOut)
        // What a message opens is drawn over the page, outside the list (Radix's portals): heard on the document.
        document.addEventListener("focusout", onLeaveOver)
        document.addEventListener("pointerdown", onInput, { capture: true, passive: true })
        document.addEventListener("keydown", onInput, { capture: true, passive: true })
        list.addEventListener("keydown", onKeyDown)
        list.addEventListener("scroll", onScroll, { capture: true, passive: true })
        scope?.addEventListener("keydown", onComposerKey)
        const hide = fine() ? showMessageKeys() : undefined
        // What came while the keys were on their way: focus in the list now is handled as if it came now, then the latest key.
        const at = document.activeElement
        if (at && list.contains(at)) focusOn(at)
        if (first?.type === "keydown" && list.isConnected) {
            onKeyDown(first as KeyboardEvent)
            onComposerKey(first)
        }
        return () => {
            list.removeEventListener("focusin", onFocusIn)
            list.removeEventListener("focusout", onFocusOut)
            document.removeEventListener("focusout", onLeaveOver)
            document.removeEventListener("pointerdown", onInput, { capture: true })
            document.removeEventListener("keydown", onInput, { capture: true })
            // A hand-back still waiting on its frames finds no opener.
            opener = null
            list.removeEventListener("keydown", onKeyDown)
            for (const v of quieted) v.tabIndex = 0
            list.removeEventListener("scroll", onScroll, { capture: true })
            scope?.removeEventListener("keydown", onComposerKey)
            list.removeAttribute("tabindex")
            hide?.()
        }
    }

    return { MESSAGE_FOCUS_ROWS, messageKeyRows, messageKeyDown, runAction, bind }
}
