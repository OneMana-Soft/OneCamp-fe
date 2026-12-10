import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useRef, type ReactNode } from "react"

import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"
import type { UnifiedActivityItem } from "@/types/activity"
import type { FeedEntry } from "@/lib/activity/notification"

// Snooze from the Inbox (linear-45: "H snoozes a notice ... with the time in
// words"): H on the focused row, a "Snooze…" tool on the row (mirrored into
// the phone's Actions drawer), both through Later's one picker and save
// (useRemindMe). A folded row snoozes whole (MAIN N1): ONE save with ALL its
// server keys, ONE toast "Snoozed until <time in words>" with Undo, and the
// whole row leaves at once and comes back if the save fails. Later answers a
// group as one entry with "keys" (its id the first key by sort), so an entry
// is matched to its row by the keys SET. When it comes due the server has it
// unread again (N2): the feed and the badge refetch, no local overlay.

const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
const save = vi.fn()
const remind = vi.fn(() => Promise.resolve())
const remove = vi.fn(() => Promise.resolve())
const laterList = vi.fn(() => ({ data: undefined }))
const laterActions = vi.fn(() => ({ save, remind, done: vi.fn(), remove, refresh: vi.fn() }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterList: laterList, useLaterActions: laterActions }))
// A snooze updates its entry itself, quietly (Later's remind() toasts): its remind(id, at, { quiet: true }),
// never Later's service itself (useLater is the service's one importer, MAIN 18:1x 2 Dec).
const setLaterReminder = vi.fn(() => Promise.resolve())
vi.mock("@/services/laterService", () => ({ setLaterReminder }))
const AT = new Date(TEST_TODAY.getTime() + 2 * 86_400_000)
// The snooze draws Remind me's real picker (reminderPicker's InboxSnoozePicker); its dialog and its
// moment field are stand-ins: Pick is a moment chosen, Cancel the picker's own.
vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({ title, footer, children }: { title: string; footer?: ReactNode; children?: ReactNode }) => (
    <div role="dialog" aria-label={title}>
      {children}
      {footer}
    </div>
  ),
}))
vi.mock("@/components/ui/when-field", () => ({
  WhenField: ({ onPick }: { onPick: (at: Date) => void }) => <button type="button" onClick={() => onPick(AT)}>Pick</button>,
}))
const appMutate = vi.fn()
vi.mock("@/lib/swrMutate", () => ({ appMutate }))
vi.mock("@/lib/navigation/appRouter", () => ({ useAppRouter: () => ({ push: vi.fn() }) }))
const post = vi.fn(async (_url: string, body: unknown, _config?: unknown) => ({ data: { data: body } }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post } }))
vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-sam" } } }),
}))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))

pinTestClock()

const { useInboxSnooze } = await import("@/components/activity/useInboxSnooze")
const { useInboxListKeys } = await import("@/components/activity/useInboxListKeys")
const { ActivityCard } = await import("@/components/activity/activityCard")
const { LaterDueHost, LATER_DUE_EVENT } = await import("@/components/later/LaterDueHost")
const { inboxFeedKey, INBOX_PAGE_SIZE } = await import("@/lib/activity/inboxFeedKey")
const { savedSnoozeOf } = await import("@/components/later/reminderPicker")

beforeEach(() => {
  vi.clearAllMocks()
  window.localStorage.clear()
})
afterEach(cleanup)

const reaction = (key: string, who: string): UnifiedActivityItem =>
  ({
    key,
    activity_type: "REACTION",
    time: "2026-11-26T08:00:00Z",
    priority: "normal",
    reaction: {
      reaction_emoji_id: "+1",
      reaction_post: { post_uuid: "p1", post_text: "<p>rollback steps are in the doc</p>", post_channel: { ch_uuid: "c1", ch_name: "engineering" } },
      reaction_by: { user_uuid: who, user_full_name: who },
    },
  }) as unknown as UnifiedActivityItem
// One message's reactions, folded: the head and two more, each with its server key.
const folded: FeedEntry = {
  key: "REACTION|id|r-3",
  item: reaction("REACTION|id|r-3", "Jonas"),
  others: [reaction("REACTION|id|r-2", "Mia"), reaction("REACTION|id|r-1", "Ravi")],
  collapsed: "reactions",
}
const ALL = ["REACTION|id|r-3", "REACTION|id|r-2", "REACTION|id|r-1"]

describe("H on the Inbox", () => {
  function List({ onSnooze }: { onSnooze: (e: string) => void }) {
    const box = useRef<HTMLUListElement>(null)
    useInboxListKeys({ box, entries: ["a", "b"], keyOf: (e) => e, targetOf: () => null, isUnread: () => false, onSnooze })
    return (
      <ul ref={box}>
        {["a", "b"].map((k) => (
          <li key={k} data-feed-key={k}>
            <button type="button" data-row-link="">{k}</button>
          </li>
        ))}
        <input aria-label="Search" />
      </ul>
    )
  }

  it("snoozes the focused row, never while typing or with a modifier", () => {
    const onSnooze = vi.fn()
    render(<List onSnooze={onSnooze} />)
    const b = screen.getByRole("button", { name: "b" })
    b.focus()
    fireEvent.keyDown(b, { key: "h", ctrlKey: true })
    fireEvent.keyDown(b, { key: "h", metaKey: true })
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search" }), { key: "h" })
    expect(onSnooze).not.toHaveBeenCalled()
    fireEvent.keyDown(b, { key: "h" })
    expect(onSnooze).toHaveBeenCalledWith("b")
  })
})

describe("the row's Snooze… tool", () => {
  const card = (props: Record<string, unknown>) => <ActivityCard activity={folded.item} entry={folded} unread onToggleRead={() => {}} {...props} />

  it("is on a folded row, with its key, and opens the snooze", () => {
    const onSnooze = vi.fn()
    render(card({ onSnooze }))
    const tool = screen.queryByRole("button", { name: "Snooze…" })
    expect(tool?.getAttribute("title")).toBe("Snooze… (H)")
    fireEvent.click(tool!)
    expect(onSnooze).toHaveBeenCalledTimes(1)
  })
})

describe("useInboxSnooze, on a folded row", () => {
  function Host() {
    const s = useInboxSnooze("u-sam")
    return (
      <>
        {ALL.some((k) => s.gone.has(k)) ? null : <p>the row</p>}
        <p data-testid="gone">{[...s.gone].sort().join(",")}</p>
        <button type="button" onClick={() => s.snooze(folded)}>Snooze it</button>
        {s.picker}
      </>
    )
  }

  it("saves ONE entry with ALL its keys, leaves whole at once, says so in words once, and Undo brings it back", async () => {
    save.mockResolvedValue({ id: "s-1", item_type: "inbox", item_id: ALL[2], keys: [...ALL].sort(), remind_at: AT.toISOString() })
    render(<Host />)
    // The picker's code waits in Suspense (the snooze's use() of its fetch): React 19 goes back to a render that
    // suspended inside act only when that act is awaited, so every open is.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    expect(await screen.findByRole("dialog", { name: "Snooze until" }).catch(() => null)).not.toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Pick" }))
    expect(save).toHaveBeenCalledTimes(1)
    const [input, opts] = save.mock.calls[0] as [Record<string, unknown>, unknown]
    expect(input).toEqual(expect.objectContaining({ item_type: "inbox", keys: ALL, remind_at: AT.toISOString() }))
    expect(input.item_id).toBeUndefined()
    expect(opts).toEqual({ quiet: true })
    expect(screen.getByTestId("gone").textContent).toBe([...ALL].sort().join(","))
    await vi.waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledTimes(1)
    const said = toast.mock.calls[0][0] as { title: string; action: { props: { onClick: () => void; children: string } } }
    expect(said.title).toMatch(/^Snoozed until \S/)
    expect(said.action.props.children).toBe("Undo")
    // The shared Undo (useUndoToast) runs its undo as it is pressed, and says "Undone" once it lands.
    await act(async () => said.action.props.onClick())
    expect(screen.getByText("the row")).toBeTruthy()
    expect(remove).toHaveBeenCalledWith("s-1")
  })

  // The feed's paint holds H and the filter only; Later's calls, its list and the toast wake with
  // the first snooze (CHAT187, MAIN 30 Nov).
  it("asks nothing of Later till a snooze opens", async () => {
    render(<Host />)
    expect([laterActions.mock.calls.length, laterList.mock.calls.length]).toEqual([0, 0])
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    expect(await screen.findByRole("dialog", { name: "Snooze until" }).catch(() => null)).not.toBeNull()
    expect(laterActions).toHaveBeenCalled()
    expect(laterList).toHaveBeenCalledWith("open")
  })

  it("puts the whole row back when the save fails, with no toast of its own", async () => {
    save.mockRejectedValue(new Error("offline"))
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }).catch(() => screen.getByRole("button", { name: "Snooze it" })))
    expect(save).toHaveBeenCalledTimes(1)
    await vi.waitFor(() => expect(screen.getByTestId("gone").textContent).toBe(""))
    expect(screen.getByText("the row")).toBeTruthy()
    expect(toast).not.toHaveBeenCalled()
  })
})

// The server takes 1..20 keys a write (a 21st is a 400), as Dismiss does: a
// bigger fold is saved as Dismiss writes it, through the same keyPages.
describe("useInboxSnooze, on a fold past the server's 20 keys", () => {
  const many = Array.from({ length: 45 }, (_, i) => `REACTION|id|r-${45 - i}`)
  const big: FeedEntry = { ...folded, key: many[0], item: reaction(many[0], "Jonas"), others: many.slice(1).map((k) => reaction(k, "Mia")) }
  function Host() {
    const s = useInboxSnooze("u-sam")
    return (
      <>
        <p data-testid="gone">{s.gone.size}</p>
        <button type="button" onClick={() => s.snooze(big)}>Snooze it</button>
        {s.picker}
      </>
    )
  }
  const pick = async () => {
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }))
  }

  it("saves twenty keys to an entry, head first, with ONE toast, and Undo takes back every entry", async () => {
    save.mockImplementation(async (input: { keys: string[] }) => ({ id: `s-${input.keys[0]}`, item_type: "inbox", keys: input.keys }))
    await pick()
    const sent = save.mock.calls.map(([input]) => input as { keys: string[]; item_id?: string })
    expect(sent.map((s) => s.keys.length)).toEqual([20, 20, 5])
    expect(sent.flatMap((s) => s.keys)).toEqual(many)
    expect(sent.every((s) => s.item_id === undefined)).toBe(true)
    expect(screen.getByTestId("gone").textContent).toBe("45")
    await vi.waitFor(() => expect(toast).toHaveBeenCalled())
    expect(toast).toHaveBeenCalledTimes(1)
    const said = toast.mock.calls[0][0] as { action: { props: { onClick: () => void } } }
    await act(async () => said.action.props.onClick())
    expect(screen.getByTestId("gone").textContent).toBe("0")
    expect(remove).toHaveBeenCalledTimes(3)
    for (const id of [many[0], many[20], many[40]]) expect(remove).toHaveBeenCalledWith(`s-${id}`)
  })

  it("puts back only the keys of a page whose save failed", async () => {
    save.mockImplementation(async (input: { keys: string[] }) => {
      if (input.keys[0] === many[20]) throw new Error("offline")
      return { id: `s-${input.keys[0]}`, item_type: "inbox", keys: input.keys }
    })
    await pick()
    await vi.waitFor(() => expect(screen.getByTestId("gone").textContent).toBe("25"))
    await vi.waitFor(() => expect(toast).toHaveBeenCalledTimes(1))
  })
})

describe("the Dismiss writes and a snooze's saves", () => {
  it("page keys by the one cap", async () => {
    const { keyPages, DISMISS_KEYS_MAX } = await import("@/lib/activity/keyPages")
    expect(DISMISS_KEYS_MAX).toBe(20)
    expect(keyPages([])).toEqual([])
    expect(keyPages(["a", "b"])).toEqual([["a", "b"]])
    expect(keyPages(Array.from({ length: 21 }, (_, i) => `k${i}`)).map((p) => p.length)).toEqual([20, 1])
  })
})

describe("a Later entry and its Inbox row", () => {
  it("match by the keys SET, never by item_id", () => {
    const entry = { id: "s-1", item_type: "inbox", item_id: "REACTION|id|r-1", keys: [...ALL].sort() }
    const items = [entry] as unknown as Parameters<typeof savedSnoozeOf>[0]
    expect(savedSnoozeOf(items, ALL)).toBe(entry)
    expect(savedSnoozeOf(items, [ALL[2]])).toBeUndefined()
    expect(savedSnoozeOf(items, ALL.slice(0, 2))).toBeUndefined()
  })
})

// The layout recounts the badge on any page; the feed is the Inbox's own to ask (MAIN 19:0x 2 Dec, inboxSnoozeBack.test).
describe("a snooze coming due", () => {
  it("recounts the badge from the layout, and leaves the Inbox's feed to the Inbox", () => {
    render(<LaterDueHost />)
    act(() => {
      window.dispatchEvent(new CustomEvent(LATER_DUE_EVENT, { detail: { id: "s-1", title: "rollback steps", link: "/app/inbox", item_type: "inbox", item_id: ALL[2], keys: ALL } }))
    })
    const args = appMutate.mock.calls.map((c) => c[0])
    const filters = args.filter((f): f is (k: unknown) => boolean => typeof f === "function")
    expect(filters.some((f) => f(inboxFeedKey("/activity/unified", INBOX_PAGE_SIZE)))).toBe(false)
    expect(args).toContain("/activity/unread")
  })
})

// F1 (CR-722): a row that came back from its snooze still has its OPEN Later entry (due, reminded), so
// the picker updates that entry. Quietly (one toast, the snooze's), and its Undo clears the time, so
// the server ends the snooze and the row comes back, never "Couldn't undo that".
describe("snoozing again a row that came back", () => {
  const PAST = new Date(TEST_TODAY.getTime() - 3_600_000).toISOString()
  const open = { id: "s-9", item_type: "inbox", item_id: ALL[2], keys: [...ALL].sort(), link: "/app/inbox", title: "t", context: "Snoozed from Inbox", remind_at: PAST, reminded_at: PAST }
  afterEach(() => laterList.mockImplementation(() => ({ data: undefined })))
  function Host() {
    const s = useInboxSnooze("u-sam")
    return (
      <>
        <p data-testid="gone">{[...s.gone].sort().join(",")}</p>
        <button type="button" onClick={() => s.snooze(folded)}>Snooze it</button>
        {s.picker}
      </>
    )
  }
  it("updates the open entry quietly, and its Undo clears the time and brings the row back", async () => {
    laterList.mockImplementation((() => ({ data: { data: { items: [open] } } })) as never)
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }))
    expect(remind).toHaveBeenCalledWith("s-9", AT, { quiet: true })
    expect(setLaterReminder).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
    expect(screen.getByTestId("gone").textContent).toBe([...ALL].sort().join(","))
    await vi.waitFor(() => expect(toast).toHaveBeenCalled())
    const said = toast.mock.calls[0][0] as { title: string; action: { props: { onClick: () => void } } }
    expect(said.title).toMatch(/^Snoozed until \S/)
    expect(toast, "one toast, the snooze's: Later's remind() says nothing here (MAIN 18:2x)").toHaveBeenCalledTimes(1)
    await act(async () => said.action.props.onClick())
    expect(remind).toHaveBeenLastCalledWith("s-9", null, { quiet: true })
    expect(setLaterReminder).not.toHaveBeenCalled()
    const titles = toast.mock.calls.map((c) => (c[0] as { title: string }).title)
    expect(titles).not.toContain("Couldn't undo that")
    expect(screen.getByTestId("gone").textContent).toBe("")
  })

  // MAIN 18:2x: an update the server refuses brings the row back, with no snooze toast and no Undo; the
  // request layer says why, in its own words (hooks/useLater.test).
  it("puts the row back when its update fails, and says nothing of its own", async () => {
    laterList.mockImplementation((() => ({ data: { data: { items: [open] } } })) as never)
    remind.mockImplementationOnce(() => Promise.reject(new Error("refused")))
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }))
    expect(remind).toHaveBeenCalledWith("s-9", AT, { quiet: true })
    await vi.waitFor(() => expect(screen.getByTestId("gone").textContent).toBe(""))
    expect(toast).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})

// F5 (CR-722's probe 2): a snooze that comes due while the Inbox is OPEN (its keys still in `gone`)
// puts the row back without a remount, and only its own keys do.
describe("a snooze coming due while the Inbox is open", () => {
  function Host() {
    const s = useInboxSnooze("u-sam")
    return (
      <>
        {ALL.some((k) => s.gone.has(k)) ? null : <p>the row</p>}
        <p data-testid="gone">{[...s.gone].sort().join(",")}</p>
        <button type="button" onClick={() => s.snooze(folded)}>Snooze it</button>
        {s.picker}
      </>
    )
  }
  const feedAsked = () => appMutate.mock.calls.some(([f]) => typeof f === "function" && f(inboxFeedKey("/activity/unified", INBOX_PAGE_SIZE)))
  it("puts the row back and asks the feed again when its keys come due, and only its keys do", async () => {
    save.mockResolvedValue({ id: "s-1", item_type: "inbox", item_id: ALL[2], keys: [...ALL].sort(), remind_at: AT.toISOString() })
    render(<Host />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    fireEvent.click(await screen.findByRole("button", { name: "Pick" }))
    expect(screen.queryByText("the row")).toBeNull()
    appMutate.mockClear()
    act(() => {
      window.dispatchEvent(new CustomEvent(LATER_DUE_EVENT, { detail: { id: "x", item_type: "post", title: "other", link: "/app/later" } }))
    })
    expect(screen.queryByText("the row")).toBeNull()
    expect(feedAsked()).toBe(false)
    act(() => {
      window.dispatchEvent(new CustomEvent(LATER_DUE_EVENT, { detail: { id: "s-1", item_type: "inbox", item_id: ALL[2], keys: [...ALL].sort(), title: "t", link: "/app/inbox" } }))
    })
    expect(screen.getByText("the row")).toBeTruthy()
    expect(screen.getByTestId("gone").textContent).toBe("")
    expect(feedAsked()).toBe(true)
  })
})
