// UXA6 item 4: in a direct conversation the server lets only the person who
// started a recording, or a workspace admin, delete it, bring it back or
// correct its transcript (controllers/Recording inChat). The page offers
// Delete (and so its Undo) and the player's pencil by the same rule, from the
// list's own recording_started_by.user_uuid; a group's and a channel's stay
// as the place gives them.
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { configureStore } from "@reduxjs/toolkit"
import { pinTestClock } from "@/lib/testing/testClock"

const seen = vi.hoisted(() => ({ admin: false, answered: false }))
const started = (by: string | undefined, id: string) => ({
  recording_egress_id: id,
  recording_stared_at: "2026-12-08T09:00:00Z",
  recording_ended_at: "2026-12-08T09:30:00Z",
  recording_duration: 1800,
  recording_status: "complete",
  recording_size: 1000,
  recording_started_by: by ? { user_uuid: by, user_name: by, user_full_name: by } : undefined,
})
const page = { data: { recordings: [started("u-me", "EG_MINE"), started("u-priya", "EG_HERS"), started(undefined, "EG_NOBODY")], has_more: false } }
vi.mock("@/hooks/useFetch", () => ({
  // The list's answer comes after the page's first draw, as it does in the app (the page clears its list on mount).
  useFetch: () => ({ data: seen.answered ? page : undefined, isLoading: !seen.answered, isError: undefined, mutate: vi.fn() }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "u-me", user_is_admin: seen.admin } } }),
}))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(""), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/app/chat/u-priya/recording" }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: true, isMobile: false }) }))
// Every row drawn: jsdom has no height for the list's window.
vi.mock("@/components/list/virtualInfiniteScroll", () => ({
  VirtualInfiniteScroll: ({ items, renderItem }: { items: unknown[]; renderItem: (item: unknown, i: number) => React.ReactNode }) => (
    <div>{items.map((item, i) => <div key={i}>{renderItem(item, i)}</div>)}</div>
  ),
}))

import { RecordingsView } from "./RecordingsView"
import { mayChangeRecording } from "./recordingState"
import uiSlice from "@/store/slice/uiSlice"
import type { RecordingPlayerInterface } from "@/types/recordingPlayer"
import type { ConversationCallRef } from "@/lib/calls/boardCall"

// The rows are grouped by day from the clock: one fixed day, the recordings on it.
pinTestClock()

afterEach(() => {
  cleanup()
  seen.admin = false
  seen.answered = false
})

const show = (call: ConversationCallRef) => {
  const store = configureStore({ reducer: { ui: (st: Record<string, unknown> = {}) => st } })
  const tree = () => (
    <Provider store={store}>
      <RecordingsView listUrl="/dm/getRecordingList/u-priya" call={call} subtitle="Calls recorded in this conversation." onDelete={async () => {}} />
    </Provider>
  )
  const r = render(tree())
  seen.answered = true
  r.rerender(tree())
  expect(screen.getAllByRole("button", { name: "Play" })).toHaveLength(3)
  return screen.queryAllByRole("button", { name: "Delete recording" }).length
}

describe("who may change a recording (the server's inChat)", () => {
  it("in a direct conversation: the person who started it, or a workspace admin; nobody else, and no one for a recording with no starter but an admin", () => {
    const me = { direct: true, selfId: "u-me", admin: false }
    expect(mayChangeRecording({ recording_started_by: { user_uuid: "u-me" } }, me)).toBe(true)
    expect(mayChangeRecording({ recording_started_by: { user_uuid: "u-priya" } }, me)).toBe(false)
    expect(mayChangeRecording({ recording_started_by: undefined }, me)).toBe(false)
    expect(mayChangeRecording(undefined, me)).toBe(false)
    // Before the profile comes there is no id to match: an empty starter never matches an empty self.
    expect(mayChangeRecording({ recording_started_by: { user_uuid: "" } }, { ...me, selfId: "" })).toBe(false)
    expect(mayChangeRecording({ recording_started_by: { user_uuid: "u-priya" } }, { ...me, admin: true })).toBe(true)
  })

  it("in a group or a channel: the place's own Delete right stands", () => {
    expect(mayChangeRecording({ recording_started_by: { user_uuid: "u-priya" } }, { direct: false, selfId: "u-me", admin: false })).toBe(true)
  })
})

describe("a direct conversation's recordings page offers Delete by that rule", () => {
  it("draws Delete on the recording you started, not on the other person's or one with no starter", () => {
    expect(show({ kind: "dm", id: "u-priya" })).toBe(1)
  })

  it("draws it on every recording for a workspace admin", () => {
    seen.admin = true
    expect(show({ kind: "dm", id: "u-priya" })).toBe(3)
  })

  it("draws it on every recording of a group conversation", () => {
    expect(show({ kind: "group", id: "g1" })).toBe(3)
  })
})

// The player this page opens takes the recording's own right too: it draws the pencil on other people's lines
// (the server answers 403 to anyone else), and the page keeps it in step as the list and the profile answer.
describe("a direct conversation's player says whether its lines may be corrected", () => {
  // Opens each row's recording in the player as u-me, and answers the player's mayDelete by recording.
  const played = () => {
    const store = configureStore({ reducer: { ui: uiSlice.reducer } })
    const tree = () => (
      <Provider store={store}>
        <RecordingsView listUrl="/dm/getRecordingList/u-priya" call={{ kind: "dm", id: "u-priya" }} subtitle="Calls recorded in this conversation." onDelete={async () => {}} />
      </Provider>
    )
    const r = render(tree())
    seen.answered = true
    r.rerender(tree())
    const rights: Record<string, boolean | undefined> = {}
    for (const play of screen.getAllByRole("button", { name: "Play" })) {
      fireEvent.click(play)
      r.rerender(tree())
      const shown = (store.getState().ui.recordingPlayer as { isOpen: boolean; data: RecordingPlayerInterface | null }).data
      if (shown) rights[shown.egressId] = shown.mayDelete
    }
    return rights
  }

  it("on the recording you started, not on the other person's or one with no starter", () => {
    expect(played()).toEqual({ EG_MINE: true, EG_HERS: false, EG_NOBODY: false })
  })

  it("on every recording for a workspace admin in it", () => {
    seen.admin = true
    expect(played()).toEqual({ EG_MINE: true, EG_HERS: true, EG_NOBODY: true })
  })
})
