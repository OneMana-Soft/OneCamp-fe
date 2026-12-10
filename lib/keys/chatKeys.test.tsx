import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render } from "@testing-library/react"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { GO_KEYS, isTyping } from "@/lib/goKeys"
import { chordMatches, chordWords, isMacLike } from "@/lib/keys/chord"
import { listenForEscape } from "@/lib/keys/escape"
import { onEscape } from "@/lib/keys/onEscape"
import { CHAT_KEYS, onKey, shortcutGroups, unreadConversations, type KeyApp } from "@/lib/keys/chatKeys"
import { listShortcuts } from "@/lib/listKeys"
import { commandShortcutRows } from "@/lib/work/workWords"
import { SPLIT_SHORTCUTS } from "@/lib/split"
import { calendarShortcutRows } from "@/lib/calendar/keys"

/**
 * The app's keys are one table (lib/keys/chatKeys), loaded lazily by the
 * shell's one listener (hooks/useAppKeys), which hands every key the G arm
 * leaves to its onKey with what the table may not import (`app`). The
 * shortcuts dialog reads the same table: every row it lists must reach its
 * target, so the dialog can't list a dead key. Rows act through the page's
 * own controls and store, here a fake app over a page fixture.
 */

const push = vi.fn()
const dispatch = vi.fn()
// Shift+Esc's read, outside the Inbox, which the key table loads on the confirm.
const { read } = vi.hoisted(() => ({ read: vi.fn() }))
vi.mock("@/lib/conversation/readConversation", () => ({ readConversation: read }))
let panel: { isOpen: boolean; data: Record<string, unknown> } = { isOpen: false, data: {} }
// How many screens of the app's own are behind this one (lib/navigation/back, the layout's count).
let depth = 1
const app = {
  push,
  store: { getState: () => ({ rightPanel: { rightPanelState: panel } }), dispatch },
  chordMatches,
  isMacLike,
  isTyping,
  openUI: (payload: unknown) => ({ type: "openUI", payload }),
  closeRightPanel: () => ({ type: "closeRightPanel" }),
  openRightPanel: (payload: unknown) => ({ type: "openRightPanel", payload }),
  inAppDepth: () => depth,
} as unknown as KeyApp

/** A chord as a key event: "Mod-Shift-k" is Ctrl+Shift+K off a Mac (jsdom is not a Mac). */
function chordEvent(chord: string) {
  const parts = chord.split(/-(?!$)/)
  const key = parts.pop()!
  const shift = parts.includes("Shift")
  const digit = /^\d$/.test(key)
  return {
    // A shifted digit types its symbol (a US keyboard's), and keeps its place.
    key: shift && /^[a-z]$/.test(key) ? key.toUpperCase() : shift && digit ? ")!@#$%^&*("[Number(key)] : key,
    code: digit ? `Digit${key}` : undefined,
    ctrlKey: parts.includes("Mod") || parts.includes("Ctrl"),
    metaKey: parts.includes("Meta"),
    altKey: parts.includes("Alt"),
    shiftKey: shift,
  }
}

const at = (path: string) => window.history.replaceState({}, "", path)

/** Presses a chord where the focus is (or on `on`), as the shell hands it on; true when a row took it. */
function press(chord: string, escape = false, on: Element = document.activeElement ?? document.body) {
  let took = false
  const take = (e: KeyboardEvent) => void (took = onKey(e, app, escape))
  document.addEventListener("keydown", take)
  fireEvent.keyDown(on, chordEvent(chord))
  document.removeEventListener("keydown", take)
  return took
}

/** What a press clicked, by the target's data-t. */
let clicked: string[] = []
const onClick = (e: MouseEvent) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t
  if (t) clicked.push(t)
}

/**
 * The page as the shell draws it: the sidebar's conversations in order (u =
 * unread; New is not a conversation's row) with its own fold button, the
 * view (split view's page pane, -1) with the conversation c2 in it and its
 * two messages, and the right panel's sheet. Focus in the
 * sidebar, the person in c2.
 */
function fixture() {
  document.body.innerHTML = `
    <aside aria-label="Sidebar">
      <button aria-label="Collapse sidebar" data-t="fold"></button>
      <a class="shell-row" href="/app/channel/u0" data-unread="true"></a>
      <a class="shell-row" href="/app/channel/c1"></a>
      <a class="shell-row" href="/app/chat/c2" aria-current="page"></a>
      <a href="/app/channel/new"></a>
      <a class="shell-row" href="/app/channel/c3"></a>
      <a class="shell-row" href="/app/channel/u4" data-unread="true"></a>
    </aside>
    <div data-split-view="-1" tabindex="-1">
      <div data-conversation="channel:c2">
        <div data-message-row=""><button>first</button></div>
        <div data-message-row=""><button>last</button><button aria-label="Add a reaction" data-t="react"></button></div>
        <a aria-label="Search in #c2" href="#find" data-t="find"></a>
        <a aria-label="Start a huddle" href="#huddle" data-t="huddle"></a>
        <input type="file" data-t="attach" />
      </div>
    </div>
    <div data-right-panel-sheet=""></div>
    <button data-mark-all="inbox" data-t="all" hidden>Mark all read</button>`
  document.querySelector<HTMLElement>("aside a")!.focus()
  at("/app/chat/c2")
  const q = (s: string) => document.querySelector<HTMLElement>(s)!
  return { main: q('[data-split-view="-1"]'), sheet: q("[data-right-panel-sheet]") }
}

// The one Escape, as the root providers start it for every page: the table's Escape rows answer through it.
let stopEscape = () => {}
beforeAll(() => void (stopEscape = listenForEscape()))
afterAll(() => stopEscape())

let heard: string[] = []
const owner = (e: Event) => {
  const from = (e.target as HTMLElement).dataset?.conversation
  heard.push((e as CustomEvent<string>).detail + (from ? ` from ${from}` : ""))
  e.preventDefault()
}

// The browser's history, as Back and Forward in history ask it (jsdom's would move this test page).
let historyBack = vi.fn()
let historyForward = vi.fn()

beforeEach(() => {
  document.addEventListener("click", onClick, true)
  window.addEventListener("chatkey", owner)
  historyBack = vi.spyOn(window.history, "back").mockImplementation(() => {}) as unknown as typeof historyBack
  historyForward = vi.spyOn(window.history, "forward").mockImplementation(() => {}) as unknown as typeof historyForward
})

afterEach(() => {
  document.body.innerHTML = ""
  push.mockReset()
  dispatch.mockReset()
  panel = { isOpen: false, data: {} }
  heard = []
  clicked = []
  document.removeEventListener("click", onClick, true)
  window.removeEventListener("chatkey", owner)
  historyBack.mockRestore()
  historyForward.mockRestore()
  depth = 1
  at("/")
})

/** What each row reaches in the fixture, with the right panel open. */
const REACH: Record<string, (f: ReturnType<typeof fixture>) => void> = {
  sidebar: () => expect(clicked).toEqual(["fold"]),
  back: () => expect([historyBack.mock.calls.length, historyForward.mock.calls.length]).toEqual([1, 0]),
  forward: () => expect([historyBack.mock.calls.length, historyForward.mock.calls.length]).toEqual([0, 1]),
  panel: () => expect(dispatch).toHaveBeenCalledWith({ type: "closeRightPanel" }),
  status: () => expect(dispatch).toHaveBeenCalledWith({ type: "openUI", payload: { key: "userStatusUpdate" } }),
  "region-next": (f) => expect(document.activeElement).toBe(f.main),
  "region-prev": (f) => expect(document.activeElement).toBe(f.sheet),
  "conv-prev": () => expect(push).toHaveBeenCalledWith("/app/channel/c1"),
  "conv-next": () => expect(push).toHaveBeenCalledWith("/app/channel/c3"),
  "unread-prev": () => expect(push).toHaveBeenCalledWith("/app/channel/u0"),
  "unread-next": () => expect(push).toHaveBeenCalledWith("/app/channel/u4"),
  details: () => expect(dispatch).toHaveBeenCalledWith({ type: "openUI", payload: { key: "channelDetails", data: { channelUUID: "c2" } } }),
  "read-this": () => expect(heard).toEqual(["read-this from channel:c2"]),
  "read-all": () => {
    const said = () => (dispatch.mock.calls.at(-1)![0] as { payload: { key: string; data: { title: string; description: string; onConfirm: () => void } } }).payload
    const { key, data } = said()
    expect([key, data.title, data.description, clicked]).toEqual(["confirmAlert", "Mark all read?", "Everything unread in your Inbox is marked read.", []])
    data.onConfirm()
    expect(clicked).toEqual(["all"])
    // On Threads the same control reads every thread you follow, and the words say so.
    document.querySelector<HTMLElement>("[data-mark-all]")!.dataset.markAll = "threads"
    expect(press("Shift-Escape", true)).toBe(true)
    expect(said().data.description).toBe("Every thread you follow is marked read.")
  },
  "react-last": () => expect(clicked).toEqual(["react"]),
  "new-message": () => expect(dispatch).toHaveBeenCalledWith({ type: "openUI", payload: { key: "createChatMessage" } }),
  "find-here": () => expect(clicked).toEqual(["find"]),
  upload: () => expect(clicked).toEqual(["attach"]),
  huddle: () => expect(clicked).toEqual(["huddle"]),
}

describe("the app's key table", () => {
  it("fires every row the dialog lists, and each reaches its target", () => {
    for (const row of CHAT_KEYS.filter((r) => !r.own && !r.kept)) {
      for (const chord of [row.chord, ...(row.alt ?? [])]) {
        const f = fixture()
        panel = { isOpen: true, data: { postUUID: "p1" } }
        expect(press(chord, !!row.escape), `${row.id} ${chord} is taken`).toBe(true)
        if (row.to) expect(push, `${row.id} ${chord}`).toHaveBeenCalledWith(row.to)
        else {
          expect(REACH[row.id], `${row.id} reaches somewhere known`).toBeTypeOf("function")
          REACH[row.id](f)
        }
        push.mockReset()
        dispatch.mockReset()
        historyBack.mockClear()
        historyForward.mockClear()
        heard = []
        clicked = []
      }
    }
  })

  it("binds no chord a browser keeps for itself (it would never reach the page): Slack's are listed as kept, and say so", () => {
    const kept = ["Mod-t", "Mod-Shift-t", "Mod-n", "Mod-Shift-n", "Mod-w", "Mod-Shift-w", "Mod-l", "Mod-r", "Mod-Shift-r", "Mod-Tab", "Mod-Shift-Tab"]
    const chordsOf = (rows: typeof CHAT_KEYS) => rows.flatMap((r) => [r.chord, ...(r.alt ?? [])].map((c) => c.toLowerCase()))
    expect(chordsOf(CHAT_KEYS.filter((r) => !r.kept)).filter((c) => kept.some((k) => k.toLowerCase() === c))).toEqual([])
    // A kept row is one of those, never fires, and sits beside a row of its words that does it here (or Go to's G key).
    for (const row of CHAT_KEYS.filter((r) => r.kept)) {
      expect(kept.map((k) => k.toLowerCase()), row.id).toContain(row.chord.toLowerCase())
      fixture()
      expect(press(row.chord), `${row.id} fired`).toBe(false)
      expect(push).not.toHaveBeenCalled()
      expect(CHAT_KEYS.some((r) => !r.kept && r.label === row.label) || GO_KEYS.some((g) => g.label === row.label), `${row.id} has a key that works`).toBe(true)
    }
    const groups = shortcutGroups({ ai: true, lists: { go: GO_KEYS, list: listShortcuts(commandShortcutRows("list", "toolbar")), split: SPLIT_SHORTCUTS, calendar: calendarShortcutRows, words: chordWords } })
    const keysFor = (does: string) => groups.flatMap((g) => g.rows).filter((r) => r.does === does).map((r) => r.keys)
    expect(keysFor("New message")).toEqual(["Ctrl/⌘ + Shift + K or Ctrl/⌘ + N kept by the browser"])
    expect(keysFor("Search or ask")).toEqual(["Ctrl/⌘ + K or Ctrl/⌘ + T kept by the browser"])
    expect(keysFor("Threads")).toEqual(["G then F or Ctrl/⌘ + Shift + T kept by the browser"])
    expect(keysFor("Home")).toEqual(["Ctrl/⌘ + Shift + 1 or G then H"])
    expect(keysFor("Direct messages")).toEqual(["Ctrl/⌘ + Shift + 2 or G then M"])
  })

  it("takes Ctrl/⌘+Shift+L to Channels while the theme provider is mounted", async () => {
    const was = window.matchMedia
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    }))
    const { ThemeProvider } = await import("@/components/themeProvider/theme-provider")
    const view = render(<ThemeProvider><span /></ThemeProvider>)
    try {
      expect(press("Mod-Shift-l"), "the theme key took Ctrl+Shift+L").toBe(true)
      expect(push).toHaveBeenCalledWith("/app/channel")
    } finally {
      view.unmount()
      window.matchMedia = was
    }
  })

  it("holds Slack's keys, each once", () => {
    const chords = CHAT_KEYS.flatMap((r) => [r.chord, ...(r.alt ?? [])])
    expect(new Set(chords).size, "no chord twice").toBe(chords.length)
    expect(new Set(CHAT_KEYS.map((r) => r.id)).size, "no id twice").toBe(CHAT_KEYS.length)
    for (const c of ["Mod-Shift-k", "Mod-Shift-1", "Mod-Shift-2", "Mod-f", "Mod-o", "Mod-Shift-h", "Mod-Shift-a", "Mod-Shift-l", "Mod-Shift-i", "Mod-Shift-y", "Mod-Shift-m", "Mod-Shift-e", "Alt-ArrowUp", "Alt-ArrowDown", "Alt-Shift-ArrowUp", "Alt-Shift-ArrowDown", "Escape", "Shift-Escape", "F6", "Shift-F6", "Mod-g", "Mod-.", "Mod-Shift-|", "Mod-\\", "Mod-,"])
      expect(chords, c).toContain(c)
    // Slack's Ctrl/⌘+Shift+1 and 2 by the key's place, whatever the shifted digit types; without Shift, no row.
    fixture()
    expect(press("Mod-Shift-1")).toBe(true)
    expect(push).toHaveBeenLastCalledWith("/app/home")
    let took = false
    const take = (e: KeyboardEvent) => void (took = onKey(e, app))
    document.addEventListener("keydown", take)
    fireEvent.keyDown(document.body, { key: "é", code: "Digit2", ctrlKey: true, shiftKey: true })
    document.removeEventListener("keydown", take)
    expect(took, "another layout's Ctrl+Shift+2").toBe(true)
    expect(push).toHaveBeenLastCalledWith("/app/chat")
    for (const c of ["Mod-1", "Mod-2"]) expect(press(c), c).toBe(false)
    // Slack's Threads key (Ctrl/⌘+Shift+T) is the browser's: Threads is G then F.
    expect(GO_KEYS.find((g) => g.label === "Threads")).toEqual({ key: "f", to: "/app/inbox?tab=threads", label: "Threads" })
  })

  it("gives each key it asks of a conversation exactly one owner in the app", () => {
    const files: string[] = []
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files.push(p)
      }
    }
    for (const d of ["app", "components", "hooks"]) walk(join(process.cwd(), d))
    const text = files.map((f) => [f, readFileSync(f, "utf8")] as const)
    const asked = [...readFileSync(join(process.cwd(), "lib/keys/chatKeys.ts"), "utf8").matchAll(/emitChatKey\("([^"]+)"/g)].map((m) => m[1])
    expect(asked).toEqual(["read-this"])
    for (const id of asked) {
      const owners = text.filter(([, t]) => t.includes(`useChatKey("${id}"`)).map(([f]) => f)
      expect(owners, `one owner takes "${id}"`).toHaveLength(1)
    }
  })

  it("is what the shortcuts dialog lists", () => {
    for (const ai of [true, false]) {
      const groups = shortcutGroups({ ai, lists: { go: GO_KEYS, list: listShortcuts(commandShortcutRows("list", "toolbar")), split: SPLIT_SHORTCUTS, calendar: calendarShortcutRows, words: chordWords } })
      for (const row of CHAT_KEYS) {
        const listed = groups.find((g) => g.title === row.group)?.rows.some((r) => r.does === row.label)
        expect(listed, `${row.id} in ${row.group} (ai ${ai})`).toBe(!row.ai || ai)
      }
      for (const title of ["Everywhere", "Conversation"]) {
        for (const r of groups.find((g) => g.title === title)?.rows ?? [])
          expect(CHAT_KEYS.some((row) => row.label === r.does), `${title}: "${r.does}" is a table row`).toBe(true)
      }
    }
  })
})

describe("keys that stand aside", () => {
  const box = (tag: "textarea" | "div") => {
    const el = document.createElement(tag)
    if (tag === "div") el.setAttribute("contenteditable", "true")
    document.body.append(el)
    el.focus()
    return el
  }

  it("never fire while typing, the sidebar's key included: the field's editor has Ctrl/⌘+\\ (Clear formatting)", () => {
    fixture()
    const ta = box("textarea")
    for (const c of ["Mod-Shift-k", "Alt-ArrowDown", "F6", "Mod-g", "Mod-.", "Mod-Shift-i", "Mod-Shift-|", "Mod-\\"]) expect(press(c, false, ta), c).toBe(false)
    for (const c of ["Escape", "Shift-Escape"]) expect(press(c, true, ta), c).toBe(false)
    expect(push).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
    expect(heard).toEqual([])
    expect(clicked).toEqual([])
  })

  it("Esc marks read only when no dialog, menu or popover is open, through the one Escape", () => {
    fixture()
    const off = onEscape("toast", (e) => onKey(e, app, true))
    try {
      for (const role of ["dialog", "menu", "listbox"]) {
        const layer = document.createElement("div")
        layer.setAttribute("role", role)
        document.body.append(layer)
        fireEvent.keyDown(document.body, { key: "Escape" })
        layer.remove()
      }
      expect(heard).toEqual([])
      fireEvent.keyDown(document.body, { key: "Escape" })
      expect(heard).toEqual(["read-this from channel:c2"])
    } finally {
      off()
    }
  })

  it("leave a doc's Mod+Shift+\\ and the split's Ctrl+Alt+\\ alone, and a held key", () => {
    fixture()
    expect(press("Mod-Shift-|", false, box("div"))).toBe(false)
    expect(press("Ctrl-Alt-\\", false, document.body)).toBe(false)
    const held = (e: KeyboardEvent) => void heard.push(String(onKey(e, app, false)))
    document.addEventListener("keydown", held)
    fireEvent.keyDown(document.body, { ...chordEvent("Mod-Shift-k"), repeat: true })
    document.removeEventListener("keydown", held)
    expect(heard).toEqual(["false"])
    expect(push).not.toHaveBeenCalled()
    expect(clicked).toEqual([])
  })

  it("open the panel again on what it showed, and leave a key nothing on the page takes", () => {
    fixture()
    panel = { isOpen: false, data: { postUUID: "p1" } }
    expect(press("Mod-.")).toBe(true)
    expect(dispatch).toHaveBeenCalledWith({ type: "openRightPanel", payload: { postUUID: "p1" } })
    dispatch.mockReset()
    panel = { isOpen: false, data: {} }
    expect(press("Mod-.")).toBe(false)
    document.querySelector("[aria-label='Collapse sidebar']")!.remove()
    expect(press("Mod-\\")).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })
})

describe("a conversation's keys", () => {
  /** The page's own view (-1) holds channel a; split view's pane 1 holds group b; the sidebar holds a link. */
  function split() {
    document.body.innerHTML = `
      <aside aria-label="Sidebar"><a class="shell-row" href="/app/channel/a">a</a></aside>
      <div data-split-view="-1" tabindex="-1">
        <div data-conversation="channel:a"><button data-t="a">a</button></div>
        <div data-split-view="1"><div data-conversation="group:b"><button data-t="b">b</button></div></div>
      </div>`
  }
  const details = (which: "a" | "b") =>
    which === "a"
      ? { type: "openUI", payload: { key: "channelDetails", data: { channelUUID: "a" } } }
      : { type: "openUI", payload: { key: "editDmMember", data: { grpId: "b", kind: "group" } } }

  it("act on the view that holds focus, and only on it", () => {
    split()
    document.querySelector<HTMLElement>('[data-t="b"]')!.focus()
    expect(press("Mod-Shift-i")).toBe(true)
    expect(dispatch.mock.calls).toEqual([[details("b")]])
    dispatch.mockReset()
    document.querySelector<HTMLElement>('[data-t="a"]')!.focus()
    expect(press("Mod-Shift-i")).toBe(true)
    expect(dispatch.mock.calls).toEqual([[details("a")]])
  })

  it("act on the page's own view when focus is in neither", () => {
    split()
    document.querySelector<HTMLElement>("aside a")!.focus()
    expect(press("Mod-Shift-i")).toBe(true)
    expect(dispatch.mock.calls).toEqual([[details("a")]])
  })

  it("leave Esc alone where the conversation doesn't take it (nothing held unread), and react only where there is a message", () => {
    split()
    window.removeEventListener("chatkey", owner)
    expect(press("Escape", true)).toBe(false)
    expect(press("Mod-Shift-|")).toBe(false)
    expect(clicked).toEqual([])
  })

  it("hear search, upload and huddle from the composer, for its own conversation only, and nothing else from a field", () => {
    fixture()
    document.querySelector("[data-conversation]")!.insertAdjacentHTML("beforeend", '<div contenteditable="true" data-t="composer"></div>')
    document.querySelector("[data-right-panel-sheet]")!.insertAdjacentHTML("beforeend", '<div contenteditable="true" data-t="reply"></div>')
    document.querySelector<HTMLElement>('[data-t="composer"]')!.focus()
    for (const c of ["Mod-Shift-i", "Mod-Shift-k", "Mod-Shift-|", "Mod-g"]) expect(press(c), c).toBe(false)
    for (const c of ["Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(true)
    expect(clicked).toEqual(["find", "attach", "huddle"])
    clicked = []
    // A thread's reply box in the right panel is not the channel's: its press goes on (the browser's find).
    document.querySelector<HTMLElement>('[data-t="reply"]')!.focus()
    for (const c of ["Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(false)
    expect(clicked).toEqual([])
  })

  it("search, upload and huddle only through the conversation's own controls: none drawn (no search link, no composer to post in, calls off), the press goes on", () => {
    split()
    for (const c of ["Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(false)
    // The pane's own, not the page's: pane 1 holds focus, and only its group draws them.
    document.querySelector('[data-conversation="group:b"]')!.insertAdjacentHTML("beforeend", '<a aria-label="Search in this group" href="#b" data-t="find-b"></a><input type="file" data-t="attach-b" /><a aria-label="Join the huddle in progress" href="#h" data-t="huddle-b"></a>')
    document.querySelector<HTMLElement>('[data-t="a"]')!.focus()
    for (const c of ["Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(false)
    document.querySelector<HTMLElement>('[data-t="b"]')!.focus()
    for (const c of ["Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(true)
    expect(clicked).toEqual(["find-b", "attach-b", "huddle-b"])
  })

  it("take nothing once the conversation is gone", () => {
    split()
    document.querySelectorAll("[data-conversation]").forEach((el) => el.removeAttribute("data-conversation"))
    for (const c of ["Mod-Shift-i", "Mod-Shift-|", "Mod-f", "Mod-o", "Mod-Shift-h"]) expect(press(c), c).toBe(false)
    expect(press("Escape", true)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
  })
})

// slack-11 (ROWMEASURE-WZ40P's walk, 7 Dec): the rest of Slack's published keys. Ctrl/⌘+, opens your own
// preferences; Shift+Esc outside the Inbox reads every conversation of yours with something unread, after the
// confirm; Ctrl/⌘+J stays OneCamp's, and the list says why. The composer's three are the editor table's.
describe("Slack's keys, the rest of its list", () => {
  const state = {
    rightPanel: { rightPanelState: { isOpen: false, data: {} } },
    users: {
      userSidebar: {
        userChannels: [{ ch_uuid: "ch-read", unread_post_count: 0 }, { ch_uuid: "ch-1", unread_post_count: 3 }, { ch_uuid: "ch-fav", unread_post_count: 1 }],
        userFavChannels: [{ ch_uuid: "ch-fav", unread_post_count: 1 }],
        userChats: [{ dm_grouping_id: "me-1 other-1", dm_unread: 2 }, { dm_grouping_id: "grp-1", dm_unread: 1 }, { dm_grouping_id: "me-1 other-2", dm_unread: 0 }],
      },
    },
  }
  const mine = (over: Partial<KeyApp> = {}) => ({ ...app, store: { getState: () => state, dispatch }, ...over }) as unknown as KeyApp
  const pressWith = (a: KeyApp, chord: string, escape = false, on: Element = document.body) => {
    let took = false
    const take = (e: KeyboardEvent) => void (took = onKey(e, a, escape))
    document.addEventListener("keydown", take)
    fireEvent.keyDown(on, chordEvent(chord))
    document.removeEventListener("keydown", take)
    return took
  }
  afterEach(() => read.mockReset())

  it("reads the person's own unread conversations: channels once (a favourite too), DMs, groups", () => {
    expect(unreadConversations(state as never)).toEqual([
      { kind: "channel", id: "ch-1" },
      { kind: "channel", id: "ch-fav" },
      { kind: "dm", id: "me-1 other-1" },
      { kind: "group", id: "grp-1" },
    ])
    expect(unreadConversations({} as never)).toEqual([])
  })

  it("Shift+Esc outside the Inbox asks first, then reads every one of them; with nothing unread the press goes on", async () => {
    const a = mine()
    expect(pressWith(a, "Shift-Escape", true)).toBe(true)
    const { key, data } = (dispatch.mock.calls.at(-1)![0] as { payload: { key: string; data: { title: string; description: string; onConfirm: () => void } } }).payload
    expect([key, data.title, data.description]).toEqual(["confirmAlert", "Mark all read?", "Every channel and direct message with something unread is marked read."])
    expect(read).not.toHaveBeenCalled()
    data.onConfirm()
    await vi.waitFor(() => expect(read.mock.calls.map((c) => c[0])).toEqual(unreadConversations(state as never)))
    expect(read.mock.calls.every((c) => c[1] === dispatch)).toBe(true)
    // Nothing unread: no confirm, and the press goes on.
    dispatch.mockReset()
    const none = mine({ store: { getState: () => ({ users: { userSidebar: { userChannels: [], userFavChannels: [], userChats: [] } } }), dispatch } as never })
    expect(pressWith(none, "Shift-Escape", true)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    // In the Inbox, its own Mark all read, as before.
    document.body.innerHTML = `<button data-mark-all="inbox">Mark all read</button>`
    expect(pressWith(a, "Shift-Escape", true)).toBe(true)
    expect((dispatch.mock.calls.at(-1)![0] as { payload: { data: { description: string } } }).payload.data.description).toBe("Everything unread in your Inbox is marked read.")
  })

  it("Shift+Esc in the Inbox with nothing of the Inbox's to mark leaves the conversations alone, and the press goes on", () => {
    // Mark all read shows only while a feed tab has something unread (activityListTabs canMarkAll): without it,
    // in the Inbox, the press is not the read of every channel and DM.
    window.history.pushState({}, "", "/app/inbox?tab=activity")
    document.body.innerHTML = ""
    dispatch.mockReset()
    expect(pressWith(mine(), "Shift-Escape", true)).toBe(false)
    expect(dispatch).not.toHaveBeenCalled()
    window.history.pushState({}, "", "/")
  })

  it("Ctrl/⌘+, opens your preferences, from the composer too; a page that takes it (Settings' search) keeps it", () => {
    const a = mine()
    document.body.innerHTML = `<div contenteditable="true" id="box"></div>`
    const box = document.getElementById("box")!
    box.focus()
    expect(pressWith(a, "Mod-,", false, box)).toBe(true)
    expect(push).toHaveBeenLastCalledWith("/app/settings/profile")
    push.mockReset()
    const page = (e: KeyboardEvent) => e.preventDefault()
    document.addEventListener("keydown", page, true)
    try {
      expect(pressWith(a, "Mod-,")).toBe(false)
      expect(push).not.toHaveBeenCalled()
    } finally {
      document.removeEventListener("keydown", page, true)
    }
  })

  it("says in the list where a key isn't Slack's, and lists the composer's Slack keys", () => {
    const groups = shortcutGroups({ ai: true, lists: { go: GO_KEYS, list: listShortcuts(commandShortcutRows("list", "toolbar")), split: SPLIT_SHORTCUTS, calendar: calendarShortcutRows, words: chordWords } })
    const row = (does: string) => groups.flatMap((g) => g.rows).find((r) => r.does === does)
    expect(row("Ask OneCamp AI")).toEqual({ keys: "Ctrl/⌘ + J", does: "Ask OneCamp AI", note: "OneCamp's own key: Slack's Ctrl/⌘ + J (the newest unread) is its desktop app's alone." })
    expect(row("Preferences")?.keys).toBe("Ctrl/⌘ + ,")
    expect(row("Mark all read")).toMatchObject({ keys: "Shift + Escape", note: "In the Inbox, all of it; elsewhere every channel and direct message, as in Slack." })
    const composer = groups.find((g) => g.title === "Composer")!.rows.map((r) => r.keys)
    for (const keys of ["Ctrl/⌘ + Shift + U", "Ctrl/⌘ + Shift + F", "Ctrl/⌘ + Shift + Enter"]) expect(composer, keys).toContain(keys)
    // A row without a note carries none.
    expect(row("New message")).not.toHaveProperty("note")
  })
})

// The walk on wZ40r (7 Dec) found three of Slack's keys doing nothing: Later, the sidebar and history. Ctrl/⌘+Shift+U
// is the composer's (components/minimal-tiptap/blocks/text.ts slackKeys; e2e/chatKeys.spec opens its form).
describe("Slack's Later, sidebar and history keys", () => {
  const groups = () => shortcutGroups({ ai: true, lists: { go: GO_KEYS, list: listShortcuts(commandShortcutRows("list", "toolbar")), split: SPLIT_SHORTCUTS, calendar: calendarShortcutRows, words: chordWords } })
  const keysFor = (does: string) => groups().flatMap((g) => g.rows).filter((r) => r.does === does).map((r) => r.keys)
  const composer = () => {
    const box = document.createElement("div")
    box.setAttribute("contenteditable", "true")
    document.querySelector("[data-conversation]")!.append(box)
    box.focus()
    return box
  }

  it("Ctrl/⌘+Shift+S opens Later, listed beside G then L; from the message box it is the box's strikethrough", () => {
    fixture()
    expect(press("Mod-Shift-s")).toBe(true)
    expect(push).toHaveBeenCalledWith("/app/later")
    expect(keysFor("Later")).toEqual(["Ctrl/⌘ + Shift + S or G then L"])
    push.mockReset()
    expect(press("Mod-Shift-s", false, composer())).toBe(false)
    expect(push).not.toHaveBeenCalled()
  })

  it("Ctrl/⌘+Shift+D shows or hides the sidebar on a computer; a phone draws no fold control, and the press goes on", () => {
    fixture()
    expect(press("Mod-Shift-d")).toBe(true)
    expect(clicked).toEqual(["fold"])
    expect(keysFor("Toggle the sidebar")).toEqual(["Ctrl/⌘ + \\ or Ctrl/⌘ + Shift + D"])
    clicked = []
    document.querySelector('[aria-label="Collapse sidebar"]')!.remove()
    expect(press("Mod-Shift-d")).toBe(false)
    expect(press("Mod-Shift-d", false, composer()), "never from the message box").toBe(false)
    expect(clicked).toEqual([])
  })

  it("Ctrl/⌘+[ goes back while the app has a screen of its own behind, and Ctrl/⌘+] forward; listed", () => {
    fixture()
    expect(press("Mod-[")).toBe(true)
    expect(press("Mod-]")).toBe(true)
    expect([historyBack.mock.calls.length, historyForward.mock.calls.length]).toEqual([1, 1])
    expect(keysFor("Back in history")).toEqual(["Ctrl/⌘ + ["])
    expect(keysFor("Forward in history")).toEqual(["Ctrl/⌘ + ]"])
    // Opened from a link or a fresh launch, nothing of the app's is behind: back would leave it, so the press goes on.
    depth = 0
    expect(press("Mod-[")).toBe(false)
    expect(historyBack).toHaveBeenCalledTimes(1)
  })

  it("never take Ctrl/⌘+[ or ] where they are typed: the message box, a field, a doc", () => {
    fixture()
    const field = document.createElement("textarea")
    document.body.append(field)
    for (const on of [composer(), field])
      for (const c of ["Mod-[", "Mod-]"]) expect(press(c, false, on), `${c} in ${on.tagName}`).toBe(false)
    expect(historyBack).not.toHaveBeenCalled()
    expect(historyForward).not.toHaveBeenCalled()
  })

  it("leave a chord a page answers first: a table's page sorts on Ctrl/⌘+Shift+S", () => {
    fixture()
    const sort = (e: KeyboardEvent) => e.preventDefault()
    document.body.addEventListener("keydown", sort)
    try {
      expect(press("Mod-Shift-s")).toBe(false)
    } finally {
      document.body.removeEventListener("keydown", sort)
    }
    expect(push).not.toHaveBeenCalled()
  })
})
