import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"
import { SWRConfig } from "swr"
import axios, { type AxiosAdapter } from "axios"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// fluid-03: switching to a conversation not in the cache waited for two round
// trips in a row. Its page holds the list until the read it stands on answers
// (a channel's info: chanelIdDesktop.tsx; the other person: chatIdDesktop.tsx;
// a group's people: chatGrpIdDesktop.tsx), and only then did the list ask for
// its first page (~300 ms at rtt 150 before anything drew). The page is asked
// for as the view opens, beside that read (hooks/useConversation
// useOpeningPageAhead), and the list's own read is answered with it
// (lib/http/readAhead TAKE_AHEAD): one round trip, one request. A conversation you can't read draws its
// refusal, never its messages, whatever the page's read answered.
// Real SWR, useFetch, views and lists; the API answers when the test says.

type Deferred = { resolve: (data: unknown) => void; reject: (e: unknown) => void; promise: Promise<{ data: unknown }> }
const deferred = new Map<string, Deferred>()
const asked: string[] = []
/** The reads the test answers itself; any other answers at once. */
const held = (url: string): Deferred => {
  let d = deferred.get(url)
  if (!d) {
    let resolve!: Deferred["resolve"], reject!: Deferred["reject"]
    const promise = new Promise<{ data: unknown }>((res, rej) => ((resolve = (data) => res({ data })), (reject = rej)))
    d = { resolve, reject, promise }
    deferred.set(url, d)
  }
  return d
}
const ME = { data: { user_uuid: "u-me", user_name: "Sam Rivera" } }
/** The network: what reaches it is in `asked`. A read with its own adapter (TAKE_AHEAD) is answered by it, as axios does. */
const get = vi.fn((url: string, config?: { adapter?: (c: object) => Promise<unknown> }) => {
  if (typeof config?.adapter === "function") return config.adapter({ ...config, url })
  asked.push(url)
  if (url === "/user/profile") return Promise.resolve({ data: ME })
  if (deferred.has(url)) return deferred.get(url)!.promise
  return Promise.resolve({ data: {} })
})
// The instance's own adapter, which a read with nothing to take goes to the network through (lib/http/readAhead).
const ownAdapter = "the instance's adapter"
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: (url: string, config?: object) => get(url, config), post: () => new Promise(() => {}), defaults: { adapter: ownAdapter } } }))
// A toast as the real one answers (lib/http/loadFailure keeps its dismiss): the refusal test's failed info read is
// told 400 ms after its screen is gone, while a later test runs.
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }), toast: vi.fn(() => ({ dismiss: vi.fn() })) }))
vi.mock("@/hooks/useScheduledMessages", () => ({ useScheduleMessage: () => vi.fn() }))
vi.mock("@/hooks/useUnreadOnOpen", () => ({ useUnreadOnOpen: () => 0 }))
vi.mock("@/hooks/useMessageResync", () => ({ useMessageResync: () => {} }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/services/channelService", () => ({ markChannelSeen: vi.fn() }))
vi.mock("@/services/unreadCache", () => ({ clearChatUnread: vi.fn() }))
let address = new URLSearchParams()
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/app",
  useSearchParams: () => address,
  useParams: () => ({}),
}))
vi.mock("@/components/typingIndicator/typingIndicatorBar", () => ({ ChannelTypingBar: () => null, ChatTypingBar: () => null, GroupChatTypingBar: () => null }))
vi.mock("@/components/conversation/ConversationRows", () => ({ ConversationRows: ({ rows }: { rows: unknown[] }) => <p>{`${rows.length} messages`}</p> }))
// Each kind's page as it holds its list: until the read it stands on is in
// (chanelIdDesktop.tsx:87, chatIdDesktop.tsx:83, chatGrpIdDesktop.tsx:91).
vi.mock("@/components/channel/chanelIdDesktop", async () => {
  const { useFetch } = await import("@/hooks/useFetch")
  const { ConversationMessages } = await import("@/components/conversation/ConversationMessages")
  const { channelList } = await import("@/components/conversation/ChannelRows")
  return {
    ChannelIdDesktop: ({ channelId }: { channelId: string }) => {
      const info = useFetch<{ channel_info?: unknown }>(`/ch/channelBasicInfo/${channelId}`)
      if (!info.data?.channel_info && info.isLoading) return <p>holding the list</p>
      return <ConversationMessages list={channelList(channelId)} />
    },
  }
})
vi.mock("@/components/chat/chatIdDesktop", async () => {
  const { useFetchOnlyOnce } = await import("@/hooks/useFetch")
  const { ConversationMessages } = await import("@/components/conversation/ConversationMessages")
  const { useDmList } = await import("@/components/conversation/DmRows")
  return {
    ChatIdDesktop: ({ chatId }: { chatId: string }) => {
      const other = useFetchOnlyOnce(`/user/profile/${chatId}`)
      const list = useDmList(chatId)
      if (other.isLoading) return <p>holding the list</p>
      return list && <ConversationMessages list={list} />
    },
  }
})
vi.mock("@/components/groupChat/chatGrpIdDesktop", async () => {
  const { useFetchOnlyOnce } = await import("@/hooks/useFetch")
  const { ConversationMessages } = await import("@/components/conversation/ConversationMessages")
  const { groupList } = await import("@/components/conversation/GroupRows")
  return {
    ChatGrpIdDesktop: ({ grpId }: { grpId: string }) => {
      const people = useFetchOnlyOnce(`/groupChat/getDmParticipants/${grpId}`)
      if (people.isLoading) return <p>holding the list</p>
      return <ConversationMessages list={groupList(grpId)} />
    },
  }
})
vi.mock("@/components/channel/channelIdMobile", () => ({ ChannelIdMobile: () => null }))
vi.mock("@/components/chat/chatIdMobile", () => ({ ChatIdMobile: () => null }))
vi.mock("@/components/groupChat/grpChatIdMobile", () => ({ GrpChatIdMobile: () => null }))

const { default: store } = await import("@/store/store")
const { holdRows } = await import("@/store/conversations")
const { createPost, updatePostByPostId } = await import("@/store/slice/channelSlice")
const { readAhead, readingAhead, TAKE_AHEAD } = await import("@/lib/http/readAhead")
const { ChannelConversation } = await import("@/components/conversation/ChannelConversation")
const { DmConversation } = await import("@/components/conversation/DmConversation")
const { GroupConversation } = await import("@/components/conversation/GroupConversation")

afterEach(() => {
  cleanup()
  asked.length = 0
  address = new URLSearchParams()
})

const at = "2026-12-06T08:00:00Z"
const post = (id: string) => ({ post_uuid: id, post_text: "<p>hi</p>", post_by: { user_uuid: "u-una", user_name: "Una" }, post_created_at: at, post_comment_count: 0 })
const chat = (id: string) => ({ chat_uuid: id, chat_body_text: "<p>hi</p>", chat_from: { user_uuid: "u-una", user_name: "Una" }, chat_created_at: at, chat_comment_count: 0 })

const draw = (view: React.ReactNode) =>
  render(
    <Provider store={store}>
      <SWRConfig value={{ provider: () => new Map(), revalidateOnFocus: false, shouldRetryOnError: false }}>{view}</SWRConfig>
    </Provider>,
  )

const times = (url: string) => asked.filter((u) => u === url).length

describe("opening a conversation that isn't in the cache", () => {
  it.each([
    {
      name: "a channel",
      view: () => <ChannelConversation channelId="c-ahead" />,
      stands: "/ch/channelBasicInfo/c-ahead",
      stood: { channel_info: { ch_uuid: "c-ahead", ch_name: "launch", ch_is_member: 1, ch_deleted_at: "0001-01-01T00:00:00Z" } },
      page: "/po/latestPosts/c-ahead",
      answer: { data: { posts: [post("p2"), post("p1")], has_more: false } },
    },
    {
      name: "a DM",
      view: () => <DmConversation chatId="u-una" />,
      stands: "/user/profile/u-una",
      stood: { data: { user_uuid: "u-una", user_name: "Una" } },
      page: "/dm/latestChat/u-una",
      answer: { data: { chats: [chat("m2"), chat("m1")], has_more: false } },
    },
    {
      name: "a group",
      view: () => <GroupConversation grpId="g-ahead" />,
      stands: "/groupChat/getDmParticipants/g-ahead",
      stood: { data: { dm_participants: [{ user_uuid: "u-una", user_name: "Una" }] } },
      page: "/groupChat/latestChat/g-ahead",
      answer: { data: { chats: [chat("m2"), chat("m1")], has_more: false } },
    },
  ])("asks for $name's first page beside the read its page stands on, and the list takes that answer", async ({ view, stands, stood, page, answer }) => {
    const stand = held(stands)
    const first = held(page)
    draw(view())
    await waitFor(() => expect(asked).toContain(stands))
    // The list is held, and its page is already asked for: before the read it waits on has answered.
    expect(screen.getByText("holding the list")).toBeTruthy()
    expect(asked).toContain(page)
    await act(async () => {
      first.resolve(answer)
      stand.resolve(stood)
    })
    await waitFor(() => expect(screen.getByText("2 messages")).toBeTruthy())
    // One request: the list's read was answered with the page asked for ahead, not sent again.
    expect(times(page)).toBe(1)
  })

  it("hands an answer on once, and says when it was asked, for the merge's authority", async () => {
    const { readAhead, readingAhead, TAKE_AHEAD, askedAheadAt } = await import("@/lib/http/readAhead")
    const page = held("/po/latestPosts/c-once")
    const body = { data: { posts: [post("p1")], has_more: false } }
    const asking = Date.now()
    readAhead("/po/latestPosts/c-once")
    expect(readingAhead("/po/latestPosts/c-once")).toBe(true)
    page.resolve(body)
    const adapter = TAKE_AHEAD.adapter as (c: object) => Promise<{ data: unknown }>
    const res = await adapter({ url: "/po/latestPosts/c-once" })
    expect(res.data).toBe(body)
    expect(askedAheadAt(res.data)).toBe(asking)
    expect(readingAhead("/po/latestPosts/c-once")).toBe(false)
    expect(times("/po/latestPosts/c-once")).toBe(1)
  })

  it("asks for a link's page, not the latest, when it opens at a message", async () => {
    address = new URLSearchParams("postId=p7")
    const stand = held("/ch/channelBasicInfo/c-link")
    held("/po/newPostsIncludingCurrent/c-link/p7")
    draw(<ChannelConversation channelId="c-link" />)
    await waitFor(() => expect(asked).toContain("/ch/channelBasicInfo/c-link"))
    expect(asked.filter((u) => u.includes("/c-link/p7"))).toHaveLength(1)
    expect(times("/po/latestPosts/c-link")).toBe(0)
    await act(async () => stand.resolve({ channel_info: { ch_uuid: "c-link", ch_name: "launch", ch_is_member: 1 } }))
  })

  it("never draws a channel you can't read, whatever its page's read answered", async () => {
    const stand = held("/ch/channelBasicInfo/c-gone")
    const first = held("/po/latestPosts/c-gone")
    draw(<ChannelConversation channelId="c-gone" />)
    await waitFor(() => expect(asked).toContain("/po/latestPosts/c-gone"))
    // Even a server that answered the page (it refuses: readableChannel, 403) draws nothing of it.
    await act(async () => {
      first.resolve({ data: { posts: [post("p1")], has_more: false } })
      stand.reject(Object.assign(new Error("Request failed with status code 403"), { response: { status: 403, data: {} } }))
    })
    await waitFor(() => expect(screen.getByText("It's private. Ask someone in it to add you.")).toBeTruthy())
    expect(screen.queryByText(/messages$/)).toBeNull()
    expect(screen.queryByText("holding the list")).toBeNull()
  })

  // A DM and a group open on the channel's one body (slack-23 W1), which asks ahead for all three.
  it.each([
    { name: "a DM", view: () => <DmConversation chatId="u-shut" />, stands: "/user/profile/u-shut", page: "/dm/latestChat/u-shut" },
    { name: "a group", view: () => <GroupConversation grpId="g-shut" />, stands: "/groupChat/getDmParticipants/g-shut", page: "/groupChat/latestChat/g-shut" },
  ])("never draws $name you can't read, whatever its page's read answered", async ({ view, stands, page }) => {
    const stand = held(stands)
    const first = held(page)
    draw(view())
    await waitFor(() => expect(asked).toContain(page))
    await act(async () => {
      first.resolve({ data: { chats: [chat("m1")], has_more: false } })
      stand.reject(Object.assign(new Error("Request failed with status code 403"), { response: { status: 403, data: {} } }))
    })
    await waitFor(() => expect(document.querySelector('[data-load-failure="no-access"]')).toBeTruthy())
    // The rows' count, not the refusal's "Back to messages".
    expect(screen.queryByText(/^\d+ messages$/)).toBeNull()
    expect(screen.queryByText("holding the list")).toBeNull()
  })

  it("asks nothing ahead for a group made here that the server hasn't made yet: it has no page", async () => {
    const { createGrpChatLocally } = await import("@/store/slice/groupChatSlice")
    store.dispatch(createGrpChatLocally({ grpId: "g-new", participants: [{ uid: "u-una", user_uuid: "u-una", user_name: "Una", user_profile_object_key: "" }] }))
    draw(<GroupConversation grpId="g-new" />)
    await waitFor(() => expect(asked).toContain("/groupChat/getDmParticipants/g-new"))
    expect(times("/groupChat/latestChat/g-new")).toBe(0)
    expect(readingAhead("/groupChat/latestChat/g-new")).toBe(false)
  })

  it("asks nothing ahead for a page the cache holds: the list refreshes it itself, once", async () => {
    const cache = new Map<string, unknown>([["/po/latestPosts/c-held", { data: { data: { posts: [post("p1")], has_more: false } } }]])
    render(
      <Provider store={store}>
        <SWRConfig value={{ provider: () => cache as never, revalidateOnFocus: false, shouldRetryOnError: false }}>
          <ChannelConversation channelId="c-held" />
        </SWRConfig>
      </Provider>,
    )
    await waitFor(() => expect(asked).toContain("/ch/channelBasicInfo/c-held"))
    expect(times("/po/latestPosts/c-held")).toBe(0)
  })

  it("asks nothing ahead when the list mounts with its view (the read it waits on was cached): the list asks, once", async () => {
    const info = { channel_info: { ch_uuid: "c-info", ch_name: "launch", ch_is_member: 1 } }
    const cache = new Map<string, unknown>([["/ch/channelBasicInfo/c-info", { data: info }]])
    held("/po/latestPosts/c-info").resolve({ data: { posts: [post("p1")], has_more: false } })
    render(
      <Provider store={store}>
        <SWRConfig value={{ provider: () => cache as never, revalidateOnFocus: false, shouldRetryOnError: false }}>
          <ChannelConversation channelId="c-info" />
        </SWRConfig>
      </Provider>,
    )
    await waitFor(() => expect(screen.getByText("1 messages")).toBeTruthy())
    expect(times("/po/latestPosts/c-info")).toBe(1)
  })
})

// What an answer read ahead may do, and when it is gone (CODE-REVIEWER-840):
// the rules lib/http/readAhead and useOpeningPageAhead state, each one a test
// that fails if the rule is undone.
describe("an answer read ahead", () => {
  const info = (id: string) => ({ channel_info: { ch_uuid: id, ch_name: "launch", ch_is_member: 1, ch_deleted_at: "0001-01-01T00:00:00Z" } })
  const page = (...posts: unknown[]) => ({ data: { posts, has_more: false } })

  it("is merged into a held list as of when it was asked: a post and an edit that came live after the ask both stay", async () => {
    const asking = Date.parse("2026-12-06T09:00:00Z")
    vi.setSystemTime(asking)
    // Held: a channel opened before, its page no longer in the cache.
    store.dispatch(holdRows({ kind: "channel", id: "c-merge" }, [post("p1"), post("p2")]))
    const stand = held("/ch/channelBasicInfo/c-merge")
    const first = held("/po/latestPosts/c-merge")
    draw(<ChannelConversation channelId="c-merge" />)
    await waitFor(() => expect(asked).toContain("/po/latestPosts/c-merge"))
    // A second after the ask, live: a new post, and an edit of a held one.
    vi.setSystemTime(asking + 1_000)
    act(() => {
      store.dispatch(createPost({ channelId: "c-merge", postId: "p3", postText: "<p>new</p>", postCreatedAt: new Date(asking + 1_000).toISOString(), postBy: { user_uuid: "u-una", user_name: "Una" } as never, attachments: [] }))
      store.dispatch(updatePostByPostId({ channelId: "c-merge", postId: "p2", htmlText: "<p>edited</p>" }))
    })
    // The info answers two seconds after the ask, and the page is as it was at the ask: no p3, p2 not edited, p1 with a
    // reply it had by then.
    vi.setSystemTime(asking + 2_000)
    await act(async () => {
      first.resolve(page(post("p2"), { ...post("p1"), post_comment_count: 1 }))
      stand.resolve(info("c-merge"))
    })
    const kept = () => store.getState().channel.channelPosts["c-merge"]
    // The list took the page and merged it (p1 has the page's reply) ...
    await waitFor(() => expect(kept().find((p) => p.post_uuid === "p1")?.post_comment_count).toBe(1))
    // ... as of the ask: what came live after it is newer than the page, so it stays. Merged as of the take, the window
    // ran to two seconds after the ask: p3 went as deleted and p2's edit snapped back.
    expect(kept().map((p) => p.post_uuid).sort()).toEqual(["p1", "p2", "p3"])
    expect(kept().find((p) => p.post_uuid === "p2")?.post_text).toBe("<p>edited</p>")
    expect(screen.getByText("3 messages")).toBeTruthy()
  })

  it("is dropped when nobody took it: when its view closes, and 3 s after it was asked", async () => {
    // Closed before its info answered, then opened again (the app and its cache stay): the page is asked afresh, and the
    // list draws the second answer, never the one from before.
    const cache = new Map()
    const app = (view: React.ReactNode) => (
      <Provider store={store}>
        <SWRConfig value={{ provider: () => cache as never, revalidateOnFocus: false, shouldRetryOnError: false }}>{view}</SWRConfig>
      </Provider>
    )
    const stand = held("/ch/channelBasicInfo/c-drop")
    const before = held("/po/latestPosts/c-drop")
    const { rerender } = render(app(<ChannelConversation channelId="c-drop" />))
    await waitFor(() => expect(asked).toContain("/po/latestPosts/c-drop"))
    await act(async () => before.resolve(page(post("p1"))))
    rerender(app(null))
    deferred.delete("/po/latestPosts/c-drop")
    const again = held("/po/latestPosts/c-drop")
    rerender(app(<ChannelConversation channelId="c-drop" />))
    await waitFor(() => expect(times("/po/latestPosts/c-drop")).toBe(2))
    await act(async () => {
      again.resolve(page(post("p2"), post("p1")))
      stand.resolve(info("c-drop"))
    })
    await waitFor(() => expect(screen.getByText("2 messages")).toBeTruthy())
    cleanup()

    // Open, its info slower than the hold: the answer is gone at 3 s, and the list reads its page from the network.
    vi.useRealTimers()
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true })
    try {
      const slow = held("/ch/channelBasicInfo/c-late")
      const early = held("/po/latestPosts/c-late")
      draw(<ChannelConversation channelId="c-late" />)
      await waitFor(() => expect(asked).toContain("/po/latestPosts/c-late"))
      await act(async () => early.resolve(page(post("p1"))))
      act(() => void vi.advanceTimersByTime(3_001))
      expect(readingAhead("/po/latestPosts/c-late")).toBe(false)
      deferred.delete("/po/latestPosts/c-late")
      held("/po/latestPosts/c-late").resolve(page(post("p2"), post("p1")))
      await act(async () => slow.resolve(info("c-late")))
      await waitFor(() => expect(screen.getByText("2 messages")).toBeTruthy())
      expect(times("/po/latestPosts/c-late")).toBe(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it("is never handed on when it failed: the list reads its page from the network and draws that", async () => {
    // The network as the instance goes there (axios.getAdapter of its own adapter): this test's instance never reaches
    // it, so it is stood in for here.
    const network = vi.spyOn(axios, "getAdapter").mockReturnValue((async (config) => {
      asked.push(config.url!)
      return { data: page(post("p2"), post("p1")), status: 200, statusText: "OK", headers: {}, config }
    }) as AxiosAdapter)
    try {
      const stand = held("/ch/channelBasicInfo/c-failed")
      const early = held("/po/latestPosts/c-failed")
      const { container } = draw(<ChannelConversation channelId="c-failed" />)
      await waitFor(() => expect(asked).toContain("/po/latestPosts/c-failed"))
      await act(async () => {
        early.reject(Object.assign(new Error("Request failed with status code 500"), { response: { status: 500, data: {} } }))
        stand.resolve(info("c-failed"))
      })
      await waitFor(() => expect(screen.getByText("2 messages")).toBeTruthy())
      expect(network).toHaveBeenCalledWith(ownAdapter)
      // Asked twice: the early read, which failed, and the list's own.
      expect(times("/po/latestPosts/c-failed")).toBe(2)
      expect(container.querySelector("[data-conversation-error]")).toBeNull()
    } finally {
      network.mockRestore()
    }
  })

  it("is taken only by a read of its own url: with two waiting, taking one leaves the other", async () => {
    // A split pane: a channel in the main view and a DM in the pane, both asked ahead at once.
    held("/po/latestPosts/c-main").resolve(page(post("p1")))
    held("/dm/latestChat/u-pane").resolve({ data: { chats: [chat("m1")], has_more: false } })
    const dropMain = readAhead("/po/latestPosts/c-main")
    const dropPane = readAhead("/dm/latestChat/u-pane")
    const take = TAKE_AHEAD.adapter as (c: object) => Promise<{ data: unknown }>
    const res = await take({ url: "/dm/latestChat/u-pane" })
    expect(res.data).toEqual({ data: { chats: [chat("m1")], has_more: false } })
    expect(readingAhead("/dm/latestChat/u-pane")).toBe(false)
    expect(readingAhead("/po/latestPosts/c-main")).toBe(true)
    dropMain()
    dropPane()
  })
})
