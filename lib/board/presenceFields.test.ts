import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  AI_FIELD,
  AI_SPOTS,
  CHAT_BURST,
  CHAT_MAX,
  CHAT_WINDOW_MS,
  SELECTED_MAX,
  aiOf,
  aiShowMs,
  chatOf,
  chatText,
  chatTooSoon,
  selectedOf,
  showAICursor,
  spotsOf,
} from "./presenceFields"

// What a board's presence says beyond a cursor (miro-20): read in shape, whatever a tab sent; the collaboration
// service's presenceGuard.js keeps the same caps (presenceGuard.test.js).
describe("a board's presence fields", () => {
  it("keeps a chat's words plain and short: control characters out, space as one, at most CHAT_MAX characters", () => {
    expect(chatText("  hi\u0007 there\n\nyou  ")).toBe("hi there you")
    expect([...chatText("é".repeat(200))]).toHaveLength(CHAT_MAX)
    expect([...chatText("😀".repeat(100))]).toHaveLength(CHAT_MAX)
    expect(chatText("<b>bold</b>")).toBe("<b>bold</b>")
    expect(chatOf({ chat: { id: "c1", text: " \u0000 " } })).toBeNull()
    expect(chatOf({ chat: { id: "", text: "hi" } })).toBeNull()
    expect(chatOf({ chat: { id: "c1", text: 5 } })).toBeNull()
    expect(chatOf({ chat: { id: "c1", text: "hi", colour: "red" } })).toEqual({ id: "c1", text: "hi" })
    expect(chatOf(null)).toBeNull()
  })

  it("reads a selection's ids, at most SELECTED_MAX, and an AI cursor's places, at most AI_SPOTS, anything else as nothing", () => {
    const many = Array.from({ length: SELECTED_MAX + 20 }, (_, i) => `e${i}`)
    expect(selectedOf({ selected: ["e1", 5, "x".repeat(65), "e2"] })).toEqual(["e1", "e2"])
    expect(selectedOf({ selected: many })).toHaveLength(SELECTED_MAX)
    expect(selectedOf({ selected: "e1" })).toEqual([])
    const spots = Array.from({ length: 12 }, (_, i) => ({ x: i, y: -i, note: "x" }))
    expect(aiOf({ ai: { id: "a1", spots: [{ x: "1", y: 2 }, ...spots] } })).toEqual({ id: "a1", spots: spots.slice(0, AI_SPOTS).map(({ x, y }) => ({ x, y })) })
    expect(aiOf({ ai: { id: "a1", spots: [{ x: Infinity, y: 0 }] } })).toBeNull()
    expect(aiOf({ ai: { spots: [{ x: 1, y: 1 }] } })).toBeNull()
  })

  it("puts the AI's cursor at the middle of each thing made, never an arrow, a line or a shape's label, picked evenly to AI_SPOTS", () => {
    const made = [
      { type: "rectangle", x: 0, y: 0, width: 100, height: 40 },
      { type: "text", x: 10, y: 10, width: 50, height: 20, containerId: "r1" },
      { type: "arrow", x: 100, y: 20, width: 80, height: 0 },
      { type: "line", x: 0, y: 0, width: 5, height: 5 },
      { type: "ellipse", x: 200, y: 100, width: 60, height: 60, isDeleted: true },
      { type: "text", x: 300, y: 50, width: 40, height: 10 },
    ]
    expect(spotsOf(made)).toEqual([
      { x: 50, y: 20 },
      { x: 320, y: 55 },
    ])
    const row = Array.from({ length: 30 }, (_, i) => ({ type: "rectangle", x: i * 10, y: 0, width: 0, height: 0 }))
    const picked = spotsOf(row)
    expect(picked).toHaveLength(AI_SPOTS)
    expect(picked[0]).toEqual({ x: 0, y: 0 })
    expect(picked[AI_SPOTS - 1]).toEqual({ x: 290, y: 0 })
  })

  it("lets CHAT_BURST chats go in CHAT_WINDOW_MS, and the next once the first is out of it", () => {
    const sent = Array.from({ length: CHAT_BURST }, (_, i) => 1000 + i)
    expect(chatTooSoon(sent.slice(1), 2000)).toBe(false)
    expect(chatTooSoon(sent, 2000)).toBe(true)
    expect(chatTooSoon(sent, 1000 + CHAT_WINDOW_MS)).toBe(false)
  })
})

describe("showAICursor", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it("says where the AI's work landed on this tab's presence, and takes it back once the cursor has finished", () => {
    let state: Record<string, unknown> = { user: { name: "Ann" } }
    const presence = { getLocalState: () => state, setLocalStateField: (k: string, v: unknown) => (state = { ...state, [k]: v }) }
    showAICursor(presence, [{ type: "rectangle", x: 0, y: 0, width: 10, height: 10 }, { type: "arrow", x: 5, y: 5 }])
    const said = aiOf(state)
    expect(said?.spots).toEqual([{ x: 5, y: 5 }])
    vi.advanceTimersByTime(aiShowMs(1) - 1)
    expect(aiOf(state)?.id).toBe(said?.id)
    vi.advanceTimersByTime(1)
    expect(state[AI_FIELD]).toBeNull()
  })

  it("says nothing when nothing landed, or there is no presence", () => {
    let state: Record<string, unknown> = {}
    const presence = { getLocalState: () => state, setLocalStateField: (k: string, v: unknown) => (state = { ...state, [k]: v }) }
    showAICursor(presence, [{ type: "arrow", x: 0, y: 0 }])
    showAICursor(null, [{ type: "rectangle", x: 0, y: 0 }])
    expect(state).toEqual({})
  })
})
