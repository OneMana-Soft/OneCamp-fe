import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { createRef } from "react"
import { Provider } from "react-redux"
import type { VListHandle } from "virtua"
import type { FlatItem, RowMeta } from "@/types/virtual"
import type { PostsRes } from "@/types/post"
import { layOutVirtua } from "@/lib/testing/virtuaLayout"

// A conversation redraws only what changed. Each message row re-rendered for
// anything that happened to the list: older messages loading above (every
// row's index moved), a message arriving below (the list's length moved),
// someone starting to type, a scroll, the list's own loading flags. On the
// demo that was 120,000 component renders scrolling through a long channel
// and 350 ms of main thread on every message sent.

vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/app/channel/c1" }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(async () => undefined), isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => {
  const me = { data: { data: { user_uuid: "me", user_name: "Sam Rivera" } } }
  const none = { data: undefined, isLoading: false, mutate: () => {} }
  return { useFetch: () => none, useFetchOnlyOnce: () => me, useMediaFetch: () => none }
})
vi.mock("@/hooks/useMessageResync", () => ({ useMessageResync: () => {} }))
// The real virtualiser, its children recorded on each draw the list gives it.
const handed: unknown[][] = []
vi.mock("virtua", async (orig) => {
  const real = await orig<typeof import("virtua")>()
  const { createElement, forwardRef } = await import("react")
  const Virtualizer = forwardRef<unknown, { children?: unknown }>((props, ref) => {
    handed.push(Array.isArray(props.children) ? [...props.children] : [props.children])
    return createElement(real.Virtualizer as never, { ...props, ref } as never)
  })
  return { ...real, Virtualizer }
})

// Rows count their renders by message.
const rowRenders = new Map<string, number>()
const counted = (uuid: string) => rowRenders.set(uuid, (rowRenders.get(uuid) || 0) + 1)
vi.mock("@/components/channel/chanelMessage", () => ({
  ChannelMessage: ({ postInfo }: { postInfo: { post_uuid: string } }) => {
    counted(postInfo.post_uuid)
    return <p>{postInfo.post_uuid}</p>
  },
}))
let listRenders = 0
vi.mock("@/components/conversation/ConversationRows", async (orig) => {
  const real = await orig<typeof import("@/components/conversation/ConversationRows")>()
  return {
    ConversationRows: (props: Parameters<typeof real.ConversationRows<PostsRes>>[0]) => {
      listRenders++
      return <real.ConversationRows {...props} />
    },
  }
})

const { default: store } = await import("@/store/store")
const { updateChannelPosts } = await import("@/store/slice/channelSlice")
const { addChannelTyping } = await import("@/store/slice/typingSlice")
const { updateChatScrollPosition } = await import("@/store/slice/chatSlice")
const { MessageListVirtua } = await import("@/components/message/MessageListVirtua")
const { ChannelRows, channelList } = await import("@/components/conversation/ChannelRows")
const { ConversationMessages } = await import("@/components/conversation/ConversationMessages")

const at = (i: number) => new Date(Date.UTC(2026, 9, 9, 9, i * 7)).toISOString()
const post = (i: number) =>
  ({
    post_uuid: `p${i}`,
    post_text: `<p>message ${i}</p>`,
    post_by: { user_uuid: i % 2 ? "maya" : "jonas", user_name: i % 2 ? "Maya Chen" : "Jonas Weber" },
    post_created_at: at(i),
    post_comment_count: 0,
  }) as PostsRes

// Laid out with room for every row (lib/testing/virtuaLayout): the list
// mounts the rows on screen (components/message/mountedRows), and here they
// all are, once the list has measured itself (settle), so each row's redraws
// are counted.
const settle = () => act(async () => {})
let layout: ReturnType<typeof layOutVirtua>
beforeEach(() => {
  rowRenders.clear()
  listRenders = 0
  layout = layOutVirtua({ viewport: 4000, row: 40 })
})
afterEach(() => {
  cleanup()
  layout.undo()
})

describe("the message list", () => {
  type Msg = { id: string }
  const items = (ids: number[]): FlatItem<Msg>[] => ids.map((i) => ({ type: "item", key: `m${i}`, data: { id: `m${i}` } }))
  // The items for a list are rebuilt from the store on each change, but each
  // message keeps its object while it does not change.
  const cache = new Map<number, FlatItem<Msg>>()
  const stable = (ids: number[]) => ids.map((i) => cache.get(i) ?? cache.set(i, items([i])[0]).get(i)!)
  const renders = new Map<string, number>()
  const renderItem = (m: Msg, meta: RowMeta) => {
    renders.set(m.id, (renders.get(m.id) || 0) + 1)
    return <p>{`${m.id}${meta.isLast ? " (newest)" : ""}`}</p>
  }
  const list = (ids: number[]) => (
    <MessageListVirtua
      items={stable(ids)}
      renderItem={renderItem}
      getDateHeading={(d) => d}
      fetchOlderMessage={() => {}}
      fetchNewMessage={() => {}}
      hasOldMessage={false}
      hasNewMessage={false}
      clickedScrollToBottom={() => {}}
      ref={createRef<VListHandle>()}
    />
  )
  const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i)

  beforeEach(() => {
    renders.clear()
    cache.clear()
  })

  it("draws only the new message and the ones whose place changed when a message arrives", async () => {
    const { rerender } = render(list(range(1, 20)))
    await settle()
    renders.clear()
    rerender(list(range(1, 21)))
    // m21 is new; m20 is no longer the newest; m16 leaves the newest five.
    expect([...renders.keys()].sort()).toEqual(["m16", "m20", "m21"])
  })

  it("hands the virtualiser the same row elements when it draws for its own state (a scroll)", async () => {
    // The list draws again as the reader scrolls (the jump pill, the floating
    // day), and each draw made every row's element anew, which re-rendered
    // every item of the virtualiser (fluid-04: 356 renders as a thread opened
    // beside a channel read back). The rows' elements are kept while what they
    // show is the same; only the unread line is made on each draw.
    render(list(range(1, 20)))
    await settle()
    const before = handed.at(-1)!
    const draws = handed.length
    const scroller = screen.getByRole("region")
    scroller.scrollTop = 40
    act(() => void scroller.dispatchEvent(new Event("scroll")))
    expect(handed.length).toBeGreaterThan(draws)
    const after = handed.at(-1)!
    const keyOf = (e: unknown) => (e as { key?: string } | null)?.key
    expect(after.map(keyOf)).toEqual(before.map(keyOf))
    expect(after.filter((e, i) => e !== before[i]).map(keyOf)).toEqual([])
  })

  it("draws only the older messages when they load above", async () => {
    const { rerender } = render(list(range(11, 30)))
    await settle()
    renders.clear()
    rerender(list(range(1, 30)))
    await settle()
    // None of the rows already there is drawn again. The older ones are drawn
    // as they come near the screen (6 Dec 2026, mountedRows): the first (kept
    // for Home) and those beside the reader's place, which stays on m11.
    const drawn = [...renders.keys()]
    expect(drawn).toContain("m1")
    expect(drawn.filter((id) => !range(1, 10).map((i) => `m${i}`).includes(id))).toEqual([])
  })
})

describe("a channel's messages", () => {
  const posts = Array.from({ length: 12 }, (_, i) => post(i + 1))
  const still = { has: false, loading: false, ask: () => {} }
  const props = { conversation: { kind: "channel", id: "c1" } as const, rows: posts, older: still, newer: still, toLatest: () => {} }

  it("keeps every row as it was when the list re-renders for something else", async () => {
    const { rerender } = render(
      <Provider store={store}>
        <ChannelRows {...props} />
      </Provider>,
    )
    await settle()
    expect(rowRenders.size).toBe(12)
    rowRenders.clear()
    // Older messages started loading: a flag the rows know nothing about.
    rerender(
      <Provider store={store}>
        <ChannelRows {...props} older={{ ...still, loading: true }} />
      </Provider>,
    )
    expect(rowRenders.size).toBe(0)
  })

  it("keeps your newest message mounted for Up to edit, past a system line from you and a send that failed", async () => {
    // A screen of ten rows (600 px, 60 a row), and you left this channel with
    // p50 at the top. Your newest message is p40; after it the server wrote a
    // line from you (a pin) and a send of yours failed. Up in the empty
    // composer edits p40 (messageFocusKeys: a message row, not failed), so p40
    // is the row kept mounted, though it is far above the screen.
    layout.undo()
    layout = layOutVirtua({ viewport: 600, row: 60 })
    const mine = (p: PostsRes, extra: Partial<PostsRes> = {}) => ({ ...p, post_by: { user_uuid: "me", user_name: "Sam Rivera" }, ...extra }) as PostsRes
    const rows = Array.from({ length: 60 }, (_, i) => post(i + 1)).map((p, i) =>
      i + 1 === 40 ? mine(p) : i + 1 === 58 ? mine(p, { post_send_state: "failed" }) : i + 1 === 60 ? mine(p, { post_kind: "system", post_text: "pinned a message" }) : p,
    )
    store.dispatch(updateChatScrollPosition({ chatId: "c2", key: "p50", offset: 0 }))
    render(
      <Provider store={store}>
        <ChannelRows {...props} conversation={{ kind: "channel", id: "c2" }} rows={rows} />
      </Provider>,
    )
    await settle()
    await act(() => new Promise((r) => setTimeout(r, 50)))
    expect(rowRenders.has("p40")).toBe(true)
    expect(document.body.textContent).toContain("p40")
  })

  it("redraws nothing when someone starts typing", () => {
    store.dispatch(updateChannelPosts({ channelId: "c1", posts }))
    render(
      <Provider store={store}>
        <ConversationMessages list={channelList("c1")} />
      </Provider>,
    )
    const before = listRenders
    rowRenders.clear()
    act(() => {
      store.dispatch(addChannelTyping({ channelId: "c1", user: { user_uuid: "maya", user_name: "Maya Chen" } as never }))
    })
    expect(listRenders).toBe(before)
    expect(rowRenders.size).toBe(0)
  })
})
