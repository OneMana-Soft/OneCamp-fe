import { afterEach, describe, expect, it, vi } from "vitest"

/**
 * The Inbox's first page, read before the Inbox opens (fluid-02): the link's
 * intent (IntentLink) and the phone tab's touch call this, so the read goes
 * with the route's code instead of a round trip after the click.
 */

const server = vi.hoisted(() => ({ asked: [] as { url: string; config: unknown }[], answer: null as null | { resolve: (v: unknown) => void; reject: (e: unknown) => void } }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string, config: unknown) => {
      server.asked.push({ url, config })
      return new Promise((resolve, reject) => (server.answer = { resolve, reject }))
    },
  },
}))
const cache = vi.hoisted(() => ({ data: new Map<string, unknown>(), writes: [] as { key: string; opts: unknown }[] }))
vi.mock("@/lib/swrMutate", () => ({
  cachedData: (key: string) => cache.data.get(key),
  appMutate: (key: string, update: (current: unknown) => unknown, opts: unknown) => {
    cache.writes.push({ key, opts })
    cache.data.set(key, update(cache.data.get(key)))
    return Promise.resolve()
  },
}))

import { prefetchInboxPage } from "@/lib/activity/inboxPrefetch"
import { inboxFeedKey, INBOX_PAGE_SIZE } from "@/lib/activity/inboxFeedKey"
import { GetEndpointUrl } from "@/services/endPoints"
import { pinTestClock } from "@/lib/testing/testClock"

const KEY = inboxFeedKey(GetEndpointUrl.GetUnifiedActivity, INBOX_PAGE_SIZE)
const PAGE = { data: { activities: [{ activity_type: "MENTION", time: "2026-12-06T03:00:00Z" }], has_more: false }, msg: "ok" }
const settle = () => new Promise((r) => setTimeout(r, 0))

afterEach(async () => {
  server.answer?.reject(new Error("test over"))
  await settle()
  server.asked = []
  server.answer = null
  cache.data.clear()
  cache.writes = []
})

describe("the Inbox's first page, read ahead of the open", () => {
  // Its page carries a time: the clock it would be read by is set.
  pinTestClock()
  it("reads the key the Inbox reads, quietly, into its empty cache entry, without asking again", async () => {
    prefetchInboxPage()
    expect(server.asked).toEqual([{ url: KEY, config: { suppressErrorToast: true, silent: true } }])
    server.answer!.resolve({ data: PAGE })
    await settle()
    expect(cache.data.get(KEY)).toBe(PAGE)
    expect(cache.writes).toEqual([{ key: KEY, opts: { revalidate: false } }])
  })

  it("keeps an answer already there: the page got there first", async () => {
    prefetchInboxPage()
    const mine = { data: { activities: [], has_more: false } }
    cache.data.set(KEY, mine)
    server.answer!.resolve({ data: PAGE })
    await settle()
    expect(cache.data.get(KEY)).toBe(mine)
  })

  it("asks nothing when the Inbox's page is cached (an earlier visit's, read again when it opens)", () => {
    cache.data.set(KEY, PAGE)
    prefetchInboxPage()
    expect(server.asked).toEqual([])
  })

  it("keeps one read out at a time, and reads again on a later intent after a failure", async () => {
    prefetchInboxPage()
    prefetchInboxPage()
    expect(server.asked).toHaveLength(1)
    server.answer!.reject(new Error("offline"))
    await settle()
    expect(cache.data.has(KEY)).toBe(false)
    prefetchInboxPage()
    expect(server.asked).toHaveLength(2)
  })
})
