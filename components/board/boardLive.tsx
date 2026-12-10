"use client"

/**
 * A board's presence beyond the lasers (miro-20), a chunk of its own that BoardCursors draws once the board is up,
 * so the board's first load carries none of it:
 *   - The cursors: everyone else's pointer and name tag, drawn into BoardCursors' layer (see there for why over the
 *     canvas, in their own colour, held at the edge when they point off screen).
 *   - Hide cursors (1): Alt+P hides everyone else's cursor here, or shows them again (lib/board/cursorsHidden: the
 *     viewer's own choice, kept in this browser; the board's menu has it too). Their chats go with them.
 *   - Selection (2): what each person has selected, as an outline round each element in their cursor's colour, with
 *     their name over it while this screen's pointer is inside it. Never this tab's own; gone when they select
 *     nothing or leave. This tab says its own (the ids, at most SELECTED_MAX) when it changes.
 *   - Cursor chat (3): "/" opens a field at the pointer, inside the board (placeChatField); Enter sends its words
 *     (plain text, at most CHAT_MAX characters) beside this person's cursor for everyone, for CHAT_SHOW_MS, then they
 *     go; Esc or leaving the field sends nothing. At most CHAT_BURST in CHAT_WINDOW_MS (the server drops the rest). A
 *     phone has no key for it, and only a tab that shows its cursor says anything (a guest only while drawing); the
 *     keys list names "/" to those who can. Words are drawn as text.
 *   - The AI's cursor (4): when the board's AI puts something down in anyone's tab (lib/board/presenceFields
 *     showAICursor), a cursor named "OneCamp AI" goes to each place it landed, then fades; with reduced motion, a
 *     still marker where the last landed. Everyone sees it, the asker too, unless they hide cursors.
 * Everything travels on the board's awareness (lib/board/presenceFields), as the cursors do, and nothing is kept.
 */

import * as React from "react"
import { createPortal } from "react-dom"
import { notForTheBoard } from "@/components/board/boardKeys"
import { usePhone } from "@/hooks/usePhone"
import { chordMatches, isMacLike } from "@/lib/keys/chord"
import { showPageKeys } from "@/lib/shortcuts/pageGroups"
import { newElementId } from "@/lib/board/ids"
import {
  AI_FADE_MS,
  AI_HOP_MS,
  AI_NAME,
  CHAT_FIELD,
  CHAT_MAX,
  CHAT_SHOW_MS,
  SELECTED_FIELD,
  SELECTED_MAX,
  aiOf,
  aiShowMs,
  chatOf,
  chatText,
  chatTooSoon,
  selectedOf,
  type AICursor,
  type Chat,
  type Spot,
} from "@/lib/board/presenceFields"
import type { Awareness, RemoteCursor } from "@/components/board/boardPresence"
import type { CursorColours } from "@/components/board/boardColours"

/** Hide or show everyone else's cursor: P for pointers (no Alt letter Excalidraw, a browser's menu or the notes bar holds). */
export const HIDE_KEY = "Alt-p"
const HIDE_ROW = { keys: "Alt + P", does: "Hide or show everyone's cursors" }
const HIDE_KEYS = { title: "Cursors", rows: [HIDE_ROW] }
const LIVE_KEYS = { title: "Cursors", rows: [HIDE_ROW, { keys: "/", does: "Say a few words beside your cursor" }] }
/** The keys list's cursor rows: "/" only for a tab that can chat (it shows its cursor) on a computer, never a phone's. */
const liveKeys = (canChat: boolean) => (canChat ? LIVE_KEYS : HIDE_KEYS)

export interface View {
  scrollX: number
  scrollY: number
  zoom: number
}

/** The pointer's size on screen. */
const ARROW = { width: 12, height: 16 }
/** Room a name tag needs to the right of its pointer before it goes to the left. */
const TAG_ROOM = 160

/** Someone's cursor as it is drawn: where on screen, in which colours, and which side its name goes. */
export interface Placed extends RemoteCursor {
  /** Where they point, on screen. */
  x: number
  y: number
  /** Where the pointer is drawn: where they point, held inside the board's box. */
  left: number
  top: number
  colours: CursorColours
  tagLeft: boolean
}

/** Each cursor on screen: the board's coordinates as Excalidraw places them, held at the edge when off it. */
export function placeCursors(cursors: readonly RemoteCursor[], view: View, size: Size, colours: (name: string) => CursorColours): Placed[] {
  return cursors.map((c) => {
    const x = (c.pointer.x + view.scrollX) * view.zoom
    const y = (c.pointer.y + view.scrollY) * view.zoom
    const left = Math.min(Math.max(x, 0), Math.max(0, size.width - ARROW.width))
    const top = Math.min(Math.max(y, 0), Math.max(0, size.height - ARROW.height))
    return { ...c, x, y, left, top, colours: colours(c.name), tagLeft: left > size.width - TAG_ROOM }
  })
}

/** The cursor chat's field on screen (w-[240px] h-9). */
const FIELD = { width: 240, height: 36 }
/** Room the field needs on its side of the pointer: the field and its "slow" line, or the words it sent (three lines). */
const FIELD_ROOM = 72

/**
 * Where the cursor chat's field opens, and this tab's own words after it: right of and below the pointer, on its
 * other side near the board's edge, and always inside the board's box. The layer clips, and a field past its edge is
 * only seen because focusing it scrolls the layer, moving every outline, chat and AI cursor drawn in it.
 * `x` is the field's left edge (its right edge when `toLeft`); `y` its top (its bottom when `up`).
 */
export function placeChatField(pointer: Spot, size: Size): { x: number; y: number; toLeft: boolean; up: boolean } {
  const toLeft = pointer.x + 10 + FIELD.width > size.width && pointer.x > size.width - pointer.x
  const up = pointer.y + 14 + FIELD_ROOM > size.height && pointer.y > size.height - pointer.y
  // Held inside the box; a box smaller than the field keeps the field's left and top edges in.
  const within = (at: number, low: number, high: number) => Math.max(low, Math.min(at, high))
  return {
    x: toLeft ? within(pointer.x - 6, FIELD.width, size.width) : within(pointer.x + 10, 0, size.width - FIELD.width),
    y: up ? within(pointer.y - 6, FIELD.height, size.height) : within(pointer.y + 14, 0, size.height - FIELD.height),
    toLeft,
    up,
  }
}

/** Puts a box's corner at (x, y): its right edge there when `toLeft`, its bottom when `up`. */
const cornerAt = (toLeft: boolean, up: boolean) => cn(toLeft && "-translate-x-full", up && "-translate-y-full")
/** The chat field takes focus where it opened: focusing never scrolls the layer (see placeChatField). */
const focusInPlace = (el: HTMLInputElement | null) => void el?.focus({ preventScroll: true })

type Box = { id: string; x: number; y: number; width: number; height: number; angle?: number; points?: readonly (readonly number[])[]; isDeleted?: boolean }
type Picked = { selectedElementIds?: Readonly<Record<string, boolean>> }
export interface LiveApi {
  getSceneElements(): readonly Box[]
  getAppState(): Picked
  onChange(listener: (elements: readonly Box[], state: Picked) => void): () => void
}

type Size = { width: number; height: number }

export interface BoardLiveProps {
  api: LiveApi
  awareness: Awareness
  view: View
  /** The board's box on screen. */
  size: Size
  /** Everyone else's cursor, to draw (none while hidden). */
  cursors: RemoteCursor[]
  /** Whether people's cursors and names are drawn here at all (a share link's guest who only looks sees none). */
  named: boolean
  /** Whether this tab shows the others its cursor, so its chat and selection too. */
  publish: boolean
  hidden: boolean
  setHidden: (on: boolean) => void
  /** Reduced motion (the app's one check). */
  still: boolean
  /** A person's colours on this board, and the AI's. */
  colours: (name: string) => CursorColours
  aiColours: CursorColours
  /** BoardCursors' layer, the cursors' place; its parent is the board's own box, for this screen's pointer and its keys. */
  layer: HTMLElement | null
}

type States = Map<number, Record<string, unknown>>
const statesOf = (a: Awareness) => a.getStates() as States
const nameOf = (s: Record<string, unknown>) => (s.user as { name?: unknown } | null | undefined)?.name

/** Someone's selection to outline: their client, name and the ids. */
interface Outlined {
  key: string
  name: string
  ids: string[]
}

/**
 * What the others say beyond their cursors, live: each one's chat (by client) and selection, and every AI cursor
 * (this tab's own too). Set again only when one of them changes, not on every pointer move.
 */
function useLiveFields(awareness: Awareness, named: boolean) {
  const [fields, setFields] = React.useState<{ chats: Map<string, Chat>; outlined: Outlined[]; ai: Map<string, AICursor> }>(() => ({
    chats: new Map(),
    outlined: [],
    ai: new Map(),
  }))
  React.useEffect(() => {
    let sig = ""
    const read = () => {
      const chats = new Map<string, Chat>()
      const outlined: Outlined[] = []
      const ai = new Map<string, AICursor>()
      statesOf(awareness).forEach((state, client) => {
        const key = String(client)
        const a = aiOf(state)
        if (a) ai.set(key, a)
        const name = nameOf(state)
        if (!named || client === awareness.clientID || typeof name !== "string" || !name) return
        const c = chatOf(state)
        if (c) chats.set(key, c)
        const ids = selectedOf(state)
        if (ids.length) outlined.push({ key, name, ids })
      })
      const next = JSON.stringify([[...chats], outlined, [...ai]])
      if (next === sig) return
      sig = next
      setFields({ chats, outlined, ai })
    }
    awareness.on("change", read)
    read()
    return () => awareness.off("change", read)
  }, [awareness, named])
  return fields
}

/** This screen's pointer over the board, in the box's own pixels (null until it's been over it). */
function usePointer(host: HTMLElement | null) {
  const [at, setAt] = React.useState<Spot | null>(null)
  React.useEffect(() => {
    if (!host) return
    let frame = 0
    const move = (e: PointerEvent) => {
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setAt({ x, y }))
    }
    host.addEventListener("pointermove", move, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      host.removeEventListener("pointermove", move)
    }
  }, [host])
  return at
}

/** This tab's selection to the others as it changes, and none once it stops publishing or the board closes. */
function useSaySelection(api: LiveApi, awareness: Awareness, publish: boolean) {
  React.useEffect(() => {
    if (!publish) return
    let last: Picked["selectedElementIds"] | null = null
    let sig = ""
    const say = (picked: Picked) => {
      const ids = picked.selectedElementIds
      if (ids === last) return
      last = ids
      const next = Object.keys(ids ?? {})
        .filter((id) => ids?.[id])
        .slice(0, SELECTED_MAX)
      const nextSig = next.join(" ")
      if (nextSig === sig) return
      sig = nextSig
      awareness.setLocalStateField(SELECTED_FIELD, next.length ? next : null)
    }
    say(api.getAppState())
    const off = api.onChange((_elements, state) => say(state))
    return () => {
      off()
      if (awareness.getLocalState()?.[SELECTED_FIELD]) awareness.setLocalStateField(SELECTED_FIELD, null)
    }
  }, [api, awareness, publish])
}

/** The scene again on every change while something is outlined (once a frame), so an outline follows its element. */
function useSceneWhile(api: LiveApi, on: boolean): readonly Box[] {
  const [, redraw] = React.useReducer((n: number) => n + 1, 0)
  React.useEffect(() => {
    if (!on) return
    let frame = 0
    const off = api.onChange(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(redraw)
    })
    return () => {
      cancelAnimationFrame(frame)
      off()
    }
  }, [api, on])
  return on ? api.getSceneElements() : []
}

/** An element's box on the board, upright: a line's by its points, a turned shape's round its turn. Pure. */
export function boxOf(el: Box): { x: number; y: number; width: number; height: number } {
  if (el.points?.length) {
    const xs = el.points.map((p) => p[0])
    const ys = el.points.map((p) => p[1])
    const x = el.x + Math.min(...xs)
    const y = el.y + Math.min(...ys)
    return { x, y, width: el.x + Math.max(...xs) - x, height: el.y + Math.max(...ys) - y }
  }
  const a = el.angle ?? 0
  const cos = Math.abs(Math.cos(a))
  const sin = Math.abs(Math.sin(a))
  const width = el.width * cos + el.height * sin
  const height = el.width * sin + el.height * cos
  return { x: el.x + el.width / 2 - width / 2, y: el.y + el.height / 2 - height / 2, width, height }
}

/** Room round an outline, on screen. */
const PAD = 4

function Outlines({ api, outlined, view, pointer, colours }: { api: LiveApi; outlined: Outlined[]; view: View; pointer: Spot | null; colours: BoardLiveProps["colours"] }) {
  const scene = useSceneWhile(api, outlined.length > 0)
  const byId = React.useMemo(() => new Map(scene.map((el) => [el.id, el])), [scene])
  if (!outlined.length) return null
  let named: { name: string; x: number; y: number; colours: CursorColours } | null = null
  const rects = outlined.flatMap(({ key, name, ids }) => {
    const c = colours(name)
    return ids.flatMap((id) => {
      const el = byId.get(id)
      if (!el || el.isDeleted) return []
      const b = boxOf(el)
      const x = (b.x + view.scrollX) * view.zoom - PAD
      const y = (b.y + view.scrollY) * view.zoom - PAD
      const width = b.width * view.zoom + PAD * 2
      const height = b.height * view.zoom + PAD * 2
      if (!named && pointer && pointer.x >= x && pointer.x <= x + width && pointer.y >= y && pointer.y <= y + height) named = { name, x, y, colours: c }
      return [<rect key={`${key} ${id}`} data-outline={name} x={x} y={y} width={width} height={height} rx={6} fill="none" stroke={c.fill} strokeWidth={2} />]
    })
  })
  const tag = named as { name: string; x: number; y: number; colours: CursorColours } | null
  return (
    <>
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
        {rects}
      </svg>
      {tag && (
        <span
          data-outline-name=""
          aria-hidden="true"
          className="absolute whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-semibold leading-4"
          style={{ left: tag.x, top: tag.y, transform: "translateY(-100%)", background: tag.colours.fill, color: tag.colours.text, boxShadow: `0 0 0 1px ${tag.colours.edge}` }}
        >
          {tag.name}
        </span>
      )}
    </>
  )
}

/**
 * Someone's words beside their cursor: drawn as text, gone after CHAT_SHOW_MS whether or not their tab takes them back.
 * Its corner nearest the cursor at (x, y) (see cornerAt); one line up to the field's width, then wrapped.
 */
function Said({ chat, x, y, toLeft, up = false, colours, own = false }: { chat: Chat; x: number; y: number; toLeft: boolean; up?: boolean; colours: CursorColours; own?: boolean }) {
  const [gone, setGone] = React.useState(false)
  React.useEffect(() => {
    const t = setTimeout(() => setGone(true), CHAT_SHOW_MS)
    return () => clearTimeout(t)
  }, [])
  if (gone) return null
  return (
    <span
      data-cursor-chat={own ? "own" : ""}
      aria-hidden="true"
      className={cn(
        "absolute w-max max-w-[240px] whitespace-pre-wrap break-words rounded-2xl px-2.5 py-1.5 text-ui font-medium leading-5 shadow-e1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95",
        cornerAt(toLeft, up),
        up ? (toLeft ? "rounded-br-sm" : "rounded-bl-sm") : toLeft ? "rounded-tr-sm" : "rounded-tl-sm",
      )}
      style={{ left: x, top: y, background: colours.fill, color: colours.text, boxShadow: `0 0 0 1px ${colours.edge}` }}
    >
      {chat.text}
    </span>
  )
}

const cn = (...parts: (string | false)[]) => parts.filter(Boolean).join(" ")

/** Everyone else's pointer and name tag, in their colours, where they point. */
function Cursors({ placed }: { placed: Placed[] }) {
  return (
    <>
      {placed.map((c) => {
        const { x, y, left, top } = c
        const { fill, text, edge } = c.colours
        return (
          <div
            key={c.key}
            data-cursor={c.name}
            data-off-board={left !== x || top !== y ? "" : undefined}
            className="absolute left-0 top-0"
            style={{ transform: `translate(${left}px, ${top}px)` }}
          >
            <svg width={ARROW.width} height={ARROW.height} viewBox="0 0 12 16" className="block overflow-visible">
              {c.button === "down" && <circle cx="1" cy="1" r="9" fill="none" stroke={fill} strokeWidth="2" />}
              <path d="M1 1 L1 14 L4.5 10.5 L10.5 10 Z" fill={fill} stroke={edge} strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span
              data-cursor-tag=""
              className={cn("absolute top-[15px] whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-semibold leading-4", c.tagLeft ? "right-[2px]" : "left-[6px]")}
              style={{ background: fill, color: text, boxShadow: `0 0 0 1px ${edge}` }}
            >
              {c.name}
            </span>
          </div>
        )
      })}
    </>
  )
}

/** One AI cursor's way: to each place in turn, a hop each, then it fades; still, it's at the last at once. */
function AIRun({ id, run, view, still, colours, done }: { id: string; run: AICursor; view: View; still: boolean; colours: CursorColours; done: (id: string) => void }) {
  const [step, setStep] = React.useState(still ? run.spots.length - 1 : 0)
  const [fading, setFading] = React.useState(false)
  React.useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = []
    if (!still) for (let i = 1; i < run.spots.length; i++) timers.push(setTimeout(() => setStep(i), i * AI_HOP_MS))
    const total = aiShowMs(run.spots.length)
    timers.push(setTimeout(() => setFading(true), total - AI_FADE_MS))
    timers.push(setTimeout(() => done(id), total))
    return () => timers.forEach(clearTimeout)
  }, [id, run, still, done])
  const at = run.spots[step]
  const x = (at.x + view.scrollX) * view.zoom
  const y = (at.y + view.scrollY) * view.zoom
  return (
    <div
      data-ai-cursor={still ? "still" : "moving"}
      aria-hidden="true"
      className="absolute left-0 top-0"
      style={{
        transform: `translate(${x}px, ${y}px)`,
        opacity: fading && !still ? 0 : 1,
        transition: still ? undefined : `transform ${AI_HOP_MS - 60}ms cubic-bezier(.3,.7,.4,1), opacity ${AI_FADE_MS}ms ease-out`,
      }}
    >
      <svg width={14} height={18} viewBox="0 0 12 16" className="block overflow-visible">
        <path d="M1 1 L1 14 L4.5 10.5 L10.5 10 Z" fill={colours.fill} stroke={colours.edge} strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span
        className="absolute left-[8px] top-[17px] inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1.5 py-0.5 text-xs font-semibold leading-4"
        style={{ background: colours.fill, color: colours.text, boxShadow: `0 0 0 1px ${colours.edge}` }}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M5 0 L6.2 3.8 L10 5 L6.2 6.2 L5 10 L3.8 6.2 L0 5 L3.8 3.8 Z" fill="currentColor" />
        </svg>
        {AI_NAME}
      </span>
    </div>
  )
}

/** Each AI cursor once, from when it's first heard until it has finished, whoever's tab it came from. */
function useAIRuns(ai: Map<string, AICursor>) {
  const [runs, setRuns] = React.useState<{ key: string; run: AICursor }[]>([])
  const heard = React.useRef(new Set<string>())
  React.useEffect(() => {
    const fresh = [...ai].filter(([, a]) => !heard.current.has(a.id))
    if (!fresh.length) return
    for (const [, a] of fresh) heard.current.add(a.id)
    if (heard.current.size > 64) heard.current = new Set([...heard.current].slice(-32))
    setRuns((now) => [...now, ...fresh.map(([client, run]) => ({ key: `${client} ${run.id}`, run }))])
  }, [ai])
  const done = React.useCallback((key: string) => setRuns((now) => now.filter((r) => r.key !== key)), [])
  return { runs, done }
}

/** The field a chat is typed in, at this screen's pointer, and this tab's last words while they show. */
function useChat(awareness: Awareness, can: boolean) {
  const [open, setOpen] = React.useState(false)
  const [said, setSaid] = React.useState<Chat | null>(null)
  const [slow, setSlow] = React.useState(false)
  const sent = React.useRef<number[]>([])
  const back = React.useRef<Element | null>(null)
  // A tab that stops showing its cursor, or a board that closes, takes its words back.
  React.useEffect(() => {
    if (!can) setOpen(false)
    return () => {
      if (awareness.getLocalState()?.[CHAT_FIELD]) awareness.setLocalStateField(CHAT_FIELD, null)
    }
  }, [awareness, can])
  const start = React.useCallback(() => {
    back.current = document.activeElement
    setSlow(false)
    setOpen(true)
  }, [])
  const close = React.useCallback(() => {
    setOpen(false)
    if (back.current instanceof HTMLElement) back.current.focus({ preventScroll: true })
  }, [])
  const send = React.useCallback(
    (raw: string) => {
      const text = chatText(raw)
      if (!text) return close()
      const now = Date.now()
      if (chatTooSoon(sent.current, now)) return setSlow(true)
      sent.current = [...sent.current.filter((t) => now - t < 60_000), now]
      const chat = { id: newElementId("chat"), text }
      awareness.setLocalStateField(CHAT_FIELD, chat)
      setSaid(chat)
      close()
      setTimeout(() => {
        if (chatOf(awareness.getLocalState())?.id === chat.id) awareness.setLocalStateField(CHAT_FIELD, null)
        setSaid((s) => (s?.id === chat.id ? null : s))
      }, CHAT_SHOW_MS)
    },
    [awareness, close],
  )
  return { open: open && can, start, close, send, said, slow }
}

export default function BoardLive({ api, awareness, view, size, cursors, named, publish, hidden, setHidden, still, colours, aiColours, layer }: BoardLiveProps) {
  const host = layer?.parentElement ?? null
  const placed = placeCursors(cursors, view, size, colours)
  const { chats, outlined, ai } = useLiveFields(awareness, named)
  const pointer = usePointer(host)
  useSaySelection(api, awareness, publish)
  const chat = useChat(awareness, publish && named)
  const { runs, done } = useAIRuns(ai)
  const ownColours = colours(String(nameOf(awareness.getLocalState() ?? {}) ?? ""))

  const phone = usePhone()
  const canChat = publish && named && !phone
  React.useEffect(() => showPageKeys(liveKeys(canChat)), [canChat])
  // The keys: on the board only, never while typing, in a dialog or a menu.
  const keys = React.useRef({ hidden, setHidden, chat })
  keys.current = { hidden, setHidden, chat }
  React.useEffect(() => {
    if (!host) return
    const mac = isMacLike()
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented || notForTheBoard(e)) return
      if (!(e.target instanceof Node) || !host.contains(e.target)) return
      const k = keys.current
      if (chordMatches(e, HIDE_KEY, mac)) {
        e.preventDefault()
        if (!e.repeat) k.setHidden(!k.hidden)
      } else if (e.key === "/" && !e.altKey && !e.ctrlKey && !e.metaKey && publish && named) {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) k.chat.start()
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [host, publish, named])

  const here = pointer ?? { x: (host?.clientWidth ?? 0) / 2, y: (host?.clientHeight ?? 0) / 2 }
  const field = placeChatField(here, size)
  return (
    <div data-board-live="" className="pointer-events-none absolute inset-0 z-[3] overflow-hidden">
      {layer && createPortal(<Cursors placed={placed} />, layer)}
      {named && <Outlines api={api} outlined={outlined} view={view} pointer={pointer} colours={colours} />}
      {placed.map((c) => {
        const said = chats.get(c.key)
        const at = { x: c.tagLeft ? c.left + 2 : c.left + 6, y: c.top + 38 }
        return said && <Said key={`${c.key} ${said.id}`} chat={said} {...at} toLeft={c.tagLeft} colours={c.colours} />
      })}
      {chat.said && !chat.open && <Said key={chat.said.id} chat={chat.said} {...field} colours={ownColours} own />}
      {chat.open && (
        // Up, the "slow" line goes over the field, so the field stays where it opened.
        <form
          data-cursor-chat-field=""
          className={cn("pointer-events-auto absolute flex gap-1", cornerAt(field.toLeft, field.up), field.up ? "flex-col-reverse" : "flex-col")}
          style={{ left: field.x, top: field.y }}
          onSubmit={(e) => {
            e.preventDefault()
            chat.send(new FormData(e.currentTarget).get("said")?.toString() ?? "")
          }}
        >
          <input
            name="said"
            aria-label="Cursor chat: a few words for everyone on the board"
            ref={focusInPlace}
            autoComplete="off"
            maxLength={CHAT_MAX}
            enterKeyHint="send"
            placeholder="Say something…"
            data-escape-own=""
            className="h-9 w-[240px] rounded-md bg-raised px-3 text-ui text-ink shadow-e1 outline-none ring-1 ring-line focus:focus-halo"
            onKeyDown={(e) => {
              // Escape cancels, unless an input method is composing: then it is the input method's.
              if (e.key !== "Escape" || e.nativeEvent.isComposing) return
              e.preventDefault()
              e.stopPropagation()
              chat.close()
            }}
            onBlur={chat.close}
          />
          {chat.slow && (
            <span role="status" className="block w-[240px] rounded-md bg-raised px-2 py-1 text-ui-sm text-ink-2 shadow-e1">
              {"That's a lot at once. Try again in a few seconds."}
            </span>
          )}
        </form>
      )}
      {!hidden && runs.map(({ key, run }) => <AIRun key={key} id={key} run={run} view={view} still={still} colours={aiColours} done={done} />)}
    </div>
  )
}
