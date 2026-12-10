import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"

import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"
import type { UnifiedActivityItem } from "@/types/activity"
import type { FeedEntry } from "@/lib/activity/notification"

// F2 (CR-722), back online (inboxBadge.spec :441): the first snooze with no network can't fetch the
// picker's code, says so in words and frees its opener. MAIN 02:0x 3 Dec: the snooze draws Remind me's
// next/dynamic (no loader of its own), and its offline limit is LIVE's: that one React.lazy keeps the
// rejected import, so back online the same press answers with the offline words again, for as long as
// the page lives, and the Inbox stays (C37's layout-safe fix covers Remind me and the snooze later).

// The app's bundler gives an app-dir file next/dynamic's app build (React.lazy; create-compiler-aliases),
// not the pages build node resolves: the test draws what the app draws.
vi.mock("next/dynamic", async () => {
  const app: { default: unknown } = await import("next/dist/shared/lib/app-dynamic")
  return { default: typeof app.default === "function" ? app.default : (app.default as { default: unknown }).default }
})
// The picker's one lazy chunk (reminderPicker), with no network till `net.offline` goes false.
const net = vi.hoisted(() => ({ offline: false }))
vi.mock("@/components/later/reminderPicker", async (importOriginal) => {
  if (net.offline) throw new TypeError("Failed to fetch dynamically imported module")
  return importOriginal()
})

const toast = vi.fn((_said: { title?: string }) => ({ dismiss: vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ toast, useToast: () => ({ toast }) }))
const laterActions = vi.fn(() => ({ save: vi.fn(), remind: vi.fn(), done: vi.fn(), remove: vi.fn(), refresh: vi.fn() }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterList: () => ({ data: undefined }), useLaterActions: laterActions }))
vi.mock("@/services/laterService", () => ({ setLaterReminder: vi.fn() }))
const AT = new Date(TEST_TODAY.getTime() + 2 * 86_400_000)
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
vi.mock("@/lib/swrMutate", () => ({ appMutate: vi.fn() }))
vi.mock("@/lib/navigation/appRouter", () => ({ useAppRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: vi.fn() } }))
vi.mock("@/components/later/SaveForLater", () => ({ SaveForLaterButton: () => null }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-sam" } } }),
}))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))

pinTestClock()

const { useInboxSnooze } = await import("@/components/activity/useInboxSnooze")

beforeEach(() => {
  vi.clearAllMocks()
  net.offline = false
})
afterEach(cleanup)

const row: FeedEntry = {
  key: "REACTION|id|r-1",
  item: {
    key: "REACTION|id|r-1",
    activity_type: "REACTION",
    time: "2026-11-26T08:00:00Z",
    priority: "normal",
    reaction: {
      reaction_emoji_id: "+1",
      reaction_post: { post_uuid: "p1", post_text: "<p>rollback steps are in the doc</p>", post_channel: { ch_uuid: "c1", ch_name: "engineering" } },
      reaction_by: { user_uuid: "Ravi", user_full_name: "Ravi" },
    },
  } as unknown as UnifiedActivityItem,
  others: [],
}

function Host() {
  const s = useInboxSnooze("u-sam")
  return (
    <>
      <p>the row</p>
      <button type="button" onClick={() => s.snooze(row)}>Snooze it</button>
      {s.picker}
    </>
  )
}

const OFFLINE = "Snooze needs a connection the first time"
const saidOffline = () => toast.mock.calls.filter(([said]) => said.title === OFFLINE).length

describe("the first snooze offline", () => {
  it("offline first, the words and the Inbox stays; back online, the words again (LIVE's next/dynamic limit)", async () => {
    render(<Host />)
    net.offline = true
    // The picker's code waits in Suspense (next/dynamic's own, around its React.lazy): React 19 goes back to a render
    // that suspended inside act only when that act is awaited, so each open is.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    await vi.waitFor(() => expect(saidOffline()).toBe(1))
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByText("the row")).toBeTruthy()

    net.offline = false
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Snooze it" })))
    await vi.waitFor(() => expect(saidOffline(), "back online, LIVE's next/dynamic keeps the failed import: the words again").toBe(2))
    expect(screen.queryByRole("dialog"), "no picker till the page reloads (LIVE's offline limit, C37)").toBeNull()
    expect(screen.getByText("the row"), "the Inbox stays").toBeTruthy()
  })
})
