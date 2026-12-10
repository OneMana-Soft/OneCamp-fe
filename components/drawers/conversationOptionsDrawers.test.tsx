import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// A phone's DM and group sheets changed the notification level with copies of
// their own: they showed nothing until the server answered, and a refusal was
// an unhandled rejection. They go through the one write the headers use
// (hooks/useConversationNotification).

const { makeRequest } = vi.hoisted(() => ({ makeRequest: vi.fn<(req: unknown) => Promise<unknown>>(async () => ({})) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetchOnlyOnce: (url: string) =>
    url.includes("Participants")
      ? { data: { data: { dm_grouping_id: "g1", dm_notification_type: "all", dm_participants: [] } }, isLoading: false }
      : { data: { data: { user_uuid: "u2", user_full_name: "Maya Chen", notification_type: "all" } }, isLoading: false },
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: true, isDesktop: false, isTablet: false }) }))
vi.mock("@/hooks/useWorkspaceName", () => ({ WorkspaceName: () => "Acme" }))
vi.mock("@/components/common/withFeature", () => ({ FeatureGate: ({ children }: { children: React.ReactNode }) => children }))

const { default: store } = await import("@/store/store")
const { ChatOptionsDrawer } = await import("./chatOptionsDrawer")
const { GroupChatOptionsDrawer } = await import("./groupChatOptionsDrawer")

/** A level's row in the sheet (components/drawers/notificationChoiceRows), by its words. */
const level = (name: string) => screen.getByRole("button", { name })
const ticked = () => screen.getAllByRole("button").filter((b) => b.getAttribute("aria-current")).map((b) => b.textContent)

afterEach(() => {
  cleanup()
  makeRequest.mockReset()
  makeRequest.mockImplementation(async () => ({}))
})

describe.each([
  ["a DM's", () => <ChatOptionsDrawer drawerOpenState setOpenState={() => {}} chatId="u2" />, { to_user_id: "u2", notification_type: "mention" }],
  ["a group's", () => <GroupChatOptionsDrawer drawerOpenState setOpenState={() => {}} grpId="g1" />, { grp_id: "g1", notification_type: "mention" }],
])("%s phone sheet", (_, sheet, payload) => {
  // UX review 7 Dec, A29: the sheet's one Notifications row moved to the NEXT
  // level on a tap, saying nothing of where it went, and its bell was a
  // second button inside the row, so one tap on the bell wrote twice.
  it("ticks the level in force; a tap on another chooses that one, at once, with one write", () => {
    makeRequest.mockImplementation(() => new Promise(() => {}))
    render(<Provider store={store}>{sheet()}</Provider>)
    expect(ticked()).toEqual(["Everything"])
    act(() => {
      fireEvent.click(level("Mentions and threads you're in"))
    })
    expect(ticked()).toEqual(["Mentions and threads you're in"])
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ payload, showErrorToast: true }))
  })

  it("writes nothing for the level already in force", () => {
    render(<Provider store={store}>{sheet()}</Provider>)
    act(() => {
      fireEvent.click(level("Everything"))
    })
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("puts a refused change back, with nothing left unhandled", async () => {
    makeRequest.mockRejectedValue(new Error("Request failed with status code 500"))
    render(<Provider store={store}>{sheet()}</Provider>)
    await act(async () => {
      fireEvent.click(level("Nothing (muted)"))
    })
    expect(ticked()).toEqual(["Everything"])
  })
})
