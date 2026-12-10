import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { Provider } from "react-redux"
import { configureStore } from "@reduxjs/toolkit"
import { shortDateTime } from "@/lib/utils/date/shortDate"

// UX review A20: a recording was deleted from a trash icon beside Play, at
// once, for everyone in the channel or conversation, with no Undo (the
// calendar's offers one). The delete offers Undo, which brings it back by the
// place's own restore route and puts the row back.

const { offered, makeRequest } = vi.hoisted(() => ({ offered: [] as { title: string; undo: () => Promise<unknown> }[], makeRequest: vi.fn() }))
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: vi.fn(), push: vi.fn() }), usePathname: () => "/app/chat/d1/recording" }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isDesktop: true, isMobile: false }) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest }) }))
vi.mock("@/services/restoreService", async (orig) => ({ ...(await orig<object>()), offerUndo: (title: string, undo: () => Promise<unknown>) => void offered.push({ title, undo }) }))
// One answer object, as SWR gives: a new one every render would read the page again forever.
// It answers after the first draw, as a request does (the range's reset runs on mount).
const { answerOf, none, answered } = vi.hoisted(() => {
  const rec = (id: string, minutesAgo = 0) => ({ recording_egress_id: id, recording_stared_at: new Date(Date.now() - minutesAgo * 60_000).toISOString(), recording_size: 1000, recording_status: "complete" })
  // A channel's list answers under channel_info (channelRecording's pick).
  const answerOf = (ids: string[]) => {
    const list = { recordings: ids.map((id, i) => rec(id, i)), has_more: false }
    return { data: { data: list, channel_info: list }, isLoading: false, isError: undefined, mutate: () => {} }
  }
  return {
    answerOf,
    answered: { now: false, page: answerOf(["EG_1"]) },
    none: { data: undefined, isLoading: true, isError: undefined, mutate: () => {} },
  }
})

vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => (answered.now ? answered.page : none),
  // A workspace admin, who may delete a channel's recording too.
  useFetchOnlyOnce: () => ({ data: { data: { user_is_admin: true } } }),
}))

// jsdom has no layout, so the virtual list draws every row.
vi.mock("@/components/list/virtualInfiniteScroll", () => ({
  VirtualInfiniteScroll: ({ items, renderItem }: { items: unknown[]; renderItem: (x: unknown, i: number) => React.ReactNode }) => <div>{items.map((x, i) => <div key={i}>{renderItem(x, i)}</div>)}</div>,
}))

const { ChatRecording } = await import("@/components/chat/ChatRecording")
const { GroupChatRecording } = await import("@/components/chat/GroupChatRecording")
const { ChannelRecording } = await import("@/components/channel/channelRecording")

afterEach(() => {
  cleanup()
  offered.length = 0
  makeRequest.mockReset()
  answered.page = answerOf(["EG_1"])
})

// Each place deletes and restores by its own routes.
const PLACES = [
  { place: "a DM", view: () => <ChatRecording chatId="d1" />, route: "/dm" },
  { place: "a group", view: () => <GroupChatRecording grpId="g1" />, route: "/groupChat" },
  { place: "a channel", view: () => <ChannelRecording channelId="c1" />, route: "/ch" },
]

describe("deleting a conversation's recording", () => {
  it.each(PLACES)("in $place offers Undo, which restores it by the place's route and puts its row back", async ({ view, route }) => {
    makeRequest.mockResolvedValue({})
    const store = configureStore({ reducer: { ui: (s: Record<string, unknown> = {}) => s } })
    answered.now = false
    const tree = () => <Provider store={store}>{view()}</Provider>
    const { rerender } = render(tree())
    answered.now = true
    rerender(tree())
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Delete recording" })))
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: `${route}/deleteRecording`, appendToUrl: "/EG_1" }))
    expect(screen.queryByRole("button", { name: "Delete recording" })).toBeNull()
    // The Undo's code loads with the delete.
    await vi.waitFor(() => expect(offered).toHaveLength(1))
    // DESIGN-REVIEWER-2 (3): it named the file, "Recording 2026-12-08 00.48.mp4",
    // which no row shows; it names the recording by its row's own when, as the
    // calendar's Undo does ("Deleted recording “21 Oct, 8:02 AM · 42 min”").
    expect(offered[0].title).toBe(`Deleted recording “${shortDateTime(new Date(answered.page.data.data.recordings[0].recording_stared_at))}”`)
    await act(async () => void (await offered[0].undo()))
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: `${route}/restoreRecording`, appendToUrl: "/EG_1", quiet: true }))
    expect(screen.getByRole("button", { name: "Delete recording" })).toBeTruthy()
  })
})

// CODE-REVIEWER-891 (4): the row comes back where it was among several, and
// once, even when the list was read again with it back before Undo finished.
describe("a recording's Undo among several", () => {
  const store = () => configureStore({ reducer: { ui: (s: Record<string, unknown> = {}) => s } })
  const rows = () => [...document.querySelectorAll("[data-recording-row]")].map((r) => r.getAttribute("data-recording-id"))

  async function deleteTheMiddle() {
    makeRequest.mockResolvedValue({})
    answered.now = false
    answered.page = answerOf(["EG_1", "EG_2", "EG_3"])
    const s = store()
    const tree = () => <Provider store={s}><ChatRecording chatId="d1" /></Provider>
    const { rerender } = render(tree())
    answered.now = true
    rerender(tree())
    expect(rows()).toEqual(["EG_1", "EG_2", "EG_3"])
    const middle = document.querySelector('[data-recording-id="EG_2"]') as HTMLElement
    await act(async () => fireEvent.click(within(middle).getByRole("button", { name: "Delete recording" })))
    expect(rows()).toEqual(["EG_1", "EG_3"])
    await vi.waitFor(() => expect(offered).toHaveLength(1))
    return () => rerender(tree())
  }

  it("puts the row back in its place", async () => {
    await deleteTheMiddle()
    await act(async () => void (await offered[0].undo()))
    expect(rows()).toEqual(["EG_1", "EG_2", "EG_3"])
  })

  it("puts it back once when the list was read again with it before Undo finished", async () => {
    const drawAgain = await deleteTheMiddle()
    let restored: (answer: unknown) => void = () => {}
    makeRequest.mockImplementation(({ apiEndpoint }: { apiEndpoint: string }) =>
      /restoreRecording/.test(apiEndpoint) ? new Promise((done) => (restored = done)) : Promise.resolve({}),
    )
    let undone: Promise<unknown> = Promise.resolve()
    await act(async () => void (undone = offered[0].undo()))
    // The list is read again, the row back in it, before the restore answers.
    answered.page = answerOf(["EG_1", "EG_2", "EG_3"])
    drawAgain()
    expect(rows()).toEqual(["EG_1", "EG_2", "EG_3"])
    await act(async () => {
      restored({})
      await undone
    })
    expect(rows()).toEqual(["EG_1", "EG_2", "EG_3"])
  })
})
