import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { openUI } from "@/store/slice/uiSlice"

/**
 * The Inbox's Threads tab (chat P2): fourth of Priority, All, Mentions,
 * Threads and Agents, a plain count of the threads with replies you haven't
 * read, ?tab=threads, key 4, and Mark all read reading every thread you
 * follow. Its list loads the first time the tab opens.
 */

const FEED = [
  {
    activity_type: "MENTION",
    time: new Date().toISOString(),
    priority: "high",
    actor_kind: "person",
    mention: { mention_created_at: new Date().toISOString(), mention_post: { post_uuid: "p-9", post_text: "Can you check?", post_channel: { ch_uuid: "c-9", ch_name: "ops" }, post_by: { user_uuid: "u-jonas", user_full_name: "Jonas Weber" } } },
  },
]
const THREADS = [
  {
    root: "p-1",
    conversation: { kind: "channel", id: "c-1" },
    place: { name: "engineering" },
    message: { html: "<p>Rollback plan</p>", by: { user_uuid: "u-jonas", user_full_name: "Jonas Weber" } },
    replies: 4,
    new: 2,
    latest: [],
    unread: true,
    follow: "auto",
  },
]

const { search, post, keys, answers, asked } = vi.hoisted(() => ({ search: { current: "tab=threads" }, post: vi.fn(), keys: new Set<string>(), answers: new Map<string, unknown>(), asked: [] as { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }[] }))
// The app's confirm, opened through the UI slice (openUI's confirmAlert, its type written out in
// components/activity/activityListTabs): what it asks is recorded, and each action it sends.
type Sent = { type?: string; payload?: { key?: string; data?: unknown } }
const { ask, sent } = vi.hoisted(() => {
  const sent: Sent[] = []
  return {
    sent,
    ask: (a: Sent) => {
      sent.push(a)
      if (a?.type === "ui/openUI" && a.payload?.key === "confirmAlert") asked.push(a.payload.data as (typeof asked)[number])
    },
  }
})
vi.mock("@/hooks/useFetch", () => ({
  // One answer per key, the same object each render, as SWR's cache gives.
  useFetch: (key: string) => {
    keys.add(key)
    if (!answers.has(key)) {
      const data =
        key === "/chat-threads/unread" ? { data: { unread: 2 } } :
        key === "/chat-threads" ? { data: { threads: THREADS, unread: 1 } } :
        key ? { data: { activities: FEED, has_more: false } } : undefined
      answers.set(key, { data, isLoading: false, isError: undefined, mutate: () => {} })
    }
    return answers.get(key)
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-sam" } } }),
}))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { put: vi.fn(async () => ({ data: {} })), get: vi.fn(), post } }))
vi.mock("@/lib/swrMutate", () => ({ appMutate: vi.fn(), patchCached: vi.fn() }))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => true,
  useFeature: () => false,
}))
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/inbox",
  useRouter: () => ({ replace: () => {}, push: () => {} }),
  useSearchParams: () => new URLSearchParams(search.current),
}))
vi.mock("react-redux", () => ({
  useDispatch: () => ask,
  useSelector: (pick: (s: unknown) => unknown) => pick({ rightPanel: { rightPanelState: { isOpen: false, data: {} } } }),
}))
vi.mock("@/hooks/usePhone", () => ({ usePhone: () => false }))
vi.mock("@/components/navigationBar/tablet/useShellBand", () => ({ usePanelPlacement: () => "beside", useShellBand: () => "desktop" }))
vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))
vi.mock("@/lib/activity/inboxRecount", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/activity/inboxRecount")>()), recountInbox: () => {} }))
vi.mock("@/services/activityService", () => ({ markActivitySeen: async () => 0 }))
vi.mock("@/components/ai/InboxNudges", () => ({ default: () => null }))
vi.mock("@/components/ai/MyAIActivityCard", () => ({ default: () => <p>The agents record</p> }))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/components/list/virtualInfiniteScroll", () => ({
  VirtualInfiniteScroll: <T,>({ items, renderItem, keyExtractor }: { items: T[]; renderItem: (item: T, i: number) => ReactNode; keyExtractor?: (item: T, i: number) => string | number }) => (
    <div>
      {items.map((item, i) => (
        <div key={keyExtractor ? keyExtractor(item, i) : i}>{renderItem(item, i)}</div>
      ))}
    </div>
  ),
}))

import { ActivityListTabs } from "@/components/activity/activityListTabs"

beforeEach(() => {
  search.current = "tab=threads"
  post.mockReset()
  post.mockResolvedValue({ data: { data: { read: 1 } } })
  keys.clear()
  answers.clear()
  localStorage.clear()
  asked.length = 0
  sent.length = 0
})
afterEach(cleanup)

describe("the Threads tab", () => {
  it("is fourth, with a plain count, before Agents", () => {
    render(<ActivityListTabs />)
    const tabs = screen.getAllByRole("tab")
    expect(tabs.map((t) => t.querySelector("[data-label]")?.textContent)).toEqual(["Priority", "All", "Mentions", "Threads", "Agents"])
    const threads = tabs[3]
    expect(threads.textContent).toContain("2")
    // A plain count, as All's: the brand badge is a mention's.
    expect(threads.querySelector("[data-tab-badge]")).toBeNull()
  })

  it("opens from ?tab=threads, and lists the threads you follow", async () => {
    render(<ActivityListTabs />)
    expect(screen.getAllByRole("tab")[3].getAttribute("aria-selected")).toBe("true")
    expect(await screen.findByRole("link", { name: /^Jonas Weber in #engineering\. 4 replies, 2 new$/ })).toBeTruthy()
  })

  it("is key 4 from any tab", async () => {
    search.current = "tab=all"
    render(<ActivityListTabs />)
    expect(screen.getAllByRole("tab")[1].getAttribute("aria-selected")).toBe("true")
    expect(keys.has("/chat-threads"), "the list isn't read until the tab opens").toBe(false)
    await act(async () => {
      fireEvent.keyDown(document.body, { key: "4" })
    })
    expect(screen.getAllByRole("tab")[3].getAttribute("aria-selected")).toBe("true")
    expect(await screen.findByRole("link", { name: /^Jonas Weber in #engineering/ })).toBeTruthy()
  })

  // UX review A20: one tap read every thread. A thread is marked unread only
  // at its latest reply, one at a time, so no Undo could put back what was new:
  // it asks first, saying how many and for whom.
  it("asks, then marks every thread you follow read", async () => {
    render(<ActivityListTabs />)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mark all read" }))
    })
    expect(post).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Mark all 2 threads read?", confirmText: "Mark all read" })
    expect(asked[0].description).toContain("for you on every device")
    // The list writes openUI's action out by hand (no import of the slice's export): it must stay the
    // slice's, its type and its payload's shape both (dispatch takes any action, so tsc can't see it).
    const action = sent.find((a) => a.type === "ui/openUI")!
    expect(action).toEqual(openUI({ key: "confirmAlert", data: action.payload!.data as never }))
    await act(async () => void asked[0].onConfirm())
    await vi.waitFor(() => expect(post).toHaveBeenCalledWith("/chat-threads/read-all", {}, { suppressErrorToast: true }))
  })
})
