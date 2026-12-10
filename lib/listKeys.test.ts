import { describe, expect, it } from "vitest"
import { LIST_FIELDS, PROJECT_FIELDS, listKey as keyOf, listShortcuts, rangeOf, stepAcross, stepIn } from "./listKeys"
import { LIST_COMMAND_KEYS } from "@/lib/work/workKeys"

/** A list's keys as a list that runs the Work Commands hears them (hooks/useListKeyboard hands them in). */
const listKey = (e: Parameters<typeof keyOf>[0], after: string | null = null) => keyOf(e, after, LIST_COMMAND_KEYS)

const k = (key: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean; code: string }> = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods })

describe("list keys", () => {
  it("move and open without the Work Commands' keys, where a list runs none (the home page's rows)", () => {
    expect(keyOf(k("j"))).toEqual({ type: "move", by: 1, extend: false })
    expect(keyOf(k("Enter"))).toEqual({ type: "open" })
    for (const key of ["s", "i", "h", "m", " "]) expect(keyOf(k(key))).toBeNull()
    expect(keyOf(k("b"), "m")).toBeNull()
  })

  it("list their own keys behind ?, around the Work Commands' rows", () => {
    const rows = listShortcuts([{ keys: "I", does: "Take it" }])
    expect(rows.map((r) => r.keys)).toEqual(["J / K (or ↓ / ↑)", "← / →", "Enter (or O)", "X", "I", "Alt + ↓ / ↑", "Esc"])
  })

  it("move, open, select and edit", () => {
    expect(listKey(k("j"))).toEqual({ type: "move", by: 1, extend: false })
    expect(listKey(k("ArrowUp"))).toEqual({ type: "move", by: -1, extend: false })
    expect(listKey(k("J", { shiftKey: true }))).toEqual({ type: "move", by: 1, extend: true })
    expect(listKey(k("ArrowDown", { shiftKey: true }))).toEqual({ type: "move", by: 1, extend: true })
    expect(listKey(k("Enter"))).toEqual({ type: "open" })
    expect(listKey(k("x"))).toEqual({ type: "toggle" })
    expect(listKey(k("s"))).toEqual({ type: "edit", field: "status" })
    expect(listKey(k("l"))).toEqual({ type: "edit", field: "tags" })
    expect(listKey(k("d"))).toEqual({ type: "edit", field: "due" })
    expect(listKey(k("ArrowRight"))).toEqual({ type: "column", by: 1 })
  })
  it("moves into a cycle with Shift+C, as Linear does, and leaves C alone to make a task", () => {
    expect(listKey(k("C", { shiftKey: true }))).toEqual({ type: "edit", field: "cycle" })
    expect(listKey(k("c"))).toBeNull()
    // Caps Lock: a C without Shift is C, not Shift+C.
    expect(listKey(k("C"))).toBeNull()
    expect(LIST_FIELDS).not.toContain("cycle")
  })
  it("puts the selection in a milestone with Shift+M, on a project's lists only", () => {
    expect(listKey(k("M", { shiftKey: true }))).toEqual({ type: "edit", field: "milestone" })
    // M alone waits for a relation's key (lib/work/workKeys): M then B, M then X.
    expect(listKey(k("m"))).toEqual({ type: "arm", key: "m" })
    expect(listKey(k("M"))).toBeNull()
    expect(LIST_FIELDS).not.toContain("milestone")
    expect(PROJECT_FIELDS).toEqual([...LIST_FIELDS, "milestone"])
  })
  it("take, remind, Shift+D, the peek and the copies are the Work Commands' keys (linear-27)", () => {
    expect(listKey(k("i"))).toEqual({ type: "command", id: "take" })
    expect(listKey(k("E", { shiftKey: true }))).toBeNull()
    expect(listKey(k("D", { shiftKey: true }))).toEqual({ type: "edit", field: "due" })
    expect(listKey(k("h"))).toEqual({ type: "command", id: "remind" })
    expect(listKey(k(" "))).toEqual({ type: "command", id: "peek" })
    expect(listKey(k(">", { ctrlKey: true, shiftKey: true, code: "Period" }))).toEqual({ type: "command", id: "copy-branch" })
    expect(listKey(k("Backspace", { ctrlKey: true }))).toEqual({ type: "command", id: "delete" })
    // Ctrl/⌘ + . alone is the panel's (the key's copy, or the panel), never the branch's.
    expect(listKey(k(".", { ctrlKey: true, code: "Period" }))).toBeNull()
  })
  it("M then B or X marks a relation; any other key after M is nothing, and X after M is not a selection", () => {
    expect(listKey(k("b"), "m")).toEqual({ type: "command", id: "blocked-by" })
    expect(listKey(k("x"), "m")).toEqual({ type: "command", id: "blocking" })
    expect(listKey(k("s"), "m")).toBeNull()
    expect(listKey(k("j"), "m")).toBeNull()
  })
  it("leave modified keys to others", () => {
    expect(listKey(k("k", { ctrlKey: true }))).toBeNull()
    expect(listKey(k("k", { metaKey: true }))).toBeNull()
    expect(listKey(k("s", { altKey: true }))).toBeNull()
    expect(listKey(k("Enter", { shiftKey: true }))).toBeNull()
    expect(listKey(k("q"))).toBeNull()
  })
})

describe("moving", () => {
  const order = ["a", "b", "c"]
  it("steps within the list and starts at an end", () => {
    expect(stepIn(order, null, 1)).toBe("a")
    expect(stepIn(order, null, -1)).toBe("c")
    expect(stepIn(order, "a", 1)).toBe("b")
    expect(stepIn(order, "c", 1)).toBe("c")
    expect(stepIn(order, "a", -1)).toBe("a")
    // A highlighted task that left the list (filtered out after a change).
    expect(stepIn(order, "gone", 1)).toBe("a")
    expect(stepIn([], null, 1)).toBeNull()
  })
  it("selects a run either way", () => {
    expect(rangeOf(["a", "b", "c", "d"], "b", "d")).toEqual(["b", "c", "d"])
    expect(rangeOf(["a", "b", "c", "d"], "c", "a")).toEqual(["a", "b", "c"])
    expect(rangeOf(["a", "b"], "gone", "b")).toEqual(["b"])
  })
  it("crosses a board's columns at the same height, past empty ones", () => {
    const cols = [["a1", "a2", "a3"], [], ["c1"], ["d1", "d2", "d3", "d4"]]
    expect(stepAcross(cols, "a3", 1)).toBe("c1")
    expect(stepAcross(cols, "c1", 1)).toBe("d1")
    expect(stepAcross(cols, "d3", -1)).toBe("c1")
    expect(stepAcross(cols, "a2", -1)).toBe("a2")
    expect(stepAcross(cols, null, 1)).toBe("a1")
  })
})
