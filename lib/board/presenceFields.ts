/**
 * What a board's presence says beyond a cursor (miro-20): a short cursor chat and what a person has selected. Each rides in the tab's own state on the board's awareness, as its pointer
 * does: never stored, gone when the tab goes, and only seen by those who have the board open (its members with
 * access, and the guests of its link or call). The collaboration service's presenceGuard.js reads the same shapes and
 * caps: a member's pass in this shape, and a guest who may draw sends a chat and a selection. Readers here trust
 * nothing: anything out of shape reads as nothing. Pure.
 */

/** A cursor chat's words at most, how long they float, and how many may go in a while (per person, as the server counts). */
export const CHAT_MAX = 80
export const CHAT_SHOW_MS = 5000
export const CHAT_BURST = 5
export const CHAT_WINDOW_MS = 20_000
/** The most elements a person's selection names to the others (the outline is for a glance, not a census). */
export const SELECTED_MAX = 100

export const CHAT_FIELD = "chat"
export const SELECTED_FIELD = "selected"

export interface Chat {
  id: string
  text: string
}

type State = Record<string, unknown> | null | undefined
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 64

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

/** Whether one more chat now would pass CHAT_BURST in CHAT_WINDOW_MS, given the times of those sent (newest last). */
export function chatTooSoon(sent: readonly number[], now: number): boolean {
  return sent.filter((t) => now - t < CHAT_WINDOW_MS).length >= CHAT_BURST
}

/** A tab's own awareness, as far as these fields need it. */
export interface OwnPresence {
  getLocalState(): Record<string, unknown> | null
  setLocalStateField(field: string, value: unknown): void
}
