/**
 * What a board's presence says beyond a cursor (miro-20): a short cursor chat, what a person has selected, and where
 * the board's AI just put what it made. Each rides in the tab's own state on the board's awareness, as its pointer
 * does: never stored, gone when the tab goes, and only seen by those who have the board open (its members with
 * access, and the guests of its link or call). The collaboration service's presenceGuard.js reads the same shapes and
 * caps: a member's pass in this shape, a guest who may draw sends a chat and a selection, and only an editor's tab the
 * AI's cursor. Readers here trust nothing: anything out of shape reads as nothing. Pure but for showAICursor, which
 * writes this tab's state.
 */
import { newElementId } from "@/lib/board/ids"

/** A cursor chat's words at most, how long they float, and how many may go in a while (per person, as the server counts). */
export const CHAT_MAX = 80
export const CHAT_SHOW_MS = 5000
export const CHAT_BURST = 5
export const CHAT_WINDOW_MS = 20_000
/** The most elements a person's selection names to the others (the outline is for a glance, not a census). */
export const SELECTED_MAX = 100
/** The most places the AI's cursor visits for one change, a hop's time, and how long it stays at the last before it fades. */
export const AI_SPOTS = 8
export const AI_HOP_MS = 420
export const AI_HOLD_MS = 900
export const AI_FADE_MS = 500
/** The name the AI's cursor carries. */
export const AI_NAME = "OneCamp AI"

export const CHAT_FIELD = "chat"
export const SELECTED_FIELD = "selected"
export const AI_FIELD = "ai"

export interface Chat {
  id: string
  text: string
}
export interface Spot {
  x: number
  y: number
}
export interface AICursor {
  id: string
  spots: Spot[]
}

type State = Record<string, unknown> | null | undefined
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64
const isSpot = (v: unknown): v is Spot => {
  const s = v as Spot | null
  return !!s && typeof s === "object" && Number.isFinite(s.x) && Number.isFinite(s.y)
}

/** Words as a chat carries them: control characters out, runs of space as one, trimmed, at most CHAT_MAX characters. */
export function chatText(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return [...raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim()].slice(0, CHAT_MAX).join("").trim()
}

/** A state's chat, or null: an id and its words, as chatText leaves them. */
export function chatOf(state: State): Chat | null {
  const c = state?.[CHAT_FIELD] as Partial<Chat> | null | undefined
  if (!c || typeof c !== "object" || !isId(c.id) || typeof c.text !== "string") return null
  const text = chatText(c.text)
  return text ? { id: c.id, text } : null
}

/** A state's selection: the element ids it names, at most SELECTED_MAX. */
export function selectedOf(state: State): string[] {
  const s = state?.[SELECTED_FIELD]
  return Array.isArray(s) ? s.filter(isId).slice(0, SELECTED_MAX) : []
}

/** A state's AI cursor, or null: its id and the places it visits, at most AI_SPOTS. */
export function aiOf(state: State): AICursor | null {
  const a = state?.[AI_FIELD] as Partial<AICursor> | null | undefined
  if (!a || typeof a !== "object" || !isId(a.id) || !Array.isArray(a.spots)) return null
  const spots = a.spots.filter(isSpot).slice(0, AI_SPOTS).map(({ x, y }) => ({ x, y }))
  return spots.length ? { id: a.id, spots } : null
}

/** Whether one more chat now would pass CHAT_BURST in CHAT_WINDOW_MS, given the times of those sent (newest last). */
export function chatTooSoon(sent: readonly number[], now: number): boolean {
  return sent.filter((t) => now - t < CHAT_WINDOW_MS).length >= CHAT_BURST
}

/** How long the AI's cursor is on a board for this many places, from its first hop to the end of its fade. */
export const aiShowMs = (spots: number): number => spots * AI_HOP_MS + AI_HOLD_MS + AI_FADE_MS

type Made = { x?: unknown; y?: unknown; width?: unknown; height?: unknown; type?: unknown; containerId?: unknown; isDeleted?: unknown }

/**
 * Where what the AI made lands: the middle of each thing it put down (an arrow, a line or a label inside a shape is
 * not a place of its own), at most AI_SPOTS of them, picked evenly from first to last. Pure.
 */
export function spotsOf(made: readonly unknown[]): Spot[] {
  const at: Spot[] = []
  for (const m of made as readonly Made[]) {
    if (!m || m.isDeleted || m.type === "arrow" || m.type === "line" || m.containerId) continue
    const x = Number(m.x) + (Number(m.width) || 0) / 2
    const y = Number(m.y) + (Number(m.height) || 0) / 2
    if (Number.isFinite(x) && Number.isFinite(y)) at.push({ x, y })
  }
  if (at.length <= AI_SPOTS) return at
  return Array.from({ length: AI_SPOTS }, (_, i) => at[Math.round((i * (at.length - 1)) / (AI_SPOTS - 1))])
}

/** A tab's own awareness, as far as these fields need it. */
export interface OwnPresence {
  getLocalState(): Record<string, unknown> | null
  setLocalStateField(field: string, value: unknown): void
}

/**
 * Shows everyone on the board, this tab too, the AI's cursor going to where what it made landed (miro-20 4): one
 * change's places on this tab's presence, taken back once the cursor has finished. Nothing when nothing landed.
 */
export function showAICursor(presence: OwnPresence | null | undefined, made: readonly unknown[]): void {
  const spots = spotsOf(made)
  if (!presence || spots.length === 0) return
  const id = newElementId("ai")
  presence.setLocalStateField(AI_FIELD, { id, spots })
  setTimeout(() => {
    if (aiOf(presence.getLocalState())?.id === id) presence.setLocalStateField(AI_FIELD, null)
  }, aiShowMs(spots.length))
}
