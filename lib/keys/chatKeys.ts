/**
 * The app's keys (slack-11 H3), as Slack's: one table, taken by the shell's
 * one listener (hooks/useAppKeys hands it every key the G arm leaves) and
 * listed by the shortcuts dialog, both of which load it lazily. It imports
 * nothing but types: what it acts with (the router, the store, the chord
 * matcher) comes in as `app`, so its chunk never pulls the shell's code in.
 *
 * A row goes to a page (`to`), walks what the page shows (`walk`: the
 * sidebar's conversations, the page's parts), acts through the page's own
 * controls and store (ACTS, by id: Esc asks the conversation it names, which
 * takes it with hooks/useChatKey while open).
 * The shortcuts dialog's groups are built here too, from what it hands in.
 * `own` rows are listed here and bound where they live (the palette, the AI
 * panel, the dialog). `kept` rows are Slack's chords that a browser keeps for
 * itself (Ctrl/⌘+N, T, Shift+T: the press never reaches a page): listed, said
 * so, beside the row of the same words that does it here, and never bound.
 * Keys open only what the person can open: pages behind
 * the app's own guards, links the sidebar already shows them, the controls
 * and sheets of a conversation they already have open (its header's search
 * and huddle, its composer's attach: none drawn, the press goes on); New
 * message is the sidebar's and the palette's, open to everyone; Shift+Esc
 * reads only their own Inbox, or elsewhere only their own conversations (the
 * sidebar's, with their own counts), after a confirm; Preferences are their own.
 * A row's `note` says where a key isn't Slack's (Ctrl/⌘+J asks OneCamp AI), in
 * the list under it.
 */
import type { Store } from "@reduxjs/toolkit"
import type { ShortcutGroup, ShortcutRow } from "@/components/shortcuts/ShortcutsDialog"
import type { isTyping } from "@/lib/goKeys"
import type { chordMatches, isMacLike } from "@/lib/keys/chord"
import type { UnreadConversation } from "@/lib/conversation/readConversation"
import type { inAppDepth } from "@/lib/navigation/back"
import type { closeRightPanel, openRightPanel } from "@/store/slice/desktopRightPanelSlice"
import type { openUI } from "@/store/slice/uiSlice"
import type { RootState } from "@/store/store"

export type KeyGroup = "Everywhere" | "Go to" | "Conversation"

export interface ChatKey {
  id: string
  chord: string
  alt?: string[]
  label: string
  group: KeyGroup
  /** Bound by its own surface; listed here. */
  own?: true
  /** Slack's chord, which a browser keeps for itself: listed as that, beside the row of the same label; never bound. */
  kept?: true
  /** Heard from a field too (the composer, as Slack's): a chord no conversation's editor takes; one that did keeps it. */
  field?: true
  /** Only where OneCamp AI is on. */
  ai?: true
  /** Heard through the one Escape (lib/keys/escape), after all the page has open. */
  escape?: true
  to?: string
  walk?: "conv" | "unread" | "region"
  step?: 1 | -1
  /** Said under the row in the list, in small words: where the key isn't Slack's, or Slack's does something OneCamp has not, and why. */
  note?: string
}

export const CHAT_KEYS: ChatKey[] = [
  { id: "search", chord: "Mod-k", label: "Search or ask", group: "Everywhere", own: true },
  // Slack's desktop Ctrl/⌘+T (jump to a conversation); its web app has Ctrl/⌘+K, as here.
  { id: "search-kept", chord: "Mod-t", label: "Search or ask", group: "Everywhere", kept: true },
  // Ctrl/⌘+J stays Ask OneCamp AI: Slack's (the newest unread) is its desktop app's alone, and OneCamp's Ctrl/⌘+J
  // is the AI panel's on every page (the palette and the panel say so).
  { id: "ai", chord: "Mod-j", label: "Ask OneCamp AI", group: "Everywhere", own: true, ai: true, note: "OneCamp's own key: Slack's Ctrl/⌘ + J (the newest unread) is its desktop app's alone." },
  // Slack's two: Ctrl/⌘+Shift+K is its web app's, Ctrl/⌘+N the browser's. (The sidebar's New message tooltip
  // said "N", which nothing ever bound; it says no key now, as this list has them and its line has no byte to spare.)
  { id: "new-message", chord: "Mod-Shift-k", label: "New message", group: "Everywhere" },
  { id: "new-message-kept", chord: "Mod-n", label: "New message", group: "Everywhere", kept: true },
  { id: "help", chord: "?", alt: ["Mod-/", "F1"], label: "This list", group: "Everywhere", own: true },
  { id: "find", chord: "Mod-g", label: "Search", group: "Everywhere", to: "/app/search" },
  // Not from a field: a composer's editor has Ctrl/⌘+\ (Clear formatting), and the focused editor wins. Slack's
  // Ctrl/⌘+Shift+D too, on a computer: a phone draws no fold control, and the press goes on.
  { id: "sidebar", chord: "Mod-\\", alt: ["Mod-Shift-d"], label: "Toggle the sidebar", group: "Everywhere" },
  { id: "panel", chord: "Mod-.", label: "Close or open the right panel", group: "Everywhere" },
  { id: "status", chord: "Mod-Shift-y", label: "Set your status", group: "Everywhere" },
  // Slack's Ctrl/⌘+, (its desktop app's): the profile menu's Settings, your own. From a field too, as no editor takes
  // it; on Settings the page's own comes first (components/navigationBar/desktop/SettingsNav: it finds a setting).
  { id: "preferences", chord: "Mod-,", label: "Preferences", group: "Everywhere", to: "/app/settings/profile", field: true },
  { id: "region-next", chord: "F6", label: "Next part of the page", group: "Everywhere", walk: "region", step: 1 },
  { id: "region-prev", chord: "Shift-F6", label: "Previous part of the page", group: "Everywhere", walk: "region", step: -1 },
  // Slack's history keys. Never from a field, where [ and ] are typed.
  { id: "back", chord: "Mod-[", label: "Back in history", group: "Everywhere" },
  { id: "forward", chord: "Mod-]", label: "Forward in history", group: "Everywhere" },
  // Slack's Ctrl/⌘+Shift+1, 2: read by the key's place (onKey), as a shifted digit types a symbol.
  { id: "home", chord: "Mod-Shift-1", label: "Home", group: "Go to", to: "/app/home" },
  { id: "dms", chord: "Mod-Shift-2", label: "Direct messages", group: "Go to", to: "/app/chat" },
  // Slack's Ctrl/⌘+Shift+T (desktop only): here G then F (lib/goKeys), which joins this row in the list.
  { id: "threads-kept", chord: "Mod-Shift-t", label: "Threads", group: "Go to", kept: true },
  { id: "channels", chord: "Mod-Shift-l", label: "Channels", group: "Go to", to: "/app/channel" },
  { id: "inbox", chord: "Mod-Shift-m", label: "Inbox", group: "Go to", to: "/app/inbox" },
  { id: "unreads", chord: "Mod-Shift-a", label: "Unread only", group: "Go to", to: "/app/inbox?tab=all&unread=1" },
  { id: "people", chord: "Mod-Shift-e", label: "People and teams", group: "Go to", to: "/app/team" },
  // Slack's Ctrl/⌘+Shift+S, beside G then L. Not from a field: a message box's and a doc's Ctrl/⌘+Shift+S strikes
  // through. A table's page sorts on it, and a call on a Mac shares the screen: each answers first and keeps it.
  { id: "later", chord: "Mod-Shift-s", label: "Later", group: "Go to", to: "/app/later" },
  { id: "conv-prev", chord: "Alt-ArrowUp", label: "Previous conversation", group: "Conversation", walk: "conv", step: -1 },
  { id: "conv-next", chord: "Alt-ArrowDown", label: "Next conversation", group: "Conversation", walk: "conv", step: 1 },
  { id: "unread-prev", chord: "Alt-Shift-ArrowUp", label: "Previous unread conversation", group: "Conversation", walk: "unread", step: -1 },
  { id: "unread-next", chord: "Alt-Shift-ArrowDown", label: "Next unread conversation", group: "Conversation", walk: "unread", step: 1 },
  { id: "details", chord: "Mod-Shift-i", label: "Conversation details", group: "Conversation" },
  // Only in a conversation: elsewhere the press goes on to the browser's own find.
  { id: "find-here", chord: "Mod-f", label: "Search in this conversation", group: "Conversation", field: true },
  { id: "upload", chord: "Mod-o", label: "Upload a file", group: "Conversation", field: true },
  { id: "huddle", chord: "Mod-Shift-h", label: "Start or join a huddle", group: "Conversation", field: true },
  { id: "read-this", chord: "Escape", label: "Mark this conversation read", group: "Conversation", escape: true },
  { id: "read-all", chord: "Shift-Escape", label: "Mark all read", group: "Conversation", escape: true, note: "In the Inbox, all of it; elsewhere every channel and direct message, as in Slack." },
  { id: "react-last", chord: "Mod-Shift-|", label: "React to the last message", group: "Conversation" },
]

/** What the table acts with, handed in by the shell (the table may import none of it). */
export interface KeyApp {
  push: (to: string) => void
  store: Store
  chordMatches: typeof chordMatches
  isMacLike: typeof isMacLike
  isTyping: typeof isTyping
  openUI: typeof openUI
  closeRightPanel: typeof closeRightPanel
  openRightPanel: typeof openRightPanel
  inAppDepth: typeof inAppDepth
}

/** Asks the open view that owns `id`, from `at` (a conversation: the one it names) up; true when one took it. */
export const emitChatKey = (id: string, at: EventTarget = window) => !at.dispatchEvent(new CustomEvent("chatkey", { detail: id, cancelable: true, bubbles: true }))

/** A dialog, menu or popover is open: Esc is its. */
const layerOpen = () => !!document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper]')

const click = (el: HTMLElement | null | undefined) => {
  el?.click()
  return !!el
}

const paneOf = (n: Element | null | undefined) => n?.closest("[data-split-view]") ?? null

/**
 * The conversation the keys are for (its root carries data-conversation,
 * "<kind>:<id>"): the one in the view that holds focus (split view's panes),
 * or the page's own (-1) when focus is in none of them (the sidebar, the
 * right panel, the page itself).
 */
function conversation(): HTMLElement | undefined {
  const focused = paneOf(document.activeElement)
  return [...document.querySelectorAll<HTMLElement>("[data-conversation]")].find((el) => {
    const pane = paneOf(el)
    return focused ? pane === focused : (pane?.getAttribute("data-split-view") ?? "-1") === "-1"
  })
}

/**
 * The conversation's own control (`selector`); pressed from a field, only the
 * field's own conversation's (a thread's reply box in the right panel is not
 * its channel's): else none, and the press goes on.
 */
function control(app: KeyApp, selector: string): HTMLElement | undefined {
  const c = conversation()
  const at = document.activeElement
  if (!c || (app.isTyping(at) && !c.contains(at))) return undefined
  // The last: the composer sits below the list (a message's own edit box, above it, has no attach).
  return [...c.querySelectorAll<HTMLElement>(selector)].at(-1)
}

/** Opens the newest message's own Add reaction: a row shows its actions while focus is in it (components/message/baseMessageCard). */
function reactToLast(root: Element): boolean {
  const rows = root.querySelectorAll<HTMLElement>("[data-message-row]:not([data-failed])")
  const row = rows[rows.length - 1]
  const stop = row?.querySelector<HTMLElement>("[data-gutter],button,a[href]")
  if (!stop) return false
  stop.focus()
  let tries = 30
  const open = () => {
    const add = row.querySelector<HTMLElement>('[aria-label="Add a reaction"]')
    if (add && !add.closest("[hidden]")) add.click()
    else if (--tries) requestAnimationFrame(open)
  }
  open()
  return true
}

/** Rows that act through the page's own controls and store; false leaves the key alone. */
const ACTS: Record<string, (app: KeyApp) => boolean> = {
  // The sidebar's header or rail fold control (it keeps the cookie).
  sidebar: () => click(document.querySelector<HTMLElement>('[aria-label="Collapse sidebar"],[aria-label="Expand sidebar"]')),
  // Back while the app has a screen of its own behind this one (lib/navigation/back counts them), never out of it:
  // with none the press goes on. Forward as the browser's, which has nowhere to go when nothing is ahead.
  back: ({ inAppDepth }) => inAppDepth() > 0 && (window.history.back(), true),
  forward: () => (window.history.forward(), true),
  // Closes the right panel, and opens the last one again.
  panel: ({ store, closeRightPanel, openRightPanel }) => {
    const p = (store.getState() as RootState).rightPanel.rightPanelState
    if (p.isOpen) store.dispatch(closeRightPanel())
    else if (Object.values(p.data ?? {}).some(Boolean)) store.dispatch(openRightPanel(p.data))
    else return false
    return true
  },
  status: ({ store, openUI }) => {
    store.dispatch(openUI({ key: "userStatusUpdate" }))
    return true
  },
  // The channel's Details sheet, or a DM's or group's people.
  details: ({ store, openUI }) => {
    const [kind, id] = conversation()?.dataset.conversation?.split(":") ?? []
    if (!id) return false
    store.dispatch(kind === "channel" ? openUI({ key: "channelDetails", data: { channelUUID: id } }) : openUI({ key: "editDmMember", data: { grpId: id, kind } }))
    return true
  },
  // The conversation's own Mark as read (components/conversation/ConversationRows), asked from it; not held unread: the press goes on.
  "read-this": () => {
    const c = conversation()
    return !!c && emitChatKey("read-this", c)
  },
  // The Inbox's own Mark all read (components/activity/activityListTabs), after the app's confirm. Elsewhere Slack's
  // own Shift+Esc: every conversation of the person's that has something unread, each read as its own Mark as read
  // reads it. Nothing to read: the press goes on.
  "read-all": ({ store, openUI }) => {
    const all = document.querySelector<HTMLElement>("[data-mark-all]")
    if (all) {
      // The words follow what the control does: on Threads every thread you follow, on every other tab the whole Inbox (its seen write).
      const description = all.dataset.markAll === "threads" ? "Every thread you follow is marked read." : "Everything unread in your Inbox is marked read."
      store.dispatch(openUI({ key: "confirmAlert", data: { title: "Mark all read?", description, confirmText: "Mark all read", onConfirm: () => all.click() } }))
      return true
    }
    // In the Inbox, only the Inbox: its Mark all read shows only while a feed tab has something unread
    // (activityListTabs canMarkAll), and without it the press goes on, never to every channel and DM.
    if (window.location.pathname.startsWith("/app/inbox")) return false
    const unread = unreadConversations(store.getState() as RootState)
    if (!unread.length) return false
    const description = "Every channel and direct message with something unread is marked read."
    // Each read as its own Mark as read reads it (lib/conversation/readConversation), loaded on the confirm: in the
    // shell, the unread cache, holds and chat endpoints it takes were on every /app first screen (firstLoad, V-1571).
    const read = () => void import("@/lib/conversation/readConversation").then((m) => unread.forEach((c) => m.readConversation(c, store.dispatch)))
    store.dispatch(openUI({ key: "confirmAlert", data: { title: "Mark all read?", description, confirmText: "Mark all read", onConfirm: read } }))
    return true
  },
  "react-last": () => {
    const c = conversation()
    return !!c && reactToLast(c)
  },
  // The sidebar's and the palette's New message (createChatMessage): whom to write to is picked there.
  "new-message": ({ store, openUI }) => {
    store.dispatch(openUI({ key: "createChatMessage" }))
    return true
  },
  // The conversation header's own Search in (QA F-15): the search page, kept to this conversation.
  "find-here": (app) => click(control(app, 'a[aria-label^="Search in"]')),
  // The composer's own file picker (components/conversation/Composer: what its Add to the message > Upload a file
  // opens, a hidden input): drawn only with a composer, so none where the person can't post.
  upload: (app) => click(control(app, 'input[type="file"]')),
  // The header's own huddle (components/channel/conversationHeaderParts): drawn only where calls are on.
  huddle: (app) => click(control(app, '[aria-label="Start a huddle"],[aria-label="Join the huddle in progress"]')),
}

/**
 * The person's conversations with something unread, as the sidebar counts
 * them (their own: the sidebar lists only theirs): channels, the favourites'
 * among them once, then DMs and groups. A DM is read through its other person
 * (lib/chat/readReceipts receiptsKey), found when it is read
 * (lib/conversation/readConversation); a group's id is its own. Pure.
 */
export function unreadConversations(state: RootState): UnreadConversation[] {
  const side = state.users?.userSidebar
  const out: UnreadConversation[] = []
  const seen = new Set<string>()
  for (const ch of [...(side?.userChannels ?? []), ...(side?.userFavChannels ?? [])]) {
    if (!ch?.ch_uuid || !(ch.unread_post_count > 0) || seen.has(ch.ch_uuid)) continue
    seen.add(ch.ch_uuid)
    out.push({ kind: "channel", id: ch.ch_uuid })
  }
  for (const c of side?.userChats ?? []) {
    if (!c?.dm_grouping_id || !(c.dm_unread > 0)) continue
    out.push({ kind: c.dm_grouping_id.split(" ").filter(Boolean).length < 2 ? "group" : "dm", id: c.dm_grouping_id })
  }
  return out
}

/**
 * The next (step 1) or previous (-1) of `items` after the one at `here`
 * (-1: none), wrapping, among those `ok` takes. Pure.
 */
export function stepTo<T>(items: T[], here: number, step: 1 | -1, ok: (t: T) => boolean = () => true): T | undefined {
  const n = items.length
  const from = here < 0 ? (step > 0 ? -1 : n) : here
  for (let k = 1; k <= n; k++) {
    const i = (((from + k * step) % n) + n) % n
    if (i !== here && ok(items[i])) return items[i]
  }
}

/** Runs a row; true when it did something, so the key is spent. */
export function runKey(row: ChatKey, app: KeyApp): boolean {
  if (row.to) {
    app.push(row.to)
    return true
  }
  if (row.walk === "region") {
    // The sidebar, the view and the right panel, as the page shows them.
    const parts = [...document.querySelectorAll<HTMLElement>('aside[aria-label="Sidebar"],[data-split-view="-1"],[data-right-panel-sheet]')]
    const to = stepTo(parts, parts.findIndex((p) => p.contains(document.activeElement)), row.step!)
    if (to && !to.hasAttribute("tabindex")) to.tabIndex = -1
    to?.focus()
    return !!to
  }
  if (row.walk) {
    const links = [...document.querySelectorAll<HTMLAnchorElement>('aside[aria-label="Sidebar"] a.shell-row[href^="/app/channel/"],aside[aria-label="Sidebar"] a.shell-row[href^="/app/chat/"]')]
    const here = links.findIndex((a) => a.getAttribute("href") === window.location.pathname)
    const to = stepTo(links, here, row.step!, (a) => row.walk === "conv" || a.dataset.unread !== undefined)?.getAttribute("href")
    if (to) app.push(to)
    return !!to
  }
  if (row.escape && layerOpen()) return false
  const act = ACTS[row.id]
  return !!act && act(app)
}

let last: ((ev: Event) => void) | undefined
/**
 * The shell's press (hooks/useAppKeys), answered last: from a window listener
 * added during the press, after every page's own handler on the document and
 * the window, so a chord a page or an editor took (defaultPrevented) is never
 * also the shell's. Here, in the lazy table, so no first screen carries it. A
 * press stopped on its way never reaches the window: the next press drops it.
 */
export function onKeyLast(e: KeyboardEvent, app: KeyApp) {
  if (last) window.removeEventListener("keydown", last)
  last = (ev) => {
    if (last) window.removeEventListener("keydown", last)
    last = undefined
    if (ev === e && onKey(e, app)) e.preventDefault()
  }
  window.addEventListener("keydown", last)
}

/**
 * A key the shell's G arm left (`escape`: heard through the one Escape, after
 * all the page has open): runs the row its chord names, never while typing
 * but for `field` rows; true when one took it.
 */
export function onKey(e: KeyboardEvent, app: KeyApp, escape = false): boolean {
  if (!escape && (e.repeat || e.defaultPrevented)) return false
  const typing = app.isTyping(e.target as Element | null)
  const mac = app.isMacLike()
  // A digit with Shift types a symbol, which varies by layout ("!" on a US keyboard): Slack's Ctrl/⌘+Shift+1
  // is read by the key's place, and a digit row only with Shift (lib/keys/chord leaves Shift to a symbol).
  const digit = e.shiftKey && /^Digit\d$/.test(e.code ?? "") ? e.code.slice(5) : undefined
  const ev = digit ? { key: digit, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: true } : e
  const hit = (c: string) => app.chordMatches(ev, c, mac) && (!/-\d$/.test(c) || !!digit === c.includes("Shift-"))
  const row = CHAT_KEYS.find((r) => !r.own && !r.kept && (!typing || r.field) && !r.escape === !escape && [r.chord, ...(r.alt ?? [])].some(hit))
  return !!row && runKey(row, app)
}

/** What the shortcuts dialog lists beside the table, handed in by it: G then a letter (lib/goKeys), lists, split view, the calendar, and chords in words (lib/keys/chord). */
export interface Lists {
  go: { key: string; label: string }[]
  list: ShortcutRow[]
  split: ShortcutRow[]
  calendar: () => ShortcutRow[]
  words: (chord: string) => string
}

/**
 * The shortcuts dialog's groups in its order (shell §K); Calendar comes first
 * on the calendar (a page's own come before all, in the dialog). "Ctrl/⌘"
 * reads ⌘ on a Mac. Go to is the table's and lib/goKeys', one row per place.
 */
export function shortcutGroups({ ai, calendar = false, lists }: { ai: boolean; calendar?: boolean; lists: Lists }): ShortcutGroup[] {
  // One row per label: the keys that do it here, then Slack's that a browser keeps, each "kept by the browser"
  // (plain words: the dialog draws a lower-case word between keys as a word, and lights no press for them).
  type Draft = { does: string; keys: string[]; kept: string[]; note?: string }
  const draftsOf = (group: KeyGroup): Draft[] => {
    const drafts: Draft[] = []
    for (const k of CHAT_KEYS) {
      if (k.group !== group || (k.ai && !ai)) continue
      let d = drafts.find((x) => x.does === k.label)
      if (!d) drafts.push((d = { does: k.label, keys: [], kept: [] }))
      d[k.kept ? "kept" : "keys"].push(...[k.chord, ...(k.alt ?? [])].map(lists.words))
      if (k.note) d.note = k.note
    }
    return drafts
  }
  const rowsOf = (drafts: Draft[]): ShortcutRow[] =>
    drafts.map((d) => ({ keys: [...d.keys, ...d.kept.map((w) => `${w} kept by the browser`)].join(" or "), does: d.does, ...(d.note ? { note: d.note } : {}) }))
  const goDrafts = draftsOf("Go to")
  for (const g of lists.go) {
    const keys = `G then ${g.key.toUpperCase()}`
    const same = goDrafts.find((r) => r.does === g.label)
    if (same) same.keys.push(keys)
    else goDrafts.push({ does: g.label, keys: [keys], kept: [] })
  }
  const groups: ShortcutGroup[] = [
    { title: "Everywhere", rows: rowsOf(draftsOf("Everywhere")) },
    { title: "Go to", rows: rowsOf(goDrafts) },
    { title: "Conversation", rows: rowsOf(draftsOf("Conversation")) },
    { title: "Lists and boards", rows: lists.list },
    { title: "Split view", rows: lists.split },
    {
      title: "Composer",
      rows: [
        { keys: "Enter", does: "Send" },
        { keys: "Shift + Enter", does: "A new line" },
        { keys: "Ctrl/⌘ + B", does: "Bold" },
        { keys: "Ctrl/⌘ + I", does: "Italic" },
        // Slack's composer keys that OneCamp's message box binds (components/minimal-tiptap/blocks/text.ts slackKeys).
        { keys: "Ctrl/⌘ + Shift + U", does: "Link the selected text", note: "As in Slack. Ctrl/⌘ + U underlines." },
        { keys: "Ctrl/⌘ + Shift + F", does: "Apply Markdown formatting", note: "Formats the Markdown in the box, or in the text chosen." },
        { keys: "Ctrl/⌘ + Shift + Enter", does: "Code block", note: "Slack's snippet key: OneCamp has no snippets, and a code block is the nearest." },
        { keys: "@", does: "Mention someone" },
      ],
    },
  ]
  const calendarGroup = { title: "Calendar", rows: lists.calendar() }
  return calendar ? [calendarGroup, ...groups] : [...groups, calendarGroup]
}
