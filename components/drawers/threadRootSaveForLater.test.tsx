import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { pinTestClock } from "@/lib/testing/testClock"

// SAVE FOR LATER ON A THREAD'S ROOT KEEPS THE MESSAGE'S OWN WORDS (UX review
// 7 Dec, A22). On a phone a thread is its own page; long-pressing its first
// message opened a sheet that was handed none of its words (neither the
// page's opener, components/mobileMessage, nor the shell, UnifiedUIManager,
// passed them on), so Save for later kept "A message", and Later filled with
// rows of it. The sheet reads the root's words from its own data, as a
// reply's sheet does.

const { save } = vi.hoisted(() => ({ save: vi.fn<(entry: unknown) => Promise<void>>(async () => {}) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => null }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save, remove: vi.fn(async () => {}) }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => ({ data: key.endsWith("/follow") ? { data: { root: "p1", following: false, follow: "off" } } : undefined, isLoading: false, mutate: vi.fn() }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))

// The page's opener, drawn without the editor and the row's extras; its long press is a click here.
vi.mock("@/hooks/useLongPress", () => ({ useLongPress: (onLongPress: () => void) => ({ onClick: onLongPress }) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: true, isDesktop: false }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => ({}) }))
vi.mock("@/components/textInput/textInput", () => ({ default: ({ content }: { content?: string }) => <div>{content}</div> }))
vi.mock("@/lib/utils/useInternalLinkRouter", () => ({ useInternalLinkRouter: () => undefined }))
vi.mock("@/components/message/AgentResultCards", () => ({ AgentResultCards: () => null }))
vi.mock("@/components/message/WorkLinkCards", () => ({ WorkLinkCards: () => null }))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { MobileMessage } = await import("@/components/mobileMessage/mobileMessage")
const { openUI } = await import("@/store/slice/uiSlice")
const { PostMessageLongPressDrawer } = await import("./postMessageLongPressDrawer")
const { DmChatMessageLongPressDrawer } = await import("./dmChatMessageLongPressDrawer")
const { DmGroupChatMessageLongPressDrawer } = await import("./dmGroupChatMessageLongPressDrawer")

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  save.mockClear()
})
afterEach(cleanup)
// Its rows carry dates: the clock is the tests' own.
pinTestClock()

/** What UnifiedUIManager hands a thread root's sheet: no words, no face. */
const shell = {
  drawerOpenState: true,
  setOpenState: vi.fn(),
  onAddEmoji: vi.fn(),
  copyTextToClipboard: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  handleEmojiClick: vi.fn(),
  makeTask: vi.fn(),
  isOwner: true,
}

const roots = [
  ["a channel's", "postMessageLongPress", "post", () => <PostMessageLongPressDrawer {...shell} postUUID="p1" channelUUID="c1" />],
  ["a DM's", "dmChatMessageLongPress", "chat", () => <DmChatMessageLongPressDrawer {...shell} chatUUID="p1" otherUserUUID="maya" />],
  ["a group's", "dmGroupChatMessageLongPress", "chat", () => <DmGroupChatMessageLongPressDrawer {...shell} chatUUID="p1" grpId="g1" />],
] as const

describe.each(roots)("%s thread root, long-pressed on its page", (_, key, itemType, sheet) => {
  it("saves for later with the message's own words and id", async () => {
    // What the page's opener puts in the sheet's data (components/mobileMessage).
    const preview = { name: "Maya Chen", userUUID: "maya", html: "<p>Ship the <b>launch</b> notes</p>", createdAt: "2026-12-07T09:00:00Z" }
    store.dispatch(openUI({ key, data: { messageText: "<p>Ship the <b>launch</b> notes</p>", preview } }))
    render(<Provider store={store}>{sheet()}</Provider>)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toEqual(expect.objectContaining({ item_type: itemType, item_id: "p1", title: "Ship the launch notes" }))
    // The sheet lifts the pressed message above itself, as a list's does.
    expect(screen.getAllByText("Maya Chen").length).toBeGreaterThan(0)
  })
})

describe("a thread page's first message, long-pressed", () => {
  const MAYA = { user_uuid: "maya", user_name: "maya", user_full_name: "Maya Chen" }
  it.each([
    ["a channel's", { channelUUID: "c1", postUUID: "p1" }, "postMessageLongPress", () => <PostMessageLongPressDrawer {...shell} postUUID="p1" channelUUID="c1" />],
    ["a DM's", { chatUUID: "maya", chatMessageUUID: "p1" }, "dmChatMessageLongPress", () => <DmChatMessageLongPressDrawer {...shell} chatUUID="p1" otherUserUUID="maya" />],
    ["a group's", { grpId: "g1", chatMessageUUID: "p1" }, "dmGroupChatMessageLongPress", () => <DmGroupChatMessageLongPressDrawer {...shell} chatUUID="p1" grpId="g1" />],
  ] as const)("%s opens its sheet with its words, and Save for later keeps them", async (_, ids, key, sheet) => {
    const page = render(
      <Provider store={store}>
        <MobileMessage userInfo={MAYA as never} content="<p>Ship the launch notes</p>" createdAt="2026-12-07T09:00:00Z" {...ids}
          addReaction={() => {}} removeReaction={() => {}} updateMessage={() => {}} deleteMessage={() => {}} getMediaUrl="" />
      </Provider>,
    )
    fireEvent.click(page.container.querySelector("[data-message-row]")!)
    expect(store.getState().ui[key].data?.messageText).toBe("<p>Ship the launch notes</p>")
    page.unmount()
    render(<Provider store={store}>{sheet()}</Provider>)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    expect(save.mock.calls[0][0]).toEqual(expect.objectContaining({ item_id: "p1", title: "Ship the launch notes" }))
  })
})
