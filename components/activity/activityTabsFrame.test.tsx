import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * /app/activity's tabs share one frame and one row.
 *
 * The owner found every tab laid out differently: the AI tab was the settings
 * page's card, Mentions had no toolbar row and read a different payload (and
 * read it wrongly, so it was always empty), and the empty and error states
 * centred their column on some tabs and not others. These tests render the
 * real tabs and hold them to one frame.
 */

type Mode = "data" | "empty" | "error" | "loading"
let mode: Mode = "data"
let search = ""

const mention = {
  activity_type: "MENTION",
  time: "2026-10-10T06:49:13Z",
  priority: "high",
  unread: true,
  actor_kind: "person",
  mention: {
    mention_created_at: "2026-10-10T06:49:13.580166492Z",
    mention_post: {
      post_uuid: "p1",
      post_text: "Can you check the rollback steps?",
      post_channel: { ch_uuid: "c1", ch_name: "engineering" },
      post_by: { user_uuid: "u-jonas", user_full_name: "Jonas Weber", user_name: "jonas" },
    },
  },
}
const comment = {
  activity_type: "COMMENT",
  time: "2026-10-10T05:00:00Z",
  priority: "normal",
  unread: true,
  actor_kind: "person",
  comment: {
    comment_created_at: "2026-10-10T05:00:00.100Z",
    comment_text: "Looks good to me",
    comment_by: { user_uuid: "u-maya", user_full_name: "Maya Chen" },
    comment_post: { post_uuid: "p2", post_channel: { ch_uuid: "c1" } },
  },
}
const refusal = {
  kind: "audit",
  title: "agent.drill.refused",
  actor: "visitor@demo.onemana.dev",
  summary: "Drill: post in #drill-finance refused (you are not a member of this channel)",
  status: "refused",
  source: "agent",
  at: "2026-10-10T06:00:00Z",
  seq: 46,
  prev_hash: "d94363b0aaaaaaaaaaaaaaaa3fa89917",
  entry_hash: "91582c2abbbbbbbbbbbbbbbbd15dfa87",
  initiator: "person",
}

// One answer per request and mode, as SWR gives: a new object each render
// would be a new answer each render to the lists' effects.
const answers = new Map<string, unknown>()
const mutate = vi.fn()
// The Threads tab's own count (lib/conversation/threadsKey), when a case sets one: its Mark all read shows only with one.
let threadsUnread: number | undefined
// The Inbox feed's rows, when a case sets them: each `answer` is one answer from the server, so a new one is a refetch.
let feed: { rows: unknown[]; answer: number } | undefined
function answerFor(url: string) {
  if (threadsUnread !== undefined && url === "/chat-threads/unread") url = `${url}#${threadsUnread}`
  if (feed && url.startsWith("/activity/unified")) url = `${url}#feed${feed.answer}`
  const key = `${mode}|${url}`
  if (!answers.has(key) && url.startsWith("/chat-threads/unread#")) answers.set(key, { data: { data: { unread: threadsUnread } }, mutate })
  if (!answers.has(key) && feed && url.includes("#feed")) answers.set(key, { data: { data: { activities: feed.rows, has_more: false }, msg: "ok" }, mutate })
  if (!answers.has(key)) {
    const ai = url.startsWith("/ai/activity")
    const mentions = url.startsWith("/activity/mentions")
    let data: unknown
    if (mode === "data" || mode === "empty") {
      const empty = mode === "empty"
      data = ai
        ? { data: empty ? [] : [refusal] }
        : mentions
          ? // The server's own shape for the old endpoint: the list is under `data`.
            { data: { mentions: empty ? [] : [mention.mention], has_more: false }, msg: "ok" }
          : { data: { activities: empty ? [] : [mention, comment], has_more: false }, msg: "ok" }
    }
    answers.set(key, {
      data,
      isLoading: mode === "loading",
      isError: mode === "error" ? new Error("500") : undefined,
      mutate,
    })
  }
  return answers.get(key)
}

vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => answerFor(url),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/hooks/useClientConfig", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useClientConfig")>()),
  useAIAvailable: () => true,
  useFeature: () => true,
}))
vi.mock("@/services/governanceDrillService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/governanceDrillService")>()),
  getMyDrillStatus: vi.fn(async () => undefined),
}))
const replace = vi.fn()
vi.mock("next/navigation", () => ({
  usePathname: () => "/app/inbox",
  useRouter: () => ({ replace }),
  useSearchParams: () => new URLSearchParams(search),
}))
// The Inbox reads the right panel (the reading pane): closed here.
vi.mock("react-redux", () => ({ useDispatch: () => () => {}, useSelector: () => undefined }))
vi.mock("@/lib/activity/inboxRecount", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/activity/inboxRecount")>()), recountInbox: () => {} }))
vi.mock("@/services/activityService", () => ({ markActivitySeen: async () => 0 }))
vi.mock("@/components/ai/InboxNudges", () => ({ default: () => null }))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
// A snooze draws Remind me's real picker (reminderPicker's InboxSnoozePicker), as inboxSnooze.test does: its dialog
// and its moment field are stand-ins (Pick is a moment chosen), and Later's save is the case's to answer.
const later = vi.hoisted(() => ({ save: vi.fn() }))
vi.mock("@/hooks/useLater", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useLater")>()),
  useLaterList: () => ({ data: undefined }),
  useLaterActions: () => ({ save: later.save, remind: vi.fn(), remove: vi.fn(), done: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({ title, footer, children }: { title: string; footer?: ReactNode; children?: ReactNode }) => (
    <div role="dialog" aria-label={title}>
      {children}
      {footer}
    </div>
  ),
}))
vi.mock("@/components/ui/when-field", () => ({
  WhenField: ({ onPick }: { onPick: (at: Date) => void }) => (
    <button type="button" onClick={() => onPick(new Date(Date.now() + 2 * 86_400_000))}>
      Pick
    </button>
  ),
}))
// jsdom lays nothing out, so the virtual list would draw no rows: every row here.
vi.mock("@/components/list/virtualInfiniteScroll", () => ({
  VirtualInfiniteScroll: <T,>({ items, renderItem, keyExtractor }: { items: T[]; renderItem: (item: T, i: number) => ReactNode; keyExtractor?: (item: T, i: number) => string | number }) => (
    <div data-testid="rows">
      {items.map((item, i) => (
        <div key={keyExtractor ? keyExtractor(item, i) : i}>{renderItem(item, i)}</div>
      ))}
    </div>
  ),
}))

import { ActivityListTabs } from "@/components/activity/activityListTabs"
import { FEED_SKELETON_ROWS } from "@/components/activity/activityFeedFrame"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

afterEach(() => {
  cleanup()
  mode = "data"
  search = ""
  feed = undefined
})

const TABS = ["priority", "all", "mentions", "ai"] as const

function renderTab(tab: (typeof TABS)[number]) {
  search = `tab=${tab}`
  return render(<ActivityListTabs />)
}

/**
 * A tab, once it has drawn: the AI tab's record is a chunk of its own (app/firstLoad.test.ts, the Inbox).
 * Its first import takes about a second here, alone, and more under load, past waitFor's one-second
 * default: it may take five.
 */
async function renderedTab(tab: (typeof TABS)[number]) {
  const out = renderTab(tab)
  await waitFor(() => expect(out.container.querySelector("[data-feed-frame]")).toBeTruthy(), { timeout: 5000 })
  return out
}

/** The frame a tab drew, and the parts of it every tab must have. */
function frameOf(container: HTMLElement) {
  const frames = container.querySelectorAll("[data-feed-frame]")
  expect(frames, "one feed frame").toHaveLength(1)
  const frame = frames[0] as HTMLElement
  return {
    frame,
    toolbar: frame.querySelector(":scope > [data-feed-toolbar]") as HTMLElement | null,
    body: frame.querySelector(":scope > [data-feed-body]") as HTMLElement | null,
  }
}

describe("every Activity tab", () => {
  it.each(TABS)("%s draws in the shared frame, with its toolbar row", async (tab) => {
    const { container } = await renderedTab(tab)
    const { frame, toolbar, body } = frameOf(container)
    // The list's column: bounded, starting at the panel's edge, never centred.
    // The hub's column (A1): 760px at most, start-aligned, never centred.
    expect(frame.className).toContain("max-w-[760px]")
    expect(frame.className).not.toContain("mx-auto")
    expect(toolbar, "a toolbar row on every tab").toBeTruthy()
    expect(toolbar!.className).toContain("h-11")
    expect(body).toBeTruthy()
    // No card in a tab: the AI tab was the settings page's card, with a title of its own.
    expect(screen.queryByText("What the AI did for you")).toBeNull()
    expect(container.querySelector(".rounded-lg.border.bg-card")).toBeNull()
  })

  it("draws the same frame and toolbar on all four", async () => {
    const seen: string[] = []
    for (const tab of TABS) {
      const { container, unmount } = await renderedTab(tab)
      const { frame, toolbar } = frameOf(container)
      seen.push(`${frame.className}|${toolbar!.className}`)
      unmount()
    }
    expect(new Set(seen).size).toBe(1)
  })

  it.each(TABS)("%s draws its rows with the feed's one row", async (tab) => {
    const { container } = await renderedTab(tab)
    await waitFor(() => expect(container.querySelector("[data-feed-body] [data-feed-row]")).toBeTruthy())
    const row = container.querySelector("[data-feed-body] [data-feed-row]") as HTMLElement
    expect(row, "a row").toBeTruthy()
    // The feed HubRow, led by a 32px mark with its kind badge.
    expect(row.getAttribute("data-density")).toBe("feed")
    expect(row.querySelector(".hub-row-lead [data-kind-badge]")).toBeTruthy()
  })

  // The page moved to /app/inbox and the address stopped following the tabs:
  // a reload, Back or a copied link opened All whatever tab you were on.
  it("keeps the tab in the address on the Inbox's own path", async () => {
    const { INBOX_PATH } = await import("@/components/activity/activityListTabs")
    expect(INBOX_PATH).toBe("/app/inbox")
    replace.mockClear()
    renderTab("mentions")
    screen.getByRole("tab", { name: /^Agents/ }).click()
    await vi.waitFor(() => expect(replace).toHaveBeenCalledWith("/app/inbox?tab=ai", { scroll: false }))
  })

  // CR-750 F3: Ctrl/⌘+Shift+A opens ?tab=all&unread=1; once the person turns Unread only off, the address follows.
  it("keeps Unread only off across tabs once turned off after the unreads key, and the key turns it on again", async () => {
    search = "tab=all&unread=1"
    const view = render(<ActivityListTabs />)
    const toggle = () => screen.getByRole("switch", { name: "Unread only" }).getAttribute("aria-checked")
    expect(toggle()).toBe("true")
    replace.mockClear()
    fireEvent.click(screen.getByRole("switch", { name: "Unread only" }))
    expect(toggle(), "the person turned it off").toBe("false")
    await vi.waitFor(() => expect(replace).toHaveBeenLastCalledWith("/app/inbox?tab=all", { scroll: false }))
    // The address the Inbox wrote, as the router hands it back, then another tab.
    search = "tab=all"
    view.rerender(<ActivityListTabs />)
    screen.getByRole("tab", { name: /^Mentions/ }).click()
    await vi.waitFor(() => expect(replace).toHaveBeenLastCalledWith("/app/inbox?tab=mentions", { scroll: false }))
    search = "tab=mentions"
    view.rerender(<ActivityListTabs />)
    expect(toggle(), "still off on Mentions").toBe("false")
    // The unreads key again.
    search = "tab=all&unread=1"
    view.rerender(<ActivityListTabs />)
    expect(toggle()).toBe("true")
  })

  // V-1725: the nav's Inbox link carries no tab, and it opens All. Writing ?tab=all there was a navigation,
  // and offline its RSC fetch fails: a blank Inbox (the first snooze offline, e2e/inboxBadge.spec.ts).
  it("writes no ?tab=all on the tab-less Inbox, and a tab chosen there still goes in the address", async () => {
    search = ""
    replace.mockClear()
    const view = render(<ActivityListTabs />)
    expect(screen.getByRole("tab", { name: /^All/ }).getAttribute("aria-selected")).toBe("true")
    // A render again (a row that leaves, the badge's count) asks nothing either.
    view.rerender(<ActivityListTabs />)
    expect(replace, "the tab-less Inbox is All already").not.toHaveBeenCalled()
    screen.getByRole("tab", { name: /^Mentions/ }).click()
    await vi.waitFor(() => expect(replace).toHaveBeenLastCalledWith("/app/inbox?tab=mentions", { scroll: false }))
    // Once the address names a tab, All goes in it like any other.
    search = "tab=mentions"
    view.rerender(<ActivityListTabs />)
    screen.getByRole("tab", { name: /^All/ }).click()
    await vi.waitFor(() => expect(replace).toHaveBeenLastCalledWith("/app/inbox?tab=all", { scroll: false }))
  })

  // CR-759 F8: Shift+Esc's confirm (lib/keys/chatKeys, read-all) says what Mark all read does from the tab this names.
  it("says which tab its Mark all read is on: threads on Threads, mentions on Mentions", async () => {
    threadsUnread = 1
    try {
      for (const tab of ["threads", "mentions"] as const) {
        search = `tab=${tab}`
        const { unmount } = render(<ActivityListTabs />)
        const all = await vi.waitFor(() => {
          const el = document.querySelector<HTMLElement>("[data-mark-all]")
          expect(el, `Mark all read on ${tab}`).toBeTruthy()
          return el!
        })
        expect(all.textContent).toBe("Mark all read")
        expect(all.dataset.markAll).toBe(tab)
        unmount()
      }
    } finally {
      threadsUnread = undefined
    }
  })
})

// QA F-23: the Agents tab dropped Unread only, so the header changed when the
// tab did. QA F-24: a phone had no Unread only, and no Mark all read.
describe("the Inbox header's controls", () => {
  it.each(TABS)("keep their place on %s", async (tab) => {
    const { RECORD_HAS_NO_UNREAD } = await import("@/components/activity/activityListTabs")
    renderTab(tab)
    const toggle = screen.getByRole("switch", { name: "Unread only" })
    if (tab === "ai") {
      // A log has nothing unread: off, and saying why.
      expect(toggle).toBeDisabled()
      expect(toggle.getAttribute("aria-checked")).toBe("false")
      expect(toggle.closest("label")!.textContent).toContain(RECORD_HAS_NO_UNREAD)
    } else {
      expect(toggle).not.toBeDisabled()
    }
    expect(screen.getByRole("link", { name: "Notification settings" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Inbox options" })).toBeTruthy()
  })

  it("are all in the options menu where the header has no room for them", () => {
    renderTab("all")
    fireEvent.keyDown(screen.getByRole("button", { name: "Inbox options" }), { key: "Enter" })
    const unread = screen.getByRole("menuitemcheckbox", { name: "Unread only" })
    expect(unread.getAttribute("aria-checked")).toBe("false")
    expect(screen.getByRole("menuitem", { name: "Mark all read" })).toBeTruthy()
    expect(screen.getByRole("menuitem", { name: "Notification settings" }).getAttribute("href")).toBe("/app/settings/notifications")
    // One setting: the menu's item and the header's switch move together.
    fireEvent.click(unread)
    expect(screen.getByRole("switch", { name: "Unread only" }).getAttribute("aria-checked")).toBe("true")
  })
})

describe("a mention", () => {
  // Mentions read another endpoint and kept only the mention, so it lost the
  // priority (and its "Needs reply") that All showed. It also read the list
  // from the wrong place and was always empty.
  it("is the same row in All and in Mentions", () => {
    const rowIn = (tab: "all" | "mentions") => {
      const { unmount } = renderTab(tab)
      const html = screen.getByText("Can you check the rollback steps?").closest("[data-feed-row]")?.outerHTML
      unmount()
      // Actions' menu trigger carries an id React makes per render (radix-…).
      return html?.replace(/ id="radix-[^"]*"/g, "")
    }
    const inAll = rowIn("all")
    const inMentions = rowIn("mentions")
    expect(inAll).toBeTruthy()
    expect(inMentions).toBe(inAll)
    // The sentence names the place.
    expect(inMentions).toContain("#engineering")
  })

  it("is the only kind Mentions shows", () => {
    renderTab("mentions")
    expect(screen.queryByText("Looks good to me")).toBeNull()
  })
})

// linear-45 (CR-824 finding 1): the list's own filter (activityFeedList's `gone`) takes a snoozed row out before Later
// answers, and keeps it out while a page that still lists its keys comes back: the server leaves them out only once the
// save lands. The real list, the real snooze and picker; Later's save never settles here.
describe("a snoozed row in the Inbox", () => {
  const reaction = (id: string, who: string, at: string) => ({
    key: `REACTION|id|${id}`,
    activity_type: "REACTION",
    time: at,
    priority: "normal",
    unread: true,
    actor_kind: "person",
    reaction: {
      uid: id,
      reaction_emoji_id: "+1",
      reaction_added_at: at,
      reaction_added_by: { user_uuid: who, user_full_name: who },
      post: { post_uuid: "p3", post_text: "The launch checklist is ready", post_channel: { ch_uuid: "c1", ch_name: "engineering" } },
    },
  })
  // One message's reactions, folded into one row: the only row with server keys, so the only one that can snooze.
  const fold = [
    reaction("r-3", "Jonas Weber", "2026-10-10T04:20:00Z"),
    reaction("r-2", "Mia Lang", "2026-10-10T04:10:00Z"),
    reaction("r-1", "Ravi Rao", "2026-10-10T04:00:00Z"),
  ]

  it("leaves whole at once, before Later answers, and stays out when a refetch still lists its keys", async () => {
    later.save.mockReset()
    later.save.mockReturnValue(new Promise(() => {}))
    feed = { rows: [mention, ...fold], answer: 1 }
    const view = renderTab("all")
    const rows = () => view.container.querySelectorAll("[data-feed-body] [data-feed-row]")
    expect(rows()).toHaveLength(2)
    // The picker's code waits in Suspense: React 19 retries a render that suspended inside act only when that act is awaited.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze…" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }))
    expect(later.save).toHaveBeenCalledTimes(1)
    expect(later.save.mock.calls[0][0]).toEqual(expect.objectContaining({ keys: fold.map((r) => r.key) }))
    // Out at once and whole, with Later's answer still to come; the other row stays.
    expect(rows()).toHaveLength(1)
    expect(screen.queryByRole("button", { name: "Snooze…" })).toBeNull()
    expect(screen.getByText("Can you check the rollback steps?")).toBeTruthy()
    // A refetch that still lists the fold's keys (the server before the save lands, or an older page) and brings a new row.
    feed = { rows: [mention, comment, ...fold], answer: 2 }
    view.rerender(<ActivityListTabs />)
    await waitFor(() => expect(screen.getByText("Looks good to me")).toBeTruthy())
    expect(rows()).toHaveLength(2)
    expect(screen.queryByRole("button", { name: "Snooze…" })).toBeNull()
  })
})

describe("the skeleton, empty and error states", () => {
  it.each(TABS)("%s loads with the frame's skeleton, in the rows' place", (tab) => {
    mode = "loading"
    const { container } = renderTab(tab)
    const { body } = frameOf(container)
    const skeleton = body!.querySelector(":scope > [data-feed-skeleton]")
    expect(skeleton).toBeTruthy()
    expect(skeleton!.querySelectorAll("[data-feed-skeleton-row]")).toHaveLength(FEED_SKELETON_ROWS)
    // Shaped like a loaded row, so nothing moves when the data lands.
    expect(skeleton!.querySelector("[data-feed-skeleton-row] [data-hub-skeleton][data-density=feed]")).toBeTruthy()
  })

  it.each(TABS)("%s says it is empty in the frame's place, with its spot", (tab) => {
    mode = "empty"
    const { container } = renderTab(tab)
    const { body } = frameOf(container)
    const state = body!.querySelector(":scope > [data-feed-state]")
    expect(state).toBeTruthy()
    expect(state!.querySelector("[data-hub-spot]")).toBeTruthy()
  })

  it.each(TABS)("%s says a failure in the frame's place, never that it is empty", (tab) => {
    mode = "error"
    const { container } = renderTab(tab)
    const { body } = frameOf(container)
    const state = body!.querySelector(":scope > [data-feed-state]")
    expect(state?.textContent).toMatch(/isn.t loading|Couldn.t load/)
    expect(state!.querySelector("[data-hub-spot]")).toBeNull()
    expect(container.textContent).not.toMatch(/Nothing yet|caught up|No mentions yet|No activity yet/)
  })

  it("places every tab's state the same way", () => {
    const placed = new Set<string>()
    for (const m of ["empty", "error"] as const) {
      for (const tab of TABS) {
        mode = m
        const { container, unmount } = renderTab(tab)
        placed.add((container.querySelector("[data-feed-state]") as HTMLElement).className)
        unmount()
      }
    }
    expect(placed.size).toBe(1)
  })
})

// The AI tab draws in this frame, so the frame is imported by AI code; the
// edition without AI carries these files and must build without components/ai.
describe("the shared Activity feed", () => {
  it.each(["components/activity/activityFeedFrame.tsx", "components/activity/activityFeedList.tsx", "lib/activity/feedPages.ts"])(
    "%s imports nothing from the AI edition",
    (file) => {
      const src = readFileSync(join(__dirname, "..", "..", file), "utf8")
      const imports = [...src.matchAll(/from\s+["']([^"']+)["']/g)].map((m) => m[1])
      expect(imports.filter((spec) => /@\/components\/ai\b|@\/lib\/ai\b/.test(spec))).toEqual([])
    },
  )
})
