import { describe, expect, it } from "vitest"
import { movedIds, safeLink, tabbedRef, tabHref, tabName, tabsKey, type ConversationTab } from "@/lib/conversation/tabs"
import { systemLineLink } from "@/lib/conversation/systemLine"

// Conversation tabs (chat B16): what a tab is called, where it opens, and the
// order a move makes, all pure.

const tab = (over: Partial<ConversationTab>): ConversationTab => ({ id: "t1", kind: "doc", item_id: "d1", title: "Launch plan", can_change: false, ...over })

describe("conversation tabs", () => {
  it("belong to channels and groups, at their conversation's key", () => {
    expect(tabbedRef({ kind: "channel", id: "c1" })).toEqual({ kind: "channel", id: "c1" })
    expect(tabbedRef({ kind: "group", id: "g1" })).toEqual({ kind: "group", id: "g1" })
    expect(tabbedRef({ kind: "dm", id: "a b", other: "b" })).toBeNull()
    expect(tabbedRef(null)).toBeNull()
    expect(tabsKey({ kind: "group", id: "g 1" })).toBe("/conversations/group/g%201/tabs")
  })

  it("name a locked or deleted item by its kind alone, never a title", () => {
    expect(tabName(tab({}))).toBe("Launch plan")
    expect(tabName(tab({ locked: true, title: undefined }))).toBe("Private doc")
    expect(tabName(tab({ kind: "table", gone: true, title: undefined }))).toBe("Deleted table")
    expect(tabName(tab({ kind: "board", title: "  " }))).toBe("Whiteboard")
  })

  it("open each item's own page, and a link only when it's a web link", () => {
    expect(tabHref({ kind: "doc", item_id: "d1" })).toBe("/app/doc/d1")
    expect(tabHref({ kind: "board", item_id: "b1" })).toBe("/app/board/b1")
    expect(tabHref({ kind: "project", item_id: "p1" })).toBe("/app/project/p1")
    expect(tabHref({ kind: "table", item_id: "t1" })).toContain("t1")
    expect(tabHref({ kind: "link", url: "https://figma.com/f" })).toBe("https://figma.com/f")
    expect(tabHref({ kind: "doc" })).toBe("")
    expect(safeLink("javascript:alert(1)")).toBe("")
    expect(safeLink("not a link")).toBe("")
  })

  it("move one place at a time, never past the ends", () => {
    const tabs = [tab({ id: "a" }), tab({ id: "b" }), tab({ id: "c" })]
    expect(movedIds(tabs, "b", -1)).toEqual(["b", "a", "c"])
    expect(movedIds(tabs, "b", 1)).toEqual(["a", "c", "b"])
    expect(movedIds(tabs, "a", -1)).toEqual(["a", "b", "c"])
    expect(movedIds(tabs, "z", 1)).toEqual(["a", "b", "c"])
  })

  it("a tab's line opens the tab where the line is, never in a DM", () => {
    const facts = { kind: "tab.added", to: "t 1", name: "doc" }
    expect(systemLineLink(facts, "me", { kind: "channel", id: "c1" })).toEqual({ href: "/app/channel/c1?tab=t%201", label: "Open the tab" })
    expect(systemLineLink(facts, "me", { kind: "group", id: "g1" })?.href).toBe("/app/chat/group/g1?tab=t%201")
    expect(systemLineLink(facts, "me", null)).toBeNull()
    expect(systemLineLink({ kind: "tab.removed", to: "t1" }, "me", { kind: "channel", id: "c1" })).toBeNull()
  })
})
