import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { ConversationRef } from "@/lib/conversation/types"
import type { ChatInfo } from "@/types/chat"
import type { UserDMInterface } from "@/types/user"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// slack-23 W1 (PLAN.txt line 84): the DM and group adapters own their state.
// store/conversations.ts no longer reaches into chatSlice or groupChatSlice: a
// DM's and a group's messages, unread and draft are the adapter's own (its
// `held` state), and the store's selectors (heldRows, heldDraft, heldUnread)
// are compatibility selectors that read them through it, so every reader of
// them works as before. The real store and reducers, nothing mocked.

const { default: store } = await import("@/store/store")
const conv = await import("@/store/conversations")
const { dmAdapter, groupAdapter } = await import("@/lib/conversation/adapters")
const { createUserChatList } = await import("@/store/slice/userSlice")

const ROOT = join(__dirname, "..", "..")

/** Every module store/conversations.ts names: static, type-only, re-exported or dynamic. */
function specifiersOf(file: string): string[] {
  const src = readFileSync(join(ROOT, file), "utf8")
  return [...src.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1])
}

const SLICE = /(^|\/)slice\/(chat|groupChat)Slice(\.tsx?)?$/

const SELF = "self-1"
const OTHER = "other-1"
const DM: Extract<ConversationRef, { kind: "dm" }> = { kind: "dm", id: "grouping-dm-1", other: OTHER }
const GROUP: Extract<ConversationRef, { kind: "group" }> = { kind: "group", id: "group-1" }

function row(id: string): ChatInfo {
  return { chat_uuid: id, chat_body_text: `<p>${id}</p>`, chat_created_at: "2026-12-03T00:00:00Z", chat_from: SELF } as unknown as ChatInfo
}

/** A sidebar entry for a DM or group, as the server sends it: keyed by the conversation's id. */
function sidebarEntry(id: string, unread: number): UserDMInterface {
  return { dm_grouping_id: id, dm_unread: unread } as unknown as UserDMInterface
}

afterEach(() => vi.restoreAllMocks())

describe("store/conversations.ts stops reading the chat slices", () => {
  it("imports neither store/slice/chatSlice nor store/slice/groupChatSlice", () => {
    const names = specifiersOf("store/conversations.ts")
    expect(names.length).toBeGreaterThan(0)
    expect(names.filter((s) => SLICE.test(s))).toEqual([])
  })
})

describe.each([
  { kind: "dm", ref: DM as ConversationRef, adapter: () => dmAdapter, listId: OTHER },
  { kind: "group", ref: GROUP as ConversationRef, adapter: () => groupAdapter, listId: GROUP.id },
])("a $kind's adapter owns its state", ({ ref, adapter, listId }) => {
  it("holds the messages the compatibility selector reads", () => {
    const held = adapter().held
    expect(held).toBeDefined()
    const rows = [row(`${ref.kind}-a`), row(`${ref.kind}-b`)]
    store.dispatch(conv.holdRows(ref, rows))
    const s = store.getState()
    expect((held.rows(s, listId) ?? []).map((r) => r.chat_uuid)).toEqual([`${ref.kind}-a`, `${ref.kind}-b`])
    expect(conv.heldRows(s, ref)).toBe(held.rows(s, listId))
  })

  it("holds the draft the compatibility selector reads", () => {
    const held = adapter().held
    store.dispatch(conv.writeDraft(ref, `<p>draft for ${ref.kind}</p>`))
    const s = store.getState()
    expect(held.draft(s, listId).html).toBe(`<p>draft for ${ref.kind}</p>`)
    expect(conv.heldDraft(s, ref)).toBe(held.draft(s, listId))
  })

  it("holds the unread count the compatibility selector reads", () => {
    const held = adapter().held
    store.dispatch(createUserChatList({ chatUsersDm: [sidebarEntry("someone-else", 9), sidebarEntry(ref.id, 3)] }))
    const s = store.getState()
    expect(held.unread(s, ref.id)).toBe(3)
    expect(conv.heldUnread(s, ref)).toBe(3)
  })

  it("is where the compatibility selectors read from, not a slice of their own", () => {
    const held = adapter().held
    const rows = [row("from-the-adapter")]
    const draft = { html: "<p>from the adapter</p>", files: [], previews: [] }
    vi.spyOn(held, "rows").mockReturnValue(rows)
    vi.spyOn(held, "draft").mockReturnValue(draft)
    vi.spyOn(held, "unread").mockReturnValue(7)
    const s = store.getState()
    expect(conv.heldRows(s, ref)).toBe(rows)
    expect(conv.heldDraft(s, ref)).toBe(draft)
    expect(conv.heldUnread(s, ref)).toBe(7)
  })
})
