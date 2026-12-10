import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, within } from "@testing-library/react"
import { forwardRef, type ComponentProps, type ReactNode } from "react"

/**
 * Opening the Inbox draws each row once (fluid-02).
 *
 * The list drew again for every change around it while it opened: the read
 * marks loaded from storage, the rows the badge counted kept, the unread keys
 * handed up, the address's tab written. A row is a card of some seventy
 * components (its avatar, its tools, Save for later's menu), and every drawn
 * row was drawn each time: 3,500 renders to open the Inbox on a phone, 4,300
 * on a computer at 4x. Now a row draws again only when its own item, fold or
 * marks change. Each row's HubRow is counted, by its feed key.
 */

const drawn = vi.hoisted(() => ({ keys: [] as string[] }))
vi.mock("@/components/ui/hubRow", async (orig) => {
  const real = await orig<typeof import("@/components/ui/hubRow")>()
  const HubRow = forwardRef<HTMLElement, ComponentProps<typeof real.HubRow>>(function CountedRow(props, ref) {
    const key = (props as Record<string, unknown>)["data-feed-key"]
    if (typeof key === "string") drawn.keys.push(key)
    return <real.HubRow ref={ref} {...props} />
  })
  return { ...real, HubRow }
})

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const JONAS = { user_uuid: "u-jonas", user_full_name: "Jonas Weber", user_name: "Jonas Weber" }
const MAYA = { user_uuid: "u-maya", user_full_name: "Maya Chen", user_name: "Maya Chen" }
const mention = (n: number, by = JONAS) => ({
  activity_type: "MENTION",
  time: ago(5 + n),
  priority: "normal",
  unread: true,
  actor_kind: "person",
  mention: {
    mention_uuid: `m-${n}`,
    mention_created_at: ago(5 + n),
    mention_post: { post_uuid: `p-${n}`, post_text: `Can you check step ${n}?`, post_channel: { ch_uuid: "c-1", ch_name: "engineering" }, post_by: by },
  },
})
const FEED = [
  mention(1),
  mention(2, MAYA),
  {
    activity_type: "COMMENT",
    time: ago(30),
    priority: "normal",
    unread: true,
    actor_kind: "person",
    comment: { comment_uuid: "k-1", comment_created_at: ago(30), comment_text: "Pilot moved to Thursday", comment_by: MAYA, comment_task: { task_uuid: "t-1", task_name: "Customer onboarding" } },
  },
  mention(4),
]

// One answer, as SWR keeps one, for the list's page and the tabs' counts.
const { answer } = vi.hoisted(() => ({ answer: { current: undefined as unknown } }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => (answer.current ??= { data: { data: { activities: FEED, has_more: false }, msg: "ok" }, isLoading: false, isError: undefined, mutate: () => {} }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-sam" } } }),
}))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => false,
  useFeature: () => false,
}))
// Next hands every render the same router, and react-redux the store's own
// dispatch: a fresh function per render here made the pane's open (a
// useCallback over dispatch) new each time, and every memoised row with it.
const { router } = vi.hoisted(() => ({ router: { replace: () => {}, push: () => {} } }))
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/inbox",
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("tab=all"),
}))
const { store } = vi.hoisted(() => ({ store: { panel: { isOpen: false, data: {} } as { isOpen: boolean; data: Record<string, string> }, dispatch: () => {} } }))
vi.mock("react-redux", () => ({
  useDispatch: () => store.dispatch,
  useSelector: (pick: (s: unknown) => unknown) => pick({ rightPanel: { rightPanelState: store.panel } }),
}))
vi.mock("@/hooks/usePhone", () => ({ usePhone: () => false }))
vi.mock("@/components/navigationBar/tablet/useShellBand", () => ({ usePanelPlacement: () => "beside", useShellBand: () => "desktop" }))
vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))
vi.mock("@/lib/activity/inboxRecount", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/activity/inboxRecount")>()), recountInbox: () => {} }))
vi.mock("@/services/activityService", () => ({ markActivitySeen: async () => 0 }))
vi.mock("@/components/ai/InboxNudges", () => ({ default: () => null }))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
// jsdom lays nothing out, so the virtual list would draw no rows: every row here,
// each through the list's renderer whenever the list draws.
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

const countBy = (keys: string[]) => keys.reduce<Record<string, number>>((n, k) => ({ ...n, [k]: (n[k] ?? 0) + 1 }), {})

beforeEach(() => {
  drawn.keys = []
  store.panel = { isOpen: false, data: {} }
  localStorage.clear()
})
afterEach(cleanup)

describe("opening the Inbox draws each row once", () => {
  it("draws every row once while the Inbox settles around it", async () => {
    render(<ActivityListTabs />)
    // The read marks from storage, the counted rows, the unread keys handed up.
    await act(async () => {})
    const rows = document.querySelectorAll("[data-feed-row]")
    expect(rows.length).toBe(FEED.length)
    const counts = countBy(drawn.keys)
    expect(Object.keys(counts)).toHaveLength(FEED.length)
    expect(Object.values(counts), JSON.stringify(counts)).toEqual(FEED.map(() => 1))
  })

  it("a row marked read draws that row again, and no other", async () => {
    render(<ActivityListTabs />)
    await act(async () => {})
    const first = document.querySelector<HTMLElement>("[data-feed-row]")!
    const key = first.getAttribute("data-feed-key")!
    drawn.keys = []
    fireEvent.click(within(first).getByRole("button", { name: "Mark read" }))
    await act(async () => {})
    expect(within(first).getByRole("button", { name: "Mark unread" })).toBeTruthy()
    expect(countBy(drawn.keys)).toEqual({ [key]: 1 })
  })

  it("the reading pane opening draws only the row it shows", async () => {
    const { rerender } = render(<ActivityListTabs />)
    await act(async () => {})
    const shown = document.querySelector<HTMLElement>("[data-feed-row]")!
    drawn.keys = []
    store.panel = { isOpen: true, data: { channelUUID: "c-1", postUUID: "p-1" } }
    rerender(<ActivityListTabs />)
    await act(async () => {})
    expect(shown.getAttribute("data-selected")).toBe("true")
    expect(countBy(drawn.keys)).toEqual({ [shown.getAttribute("data-feed-key")!]: 1 })
  })
})
