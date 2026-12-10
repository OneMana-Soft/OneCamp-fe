import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen, waitFor } from "@testing-library/react"
import { configureStore } from "@reduxjs/toolkit"
import { Provider } from "react-redux"
import { SWRConfig } from "swr"

import { pinTestClock } from "@/lib/testing/testClock"
import type { UnifiedActivityItem } from "@/types/activity"

// N2, a snooze that comes back while the person is on another page (MAIN 19:0x 2 Dec): the layout's
// LaterDueHost says "Back in your Inbox" and recounts the badge at once; the Inbox's feed is the Inbox's
// own to ask, so when it opens it reads the feed afresh (not only the page cached from the last visit)
// and the row is there. SWR, the badge, LaterDueHost and the Inbox's tabs are the app's own; the server
// is the stub below.

pinTestClock()

const server = vi.hoisted(() => ({
  ids: [] as string[],
  unread: 0,
  /** Every read, in order: "feed:<ids>" or "unread:<count>". */
  log: [] as string[],
}))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
    default: {
      get: async (url: string) => {
        if (url.startsWith("/activity/unread")) {
          server.log.push(`unread:${server.unread}`)
          return { data: { msg: "ok", data: { count: server.unread } } }
        }
        if (!url.startsWith("/activity/unified")) return { data: { msg: "ok", data: {} } }
        server.log.push(`feed:${server.ids.join(",")}`)
        return { data: { msg: "ok", data: { has_more: false, activities: server.ids.map(row) } } }
      },
    },
  }),
)
vi.mock("@/services/activityService", () => ({ markActivitySeen: async () => server.unread }))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => false,
  useFeature: () => false,
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/inbox",
  useRouter: () => ({ push: () => {}, replace: () => {} }),
  useSearchParams: () => new URLSearchParams("tab=all"),
}))
vi.mock("@/components/ai/InboxNudges", () => ({ default: () => null }))
const toast = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
// The list reads the same first page through its own useFetch, as the app's does.
vi.mock("@/components/activity/activityFeedList", async () => {
  const { useFetch } = await import("@/hooks/useFetch")
  const { activityKey } = await import("@/lib/activity/feedPages")
  const { inboxFeedKey, INBOX_PAGE_SIZE } = await import("@/lib/activity/inboxFeedKey")
  return {
    ActivityFeedList: () => {
      const { data } = useFetch<{ data?: { activities?: UnifiedActivityItem[] } }>(inboxFeedKey("/activity/unified", INBOX_PAGE_SIZE))
      return (
        <ul>
          {(data?.data?.activities ?? []).map((a) => (
            <li key={activityKey(a)}>{a.mention?.mention_post?.post_uuid}</li>
          ))}
        </ul>
      )
    },
  }
})

function row(id: string): UnifiedActivityItem {
  const time = new Date(Date.UTC(2026, 10, 26, 9, id.length)).toISOString()
  return {
    key: `MENTION|id|${id}`,
    activity_type: "MENTION",
    time,
    priority: "normal",
    unread: true,
    mention: { mention_created_at: time, mention_post: { post_uuid: id, post_text: id } },
  } as unknown as UnifiedActivityItem
}

const { SWRMutateBridge } = await import("@/components/providers/SWRMutateBridge")
const { default: userSlice } = await import("@/store/slice/userSlice")
const { ActivityListTabs } = await import("@/components/activity/activityListTabs")
const { LaterDueHost, LATER_DUE_EVENT } = await import("@/components/later/LaterDueHost")
const { useInboxBadge } = await import("@/lib/activity/inboxBadge")

function Badge() {
  useInboxBadge()
  return null
}

/** The app's shell, which outlives the Inbox: one SWR cache, one store, and the layout's LaterDueHost and badge. */
function app() {
  const store = configureStore({ reducer: { users: userSlice.reducer } })
  const cache = new Map()
  // A snooze is minutes long: SWR's 2 s dedupe window is long past when it comes back.
  const view = (inbox: boolean) => (
    <SWRConfig value={{ provider: () => cache, dedupingInterval: 0 }}>
      <SWRMutateBridge />
      <Provider store={store}>
        <LaterDueHost />
        <Badge />
        {inbox ? <ActivityListTabs /> : <p>Home</p>}
      </Provider>
    </SWRConfig>
  )
  const ui = render(view(true))
  return {
    badge: () => store.getState().users.userSidebar.totalUnreadActivityCount,
    show: (inbox: boolean) => ui.rerender(view(inbox)),
  }
}

/** Any read still to come lands. */
const settle = (ms = 50) => act(() => new Promise<void>((r) => setTimeout(r, ms)))

afterEach(() => {
  cleanup()
  Object.assign(server, { ids: [], unread: 0, log: [] })
  toast.mockClear()
  window.localStorage.clear()
})

describe("a snooze coming back while the person is on another page", () => {
  it("says so and recounts the badge at once; the Inbox, opened, reads its feed afresh and the row is there", async () => {
    server.ids = ["older"]
    const { badge, show } = app()
    expect(await screen.findByText("older")).toBeTruthy()
    show(false)
    expect(screen.getByText("Home")).toBeTruthy()
    await settle()
    // The server has the snooze back, unread again.
    server.ids = ["rollback", "older"]
    server.unread = 1
    const before = server.log.length
    act(() => {
      window.dispatchEvent(
        new CustomEvent(LATER_DUE_EVENT, {
          detail: { id: "s-1", item_type: "inbox", item_id: "MENTION|id|rollback", keys: ["MENTION|id|rollback"], title: "rollback steps", link: "/app/inbox" },
        }),
      )
    })
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Back in your Inbox", description: "rollback steps" }))
    await waitFor(() => expect(badge()).toBe(1))
    await settle()
    // While the Inbox is closed, only the badge asks.
    expect(server.log.slice(before)).toEqual(["unread:1"])
    show(true)
    expect(await screen.findByText("rollback")).toBeTruthy()
    expect(server.log.slice(before)).toContain("feed:rollback,older")
  })
})
