import { describe, expect, it } from "vitest"
import { CHAT_BURST, CHAT_MAX, CHAT_WINDOW_MS, SELECTED_MAX, chatOf, chatText, chatTooSoon, selectedOf } from "./presenceFields"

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

  it("reads a selection's ids, at most SELECTED_MAX, anything else as nothing", () => {
    const many = Array.from({ length: SELECTED_MAX + 20 }, (_, i) => `e${i}`)
    expect(selectedOf({ selected: ["e1", 5, "x".repeat(65), "e2"] })).toEqual(["e1", "e2"])
    expect(selectedOf({ selected: many })).toHaveLength(SELECTED_MAX)
    expect(selectedOf({ selected: "e1" })).toEqual([])
  })

  it("lets CHAT_BURST chats go in CHAT_WINDOW_MS, and the next once the first is out of it", () => {
    const sent = Array.from({ length: CHAT_BURST }, (_, i) => 1000 + i)
    expect(chatTooSoon(sent.slice(1), 2000)).toBe(false)
    expect(chatTooSoon(sent, 2000)).toBe(true)
    expect(chatTooSoon(sent, 1000 + CHAT_WINDOW_MS)).toBe(false)
  })
})
