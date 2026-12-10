import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"

// fluid-03: the conversations likely next are read before they are opened (lib/conversation/warmNext), through the
// same reads the open makes, with the read-ahead header, held outside SWR's cache (lib/http/readAhead holdAhead)
// until the open's own read of that very address takes them, and let go as soon as they may be stale.

type Config = { url?: string; method?: string; params?: unknown; data?: unknown; headers?: Record<string, string> }
const get = vi.fn((url: string, config?: Config) => Promise.resolve({ data: { msg: "ok", url, asked: config }, status: 200 }))
let watchWrites: ((config: Config) => Config) | undefined
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string, config?: Config) => get(url, config),
    defaults: {},
    interceptors: { request: { use: (f: typeof watchWrites) => void (watchWrites = f) } },
  },
}))
const cached = new Map<string, unknown>()
vi.mock("@/lib/swrMutate", () => ({ cachedData: (key: string) => cached.get(key) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ prefetch: vi.fn() }) }))

const { installWarmNext, likelyNext, opensWith, slowLink, startWarmNext, warmConversation, HOVER_MS, REST_MS, WARM_MS, LIVE_EVENT, READ_AHEAD } = await import("@/lib/conversation/warmNext")
const { warmDeps } = await import("@/lib/conversation/warmNextAtIdle")
// The first load's code it uses, handed in as warmNextAtIdle hands it when it loads the module.
installWarmNext(warmDeps)
const { holdingAhead, takeAheadOf, TAKE_HELD, readAhead, TAKE_AHEAD } = await import("@/lib/http/readAhead")
const { adapterOf } = await import("@/lib/conversation/adapters")
const { endSession } = await import("@/lib/sessionEnd")

const person = (id: string, extra: object = {}) => ({ user_uuid: id, user_name: id, ...extra })
const latestOf = (id: string) => adapterOf({ kind: "channel", id }).latestKey({ kind: "channel", id })
const live = (raw: string) => window.dispatchEvent(new CustomEvent(LIVE_EVENT, { detail: raw }))
// What the realtime layer raises when a connection's subscriptions are answered (components/mqtt/RealtimeEngine onSubscribed).
const resubscribed = () => window.dispatchEvent(new Event("onecamp:resubscribed"))
/** A store with your sidebar's channels (ids; those in left you left) and the connection's catch-ups so far (0: not live yet). */
const storeOf = (ids: string[], live: () => number, left: string[] = []) => ({
  getState: () =>
    ({
      users: { userSidebar: { userChannels: [...ids, ...left].map((ch_uuid) => ({ ch_uuid, unread_post_count: 0, ch_posts: [], ch_is_member: !left.includes(ch_uuid) })), userChats: [] } },
      messageResync: { catchUpNonce: live() },
    }) as never,
})
const take = (config: Config) => (TAKE_HELD.adapter as unknown as (c: Config) => Promise<{ data: { url: string; asked?: Config } }>)(config)

// The dates this file writes are read against one today (app/testClock.test.ts).
pinTestClock()

beforeEach(() => {
  get.mockClear()
  cached.clear()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, "connection")
})

describe("what a conversation's open reads first", () => {
  it("is its own read and its latest page, for a channel, a DM and a group, while the read-ahead header is sent", () => {
    expect(READ_AHEAD).toEqual({ "X-Read-Ahead": "1" })
    expect(opensWith("/app/channel/c1")).toEqual(["/ch/channelBasicInfo/c1", latestOf("c1")])
    expect(opensWith("/app/chat/u2")).toEqual(["/user/profile/u2", adapterOf({ kind: "dm", id: "", other: "u2" }).latestKey({ kind: "dm", id: "", other: "u2" })])
    expect(opensWith("/app/chat/group/g3")).toEqual(["/groupChat/getDmParticipants/g3", adapterOf({ kind: "group", id: "g3" }).latestKey({ kind: "group", id: "g3" })])
  })
  it("leaves out a DM's and a group's latest page without the header: reading it marks it seen", () => {
    expect(opensWith("/app/channel/c1", null)).toEqual(["/ch/channelBasicInfo/c1", latestOf("c1")])
    expect(opensWith("/app/chat/u2", null)).toEqual(["/user/profile/u2"])
    expect(opensWith("/app/chat/group/g3", null)).toEqual(["/groupChat/getDmParticipants/g3"])
  })
  it("is nothing for a thread, a recording or any other place", () => {
    expect(opensWith("/app/channel/c1/p9")).toEqual([])
    expect(opensWith("/app/chat/u2/recording")).toEqual([])
    expect(opensWith("/app/doc/d1")).toEqual([])
  })
})

describe("the conversations likely next", () => {
  const sidebar = {
    userChannels: [
      { ch_uuid: "a", unread_post_count: 0, ch_posts: [] },
      { ch_uuid: "b", unread_post_count: 0, ch_posts: [{ post_created_at: "2026-12-07T09:00:00Z" }] },
      { ch_uuid: "c", unread_post_count: 3, ch_posts: [] },
      { ch_uuid: "left", unread_post_count: 5, ch_is_member: false, ch_posts: [] },
      { ch_uuid: "archived", unread_post_count: 5, ch_deleted_at: "2026-12-01T10:00:00Z", ch_posts: [] },
      { ch_uuid: "live", unread_post_count: 0, ch_deleted_at: "0001-01-01T00:00:00Z", ch_posts: [] },
    ],
    userChats: [
      { dm_grouping_id: "me x", dm_unread: 0, dm_participants: [person("me"), person("x")], dm_chats: [{ chat_created_at: "2026-12-07T10:00:00Z" }] },
      { dm_grouping_id: "me out", dm_unread: 2, dm_participants: [person("me"), person("out", { is_external: true })], dm_chats: [] },
      { dm_grouping_id: "g", dm_unread: 0, dm_participants: [person("me"), person("y"), person("z")], dm_chats: [] },
    ],
  } as never
  it("are the unread first, then by their latest message, then in the sidebar's order", () => {
    expect(likelyNext(sidebar, "me").map((c) => c.path)).toEqual(["/app/channel/c", "/app/chat/x", "/app/channel/b", "/app/channel/a", "/app/channel/live", "/app/chat/group/g"])
  })
  it("are never a channel you left, an archived one, or a DM with only an outside person", () => {
    const paths = likelyNext(sidebar, "me").map((c) => c.path)
    expect(paths).not.toContain("/app/channel/left")
    expect(paths).not.toContain("/app/channel/archived")
    expect(paths).not.toContain("/app/chat/out")
  })
})

describe("reading a conversation ahead", () => {
  it("asks each read not in the cache once, in the background, with the read-ahead header", async () => {
    cached.set("/ch/channelBasicInfo/c7", { channel_info: {} })
    expect(warmConversation("/app/channel/c7", HOVER_MS)).toBe(true)
    expect(warmConversation("/app/channel/c7", HOVER_MS)).toBe(false)
    await Promise.resolve()
    expect(get.mock.calls.map(([url]) => url)).toEqual([latestOf("c7")])
    expect(get.mock.calls[0][1]).toMatchObject({ suppressErrorToast: true, silent: true, headers: { "X-Read-Ahead": "1" } })
  })
  it("sends the header on a DM's latest page, the read that would otherwise mark it seen", async () => {
    warmConversation("/app/chat/u5")
    await Promise.resolve()
    expect(get.mock.calls.map(([url, config]) => [url, config?.headers?.["X-Read-Ahead"]])).toEqual([
      ["/user/profile/u5", "1"],
      ["/dm/latestChat/u5", "1"],
    ])
  })
  it("asks nothing on a data saver or a 2G link", () => {
    Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true })
    expect(slowLink()).toBe(true)
    expect(warmConversation("/app/channel/c8")).toBe(false)
    Object.defineProperty(navigator, "connection", { value: { effectiveType: "2g" }, configurable: true })
    expect(warmConversation("/app/channel/c8")).toBe(false)
    expect(holdingAhead(latestOf("c8"))).toBe(false)
  })
  it("lets it go after its life at most: a pointer's few seconds, an idle read's minute", () => {
    vi.useRealTimers() // the pinned date goes first: vitest refuses fake timers over it
    vi.useFakeTimers({ now: TEST_TODAY })
    warmConversation("/app/chat/u9", HOVER_MS)
    warmConversation("/app/channel/c9")
    vi.advanceTimersByTime(HOVER_MS + 1)
    expect(holdingAhead("/user/profile/u9")).toBe(false)
    expect(holdingAhead(latestOf("c9"))).toBe(true)
    vi.advanceTimersByTime(WARM_MS)
    expect(holdingAhead(latestOf("c9"))).toBe(false)
  })
})

describe("letting go as soon as it may be stale", () => {
  it("is the conversation's live change, and only its own", () => {
    warmConversation("/app/channel/c12")
    warmConversation("/app/channel/c13")
    live(JSON.stringify({ type: 0, data: { post_channel_uuid: "c12", post_text: "new" } }))
    expect(holdingAhead(latestOf("c12"))).toBe(false)
    expect(holdingAhead("/ch/channelBasicInfo/c12")).toBe(false)
    expect(holdingAhead(latestOf("c13"))).toBe(true)
  })
  it("is a write of yours that names it, never a read; one whose body can't be read lets go of all", () => {
    warmConversation("/app/channel/c14")
    warmConversation("/app/channel/c15")
    const read = { url: "/ch/channelBasicInfo/c14", method: "get" }
    expect(watchWrites!(read)).toBe(read)
    expect(holdingAhead(latestOf("c14"))).toBe(true)
    const write = { url: "/po/createPost", method: "post", data: { post_channel_uuid: "c14" } }
    expect(watchWrites!(write)).toBe(write)
    expect(holdingAhead(latestOf("c14"))).toBe(false)
    expect(holdingAhead(latestOf("c15"))).toBe(true)
    watchWrites!({ url: "/upload", method: "post", data: new FormData() })
    expect(holdingAhead(latestOf("c15"))).toBe(false)
  })
  it("is never a write naming the conversation on screen: its open is taking it (a channel's seen mark on entering)", async () => {
    warmConversation("/app/channel/c18")
    warmConversation("/app/channel/c19")
    const was = window.location.pathname
    window.history.pushState(null, "", "/app/channel/c18")
    try {
      watchWrites!({ url: "/ch/markSeen/c18", method: "post" })
      watchWrites!({ url: "/upload", method: "post", data: new FormData() })
      expect(holdingAhead(latestOf("c18"))).toBe(true)
      expect(holdingAhead(latestOf("c19"))).toBe(false)
      // The open's own read takes the answer read ahead: the latest page is asked once, ahead, not again.
      expect((await take({ url: latestOf("c18"), method: "get" })).data.url).toBe(latestOf("c18"))
      expect(get.mock.calls.filter(([url]) => url === latestOf("c18"))).toHaveLength(1)
    } finally {
      window.history.pushState(null, "", was)
    }
  })
  it("is the tab hidden", () => {
    warmConversation("/app/channel/c16")
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true })
    document.dispatchEvent(new Event("visibilitychange"))
    Reflect.deleteProperty(document, "visibilityState")
    expect(holdingAhead(latestOf("c16"))).toBe(false)
  })
  it("is sign-out: every hold goes", async () => {
    warmConversation("/app/channel/c21")
    warmConversation("/app/chat/u22")
    await endSession()
    expect(holdingAhead(latestOf("c21"))).toBe(false)
    expect(holdingAhead("/user/profile/u22")).toBe(false)
  })
  it("is the connection back: what was said while it was down reached no one, so every hold goes", () => {
    warmConversation("/app/channel/c23")
    warmConversation("/app/chat/group/g24")
    resubscribed()
    expect(holdingAhead(latestOf("c23"))).toBe(false)
    expect(holdingAhead("/groupChat/getDmParticipants/g24")).toBe(false)
  })
  it("so a message posted between the read and the open shows on the open: the open asks the server", async () => {
    warmConversation("/app/channel/c17")
    live(JSON.stringify({ type: 0, data: { post_channel_uuid: "c17", post_text: "posted meanwhile" } }))
    // The list's read takes nothing ahead: it goes to the server, which has the new message.
    expect(takeAheadOf(latestOf("c17"))).toBeUndefined()
  })
})

describe("the open taking what was read ahead", () => {
  it("is a plain GET of exactly that address, once", async () => {
    warmConversation("/app/channel/c10")
    expect(takeAheadOf(latestOf("c10"))).toBe(TAKE_HELD)
    expect((await take({ url: latestOf("c10"), method: "get" })).data.url).toBe(latestOf("c10"))
    expect(holdingAhead(latestOf("c10"))).toBe(false)
    expect(get).toHaveBeenCalledTimes(2)
  })
  it("never a GET with other params, nor a write", async () => {
    warmConversation("/app/channel/c11")
    // Not the held answer: the network (the instance's own adapter).
    const network = vi.fn(() => Promise.resolve({ data: "network" }))
    const { default: instance } = await import("@/lib/axiosInstance")
    const defaults = instance.defaults as { adapter?: unknown }
    defaults.adapter = network
    await take({ url: latestOf("c11"), method: "get", params: { before: 1 } })
    await take({ url: latestOf("c11"), method: "post", data: "{}" })
    delete defaults.adapter
    expect(network).toHaveBeenCalledTimes(2)
    expect(holdingAhead(latestOf("c11"))).toBe(true)
  })
  it("leaves the answer a view asks for as it opens to TAKE_AHEAD, as before", () => {
    const drop = readAhead("/po/latestPosts/c20")
    expect(takeAheadOf("/po/latestPosts/c20")).toBe(TAKE_AHEAD)
    drop()
    expect(takeAheadOf("/po/latestPosts/c20")).toBeUndefined()
  })
})

describe("what is read while a conversation is open", () => {
  // From nothing held: the earlier cases' holds (a minute's life) count toward WARM_MOST.
  beforeEach(() => endSession())
  const linkTo = (href: string) => document.body.appendChild(Object.assign(document.createElement("a"), { href }))
  const notice = (a: Element) => {
    a.dispatchEvent(new Event("pointerover", { bubbles: true }))
    vi.advanceTimersByTime(REST_MS + 1)
    a.dispatchEvent(new Event("pointerdown", { bubbles: true }))
    a.dispatchEvent(new FocusEvent("focusin", { bubbles: true }))
  }
  it("on the pointer's notice (rest, press, focus), only a conversation of your readable sidebar: never one you left, nor one outside it", () => {
    vi.useRealTimers() // the pinned date goes first: vitest refuses fake timers over it
    vi.useFakeTimers({ now: TEST_TODAY })
    const stop = startWarmNext(warmDeps, storeOf(["h1"], () => 1, ["h2"]), null, "channel", "h0", "me", false)
    const links = ["/app/channel/h2", "/app/channel/h3", "/app/channel/h1"].map(linkTo)
    try {
      notice(links[0])
      notice(links[1])
      expect(holdingAhead(latestOf("h2")), "a channel you left").toBe(false)
      expect(holdingAhead(latestOf("h3")), "a channel outside your sidebar").toBe(false)
      expect(get).not.toHaveBeenCalled()
      notice(links[2])
      expect(holdingAhead(latestOf("h1")), "your sidebar's own").toBe(true)
    } finally {
      stop()
      links.forEach((a) => a.remove())
    }
  })
  it("at idle, the likeliest others once the connection is live: its first subscriptions let go of what was read before", () => {
    vi.useRealTimers() // the pinned date goes first: vitest refuses fake timers over it
    vi.useFakeTimers({ now: TEST_TODAY })
    vi.stubGlobal("requestIdleCallback", (f: () => void) => (f(), 1))
    vi.stubGlobal("cancelIdleCallback", () => {})
    let live = 0
    const store = storeOf(["i0", "i1", "i2"], () => live)
    // Not live yet: nothing is read, and a conversation closed meanwhile reads nothing when it is.
    startWarmNext(warmDeps, store, null, "channel", "i0", "me", true)()
    expect(holdingAhead(latestOf("i1"))).toBe(false)
    const stop = startWarmNext(warmDeps, store, null, "channel", "i0", "me", true)
    expect(holdingAhead(latestOf("i1"))).toBe(false)
    live = 1
    resubscribed()
    expect([latestOf("i0"), latestOf("i1"), latestOf("i2")].map((key) => holdingAhead(key)), "the others, not the open one").toEqual([false, true, true])
    stop()
    // Live already: read at once.
    resubscribed()
    expect(holdingAhead(latestOf("i1"))).toBe(false)
    startWarmNext(warmDeps, store, null, "channel", "i0", "me", true)()
    expect(holdingAhead(latestOf("i1"))).toBe(true)
  })
})
