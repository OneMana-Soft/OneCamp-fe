import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { AI_HOP_MS, CHAT_BURST, CHAT_MAX, CHAT_SHOW_MS, aiShowMs } from "@/lib/board/presenceFields"
import { setCursorsHidden } from "@/lib/board/cursorsHidden"
import { NOTE_KEYS } from "./boardKeys"
import { callKeyAction } from "@/components/livekit/callKeys"
import { aiCursorColours, cursorColours } from "./boardColours"
import { BoardCursors } from "./boardCursors"
import BoardLive, { HIDE_KEY, placeChatField, type BoardLiveProps } from "./boardLive"
import { pageGroups } from "@/lib/shortcuts/pageGroups"
import { PHONE_QUERY } from "@/context/MediaQueryContext"
import type { RemoteCursor } from "./boardPresence"

// A board's presence beyond the cursors (miro-20): hide everyone's cursor (1), what each person has selected (2),
// cursor chat (3) and the AI's cursor (4). All on the board's awareness, as the cursors; nothing kept but the
// viewer's own choice to hide them (lib/board/cursorsHidden).

type State = Record<string, unknown>
/** The board's awareness as tabs share it, in y-protocols' shape as far as presence reads it (as boardLaser.test). */
function board() {
  const states = new Map<number, State>()
  const tabs: Tab[] = []
  class Tab {
    fns = { change: new Set<() => void>(), update: new Set<() => void>() }
    constructor(public clientID: number) {
      states.set(clientID, {})
      tabs.push(this)
    }
    getStates = () => states
    getLocalState = () => states.get(this.clientID) ?? null
    setLocalState(s: State | null) {
      if (s) states.set(this.clientID, s)
      else states.delete(this.clientID)
      for (const t of tabs) t.fns.change.forEach((fn) => fn())
    }
    setLocalStateField(k: string, v: unknown) {
      const s = this.getLocalState()
      if (s) this.setLocalState({ ...s, [k]: v })
    }
    on = (e: "change" | "update", fn: () => void) => this.fns[e].add(fn)
    off = (e: "change" | "update", fn: () => void) => this.fns[e].delete(fn)
  }
  return { a: new Tab(1), b: new Tab(2), c: new Tab(3) }
}

type El = { id: string; x: number; y: number; width: number; height: number; angle?: number }
/** Excalidraw's api as far as presence reads it: the scene, the selection and their changes. */
function scene(els: El[]) {
  let state: { selectedElementIds: Record<string, boolean> } = { selectedElementIds: {} }
  const fns = new Set<(els: readonly El[], s: typeof state) => void>()
  return {
    getSceneElements: () => els,
    getAppState: () => ({ ...state, scrollX: 10, scrollY: 20, zoom: { value: 2 } }),
    onChange: (fn: (els: readonly El[], s: typeof state) => void) => {
      fns.add(fn)
      return () => {
        fns.delete(fn)
      }
    },
    onScrollChange: () => () => {},
    select(ids: string[]) {
      state = { selectedElementIds: Object.fromEntries(ids.map((id) => [id, true])) }
      fns.forEach((fn) => fn(els, state))
    },
  }
}

const VIEW = { scrollX: 10, scrollY: 20, zoom: 2 }
const BO = "Bo Diaz"
const CY = "Cy Park"
const colours = (name: string) => cursorColours(name, false)
const E1: El = { id: "e1", x: 100, y: 50, width: 80, height: 40 }
const E2: El = { id: "e2", x: 300, y: 300, width: 20, height: 20 }

let tabs: ReturnType<typeof board>
let api: ReturnType<typeof scene>
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "requestAnimationFrame", "cancelAnimationFrame"] })
  tabs = board()
  api = scene([E1, E2])
  tabs.a.setLocalState({ user: { id: "u-ann", name: "Ann Lee" } })
})
afterEach(() => {
  cleanup()
  document.body.innerHTML = ""
  act(() => setCursorsHidden(false))
  vi.useRealTimers()
})

/** Someone's cursor where it is drawn at left, top on screen (VIEW: scrolled 10, 20 and zoomed twice). */
const cursorAt = (key: string, name: string, left = 40, top = 60): RemoteCursor => ({ key, name, pointer: { x: left / 2 - 10, y: top / 2 - 20 }, button: "up" })

function live(over: Partial<BoardLiveProps> = {}) {
  const host = document.body.appendChild(document.createElement("div"))
  // The board's box holds BoardCursors' layer (where the cursors go) beside where this piece draws.
  const layer = host.appendChild(document.createElement("div"))
  const mount = host.appendChild(document.createElement("div"))
  const props: BoardLiveProps = {
    api: api as never,
    awareness: tabs.a as never,
    view: VIEW,
    size: { width: 800, height: 600 },
    cursors: [],
    named: true,
    publish: true,
    hidden: false,
    setHidden: vi.fn(),
    still: false,
    colours,
    aiColours: aiCursorColours(false),
    layer,
    ...over,
  }
  const r = render(<BoardLive {...props} />, { container: mount })
  return { ...r, host, layer, props, again: (o: Partial<BoardLiveProps>) => r.rerender(<BoardLive {...props} {...o} />) }
}

const key = (target: Element, init: KeyboardEventInit) => act(() => void fireEvent.keyDown(target, init))
const chatField = () => document.querySelector<HTMLInputElement>("[data-cursor-chat-field] input")
function say(words: string) {
  const field = chatField()!
  act(() => {
    fireEvent.change(field, { target: { value: words } })
    fireEvent.submit(field.form!)
  })
}

describe("The cursors", () => {
  it("draws each person's pointer and name where they point, in their colour; held at the board's edge when off it, its name to the left near the right edge", () => {
    const { layer } = live({ cursors: [cursorAt("2", BO, 120, 80), { ...cursorAt("3", CY), pointer: { x: 5000, y: -40 } }] })
    const drawn = [...layer.querySelectorAll<HTMLElement>("[data-cursor]")]
    expect(drawn.map((el) => [el.dataset.cursor, el.style.transform, el.hasAttribute("data-off-board")])).toEqual([
      [BO, "translate(120px, 80px)", false],
      [CY, "translate(788px, 0px)", true],
    ])
    const tags = drawn.map((el) => el.querySelector<HTMLElement>("[data-cursor-tag]")!)
    expect(tags.map((t) => t.textContent)).toEqual([BO, CY])
    expect(tags[0].style.background).toBe(hexRgb(colours(BO).fill))
    expect(tags.map((t) => t.className.includes("right-[2px]"))).toEqual([false, true])
  })
})

describe("Hide cursors (miro-20 1)", () => {
  it("hides every collaborator's cursor and name, and shows them all again; kept in this browser for every board", async () => {
    tabs.b.setLocalState({ user: { name: BO }, pointer: { x: 1, y: 1 } })
    tabs.c.setLocalState({ user: { name: CY }, pointer: { x: 2, y: 2 } })
    const { container } = render(<BoardCursors api={api as never} awareness={tabs.a as never} dark={false} />)
    const drawn = () => [...container.querySelectorAll("[data-board-cursors] [data-cursor]")].map((el) => el.getAttribute("data-cursor"))
    // The cursors come with the board's live piece, a chunk of its own (waited for on the real clock).
    vi.useRealTimers()
    await waitFor(() => expect(drawn()).toEqual([BO, CY]))
    act(() => setCursorsHidden(true))
    expect(drawn()).toEqual([])
    expect(localStorage.getItem("onecamp:board:cursors")).toBe("hidden")
    // A cursor that comes while they're hidden is hidden too.
    act(() => tabs.c.setLocalStateField("pointer", { x: 9, y: 9 }))
    expect(drawn()).toEqual([])
    act(() => setCursorsHidden(false))
    expect(drawn()).toEqual([BO, CY])
    expect(localStorage.getItem("onecamp:board:cursors")).toBeNull()
  })

  it("is read from this browser when the board opens", async () => {
    localStorage.setItem("onecamp:board:cursors", "hidden")
    vi.resetModules()
    const kept = await import("@/lib/board/cursorsHidden")
    const { result } = await import("@testing-library/react").then((m) => m.renderHook(() => kept.useCursorsHidden()))
    expect(result.current).toBe(true)
    act(() => kept.setCursorsHidden(false))
    expect(result.current).toBe(false)
  })

  it("flips on Alt+P on the board, never while typing in a field", () => {
    const { host, props } = live()
    key(host, { key: "p", code: "KeyP", altKey: true })
    expect(props.setHidden).toHaveBeenCalledWith(true)
    const field = host.appendChild(document.createElement("input"))
    key(field, { key: "p", code: "KeyP", altKey: true })
    expect(props.setHidden).toHaveBeenCalledTimes(1)
  })

  it("takes a key nobody else holds: no Alt letter of Excalidraw's or a browser's menus, no note key, no call's key", () => {
    const letter = HIDE_KEY.slice(HIDE_KEY.lastIndexOf("-") + 1)
    expect(["h", "r", "s", "v", "z", "/", "d", "e", "f", "b", "t", "y", "a"]).not.toContain(letter)
    expect(Object.values(NOTE_KEYS)).not.toContain(HIDE_KEY)
    for (const mac of [false, true]) {
      const e = { key: letter, code: `Key${letter.toUpperCase()}`, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, repeat: false, isComposing: false, target: document.body }
      expect(callKeyAction(e as never, undefined, mac)).toBeNull()
    }
  })

  it("hides the AI's cursor too, and draws no chat for a hidden cursor", () => {
    tabs.b.setLocalState({ user: { name: BO }, pointer: { x: 1, y: 1 }, chat: { id: "c1", text: "hello" }, ai: { id: "a1", spots: [{ x: 0, y: 0 }] } })
    const { container } = live({ hidden: true, cursors: [] })
    expect(container.querySelector("[data-ai-cursor]")).toBeNull()
    expect(container.querySelector("[data-cursor-chat]")).toBeNull()
  })
})

describe("Selection (miro-20 2)", () => {
  it("outlines what another person has selected in their colour, never this tab's own, gone when they select nothing or leave", () => {
    tabs.a.setLocalStateField("selected", ["e2"])
    tabs.b.setLocalState({ user: { name: BO }, selected: ["e1", "gone"] })
    const { container } = live()
    const outlines = () => [...container.querySelectorAll("[data-outline]")]
    expect(outlines()).toHaveLength(1)
    const r = outlines()[0]
    expect(r.getAttribute("data-outline")).toBe(BO)
    expect(r.getAttribute("stroke")).toBe(colours(BO).fill)
    // e1 on screen: ((100 + 10) * 2, (50 + 20) * 2), 160 x 80, with 4 px round it.
    expect(["x", "y", "width", "height"].map((k) => r.getAttribute(k))).toEqual(["216", "136", "168", "88"])
    act(() => tabs.b.setLocalStateField("selected", null))
    expect(outlines()).toHaveLength(0)
    act(() => tabs.b.setLocalStateField("selected", ["e1"]))
    expect(outlines()).toHaveLength(1)
    act(() => tabs.b.setLocalState(null))
    expect(outlines()).toHaveLength(0)
  })

  it("names the person while this screen's pointer is inside their outline, and follows the element as it moves", () => {
    tabs.b.setLocalState({ user: { name: BO }, selected: ["e1"] })
    const { container, host } = live()
    expect(container.querySelector("[data-outline-name]")).toBeNull()
    act(() => {
      host.dispatchEvent(new MouseEvent("pointermove", { clientX: 250, clientY: 170, bubbles: true }))
      vi.advanceTimersByTime(20)
    })
    expect(container.querySelector("[data-outline-name]")?.textContent).toBe(BO)
    act(() => {
      host.dispatchEvent(new MouseEvent("pointermove", { clientX: 10, clientY: 10, bubbles: true }))
      vi.advanceTimersByTime(20)
    })
    expect(container.querySelector("[data-outline-name]")).toBeNull()
    E1.x = 200
    act(() => {
      api.select([])
      vi.advanceTimersByTime(20)
    })
    expect(container.querySelector("[data-outline]")?.getAttribute("x")).toBe("416")
    E1.x = 100
  })

  it("tells the others this tab's selection as it changes, and nothing once it stops showing its cursor", () => {
    const { again } = live()
    act(() => api.select(["e1", "e2"]))
    expect(tabs.a.getLocalState()?.selected).toEqual(["e1", "e2"])
    act(() => api.select([]))
    expect(tabs.a.getLocalState()?.selected).toBeNull()
    act(() => api.select(["e2"]))
    again({ publish: false })
    expect(tabs.a.getLocalState()?.selected).toBeNull()
    act(() => api.select(["e1"]))
    expect(tabs.a.getLocalState()?.selected).toBeNull()
  })
})

describe("Cursor chat (miro-20 3)", () => {
  it('opens on "/" at the pointer, sends plain words at most CHAT_MAX long on Enter, and shows them beside this cursor', () => {
    const { host, container } = live()
    key(host, { key: "/" })
    const field = chatField()!
    expect(field).not.toBeNull()
    expect(field.maxLength).toBe(CHAT_MAX)
    expect(document.activeElement).toBe(field)
    say("  <b>hi</b>  there ")
    expect(tabs.a.getLocalState()?.chat).toEqual({ id: expect.any(String), text: "<b>hi</b> there" })
    expect(chatField()).toBeNull()
    const own = container.querySelector("[data-cursor-chat='own']")!
    expect(own.textContent).toBe("<b>hi</b> there")
    expect(own.querySelector("b")).toBeNull()
  })

  it("draws someone else's words as text beside their cursor, never as markup, and they go after CHAT_SHOW_MS", () => {
    const words = '<img src=x onerror="alert(1)"> hello'
    tabs.b.setLocalState({ user: { name: BO }, pointer: { x: 1, y: 1 }, chat: { id: "c1", text: words } })
    const { container } = live({ cursors: [cursorAt("2", BO)] })
    const said = container.querySelector("[data-cursor-chat]")!
    expect(said.textContent).toBe(words)
    expect(container.querySelector("img")).toBeNull()
    expect((said as HTMLElement).style.background).not.toBe("")
    act(() => vi.advanceTimersByTime(CHAT_SHOW_MS))
    expect(container.querySelector("[data-cursor-chat]")).toBeNull()
  })

  it("sends nothing on Esc, or for a field left empty", () => {
    const { host } = live()
    key(host, { key: "/" })
    act(() => void fireEvent.change(chatField()!, { target: { value: "never mind" } }))
    key(chatField()!, { key: "Escape" })
    expect(chatField()).toBeNull()
    expect(tabs.a.getLocalState()?.chat).toBeUndefined()
    key(host, { key: "/" })
    say("   ")
    expect(tabs.a.getLocalState()?.chat).toBeUndefined()
  })

  it("takes this tab's words back after CHAT_SHOW_MS", () => {
    const { host, container } = live()
    key(host, { key: "/" })
    say("on my way")
    act(() => vi.advanceTimersByTime(CHAT_SHOW_MS))
    expect(tabs.a.getLocalState()?.chat).toBeNull()
    expect(container.querySelector("[data-cursor-chat]")).toBeNull()
  })

  it("sends at most CHAT_BURST in a while, and says so for the next", () => {
    const { host } = live()
    for (let i = 0; i < CHAT_BURST; i++) {
      key(host, { key: "/" })
      say(`word ${i}`)
    }
    key(host, { key: "/" })
    say("one more")
    expect(tabs.a.getLocalState()?.chat).toMatchObject({ text: `word ${CHAT_BURST - 1}` })
    expect(document.querySelector("[data-cursor-chat-field] [role='status']")).not.toBeNull()
  })

  it("is not for a tab that doesn't show its cursor (a phone has no key for it)", () => {
    for (const over of [{ publish: false }, { named: false }]) {
      const { host } = live(over)
      key(host, { key: "/" })
      expect(chatField(), JSON.stringify(over)).toBeNull()
      cleanup()
    }
  })

  it("opens beside the pointer, on its other side near an edge, and always inside the board, as do the words it sends", () => {
    const size = { width: 1280, height: 860 }
    expect(placeChatField({ x: 400, y: 300 }, size)).toEqual({ x: 410, y: 314, toLeft: false, up: false })
    // 40 px from the right edge (CR-879's probe): left of the pointer; by the bottom: above it.
    expect(placeChatField({ x: 1240, y: 300 }, size)).toEqual({ x: 1234, y: 314, toLeft: true, up: false })
    expect(placeChatField({ x: 400, y: 840 }, size)).toEqual({ x: 410, y: 834, toLeft: false, up: true })
    const out: string[] = []
    for (const s of [size, { width: 390, height: 600 }, { width: 250, height: 90 }]) {
      for (let x = 0; x <= s.width; x += 10) {
        for (let y = 0; y <= s.height; y += 10) {
          const f = placeChatField({ x, y }, s)
          const left = f.toLeft ? f.x - 240 : f.x
          const top = f.up ? f.y - 36 : f.y
          if (left < 0 || left + 240 > s.width || top < 0 || top + 36 > s.height) out.push(`${x},${y} on ${s.width}x${s.height}`)
        }
      }
    }
    expect(out).toEqual([])

    // On the board: the field near the right edge sits left of the pointer, and so do the words after Enter.
    const { host, container } = live()
    act(() => {
      host.dispatchEvent(new MouseEvent("pointermove", { clientX: 790, clientY: 300, bubbles: true }))
      vi.advanceTimersByTime(20)
    })
    key(host, { key: "/" })
    const form = chatField()!.form!
    expect([form.style.left, form.style.top, form.classList.contains("-translate-x-full")]).toEqual(["784px", "314px", true])
    say("over here")
    const own = container.querySelector<HTMLElement>("[data-cursor-chat='own']")!
    expect([own.style.left, own.style.top, own.classList.contains("-translate-x-full"), own.classList.contains("w-max")]).toEqual(["784px", "314px", true, true])
  })

  it("takes focus where it opened: focusing never scrolls the board's layer", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus")
    const { host } = live()
    key(host, { key: "/" })
    expect(document.activeElement).toBe(chatField())
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]])
    focus.mockRestore()
  })

  it('lists "/" among the keys only for a tab that can chat: not a view-only guest\'s, not on a phone', () => {
    const keysListed = () => pageGroups().flatMap((g) => (g.title === "Cursors" ? g.rows.map((r) => r.keys) : []))
    live()
    expect(keysListed()).toEqual(["Alt + P", "/"])
    cleanup()
    for (const over of [{ publish: false }, { named: false }]) {
      live(over)
      expect(keysListed(), JSON.stringify(over)).toEqual(["Alt + P"])
      cleanup()
    }
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: q === PHONE_QUERY, addEventListener() {}, removeEventListener() {} }))
    try {
      live()
      expect(keysListed(), "on a phone").toEqual(["Alt + P"])
    } finally {
      cleanup()
      vi.unstubAllGlobals()
    }
    expect(keysListed()).toEqual([])
  })
})

describe("The AI's cursor (miro-20 4)", () => {
  const AI = { id: "a1", spots: [{ x: 0, y: 0 }, { x: 50, y: 60 }] }
  const at = (el: Element | null) => (el as HTMLElement | null)?.style.transform

  it("goes to each place the AI's work landed, named OneCamp AI, then fades and goes", () => {
    const { container } = live()
    act(() => tabs.b.setLocalState({ user: { name: BO }, ai: AI }))
    const cursor = () => container.querySelector("[data-ai-cursor]")
    expect(cursor()?.textContent).toBe("OneCamp AI")
    expect(at(cursor())).toBe("translate(20px, 40px)")
    act(() => vi.advanceTimersByTime(AI_HOP_MS))
    expect(at(cursor())).toBe("translate(120px, 160px)")
    act(() => vi.advanceTimersByTime(aiShowMs(2) - AI_HOP_MS - 1))
    expect((cursor() as HTMLElement).style.opacity).toBe("0")
    act(() => vi.advanceTimersByTime(1))
    expect(cursor()).toBeNull()
    // The same change heard again is not shown again.
    act(() => tabs.b.setLocalStateField("pointer", { x: 3, y: 3 }))
    expect(cursor()).toBeNull()
  })

  it("shows in the asking tab too, in the AI's own colour", () => {
    const { container } = live()
    act(() => tabs.a.setLocalStateField("ai", AI))
    const tag = container.querySelector("[data-ai-cursor] span") as HTMLElement
    expect(tag.textContent).toBe("OneCamp AI")
    expect(tag.style.background).toBe(hexRgb(aiCursorColours(false).fill))
  })

  it("is a still marker where the last landed with reduced motion", () => {
    const { container } = live({ still: true })
    act(() => tabs.b.setLocalState({ user: { name: BO }, ai: AI }))
    const cursor = container.querySelector("[data-ai-cursor]") as HTMLElement
    expect(cursor.getAttribute("data-ai-cursor")).toBe("still")
    expect(at(cursor)).toBe("translate(120px, 160px)")
    expect(cursor.style.transition).toBe("")
    act(() => vi.advanceTimersByTime(aiShowMs(2)))
    expect(container.querySelector("[data-ai-cursor]")).toBeNull()
  })
})

function hexRgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}
