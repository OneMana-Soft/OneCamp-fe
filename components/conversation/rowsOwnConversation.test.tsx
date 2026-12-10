import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import type { ReactNode } from "react"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// A ROW'S THREAD AND FILES ARE ITS OWN LIST'S (UX review 7 Dec, A5). The rows
// read their conversation from the address: in split view the address is the
// other pane's conversation, so a row's thread opened there and its files were
// read from there. They now take it from their list (ChannelRows hands the
// channel, DmRows the other person, GroupRows the group). app/
// messageAddressGuard.test.ts holds that no row reads the address; this holds
// that each row is handed its own list's conversation, on a computer and on a
// phone, while the address names another. The lists draw their real rows;
// the list frame around them and the requests are stand-ins.

const { media, nav, mediaRequests } = vi.hoisted(() => ({
  media: { isMobile: false },
  nav: { pathname: "", push: vi.fn(), replace: vi.fn(), back: vi.fn() },
  mediaRequests: [] as string[],
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: media.isMobile, isDesktop: !media.isMobile }) }))
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
  useRouter: () => nav,
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined, isLoading: false, isError: undefined, mutate: () => {} }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: ME, user_name: "Sam Rivera" } } }),
  // A file's address is asked for as it draws: that request is what this test reads.
  useMediaFetch: (url: string) => {
    if (url) mediaRequests.push(url)
    return { data: undefined, isLoading: true, error: undefined, mutate: () => {} }
  },
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ isSubmitting: false, makeRequest: async () => ({}) }) }))
// The list's frame, without its scroller: each row as the list draws it.
vi.mock("@/components/conversation/ConversationRows", () => ({
  ConversationRows: ({ rows, parts }: { rows: unknown[]; parts: { renderRow: (row: unknown, meta: object) => ReactNode } }) => (
    <div>{rows.map((r, i) => <div key={i}>{parts.renderRow(r, { priority: false, continued: false, arrived: false })}</div>)}</div>
  ),
}))
// The body as the editor would be given it, without an editor.
vi.mock("@/components/textInput/textInput", () => ({ default: ({ content }: { content?: string }) => <div>{content}</div> }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKind: () => undefined, useBotKindMap: () => ({}) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => ({}) }))
vi.mock("@/components/MessageDesktopHover/messageDesktopHoverOptionsForMainChatAndChannel", () => ({
  MessageDesktopHoverOptionsForMainChatAndChannel: () => null,
  primeMoreMenu: () => {},
}))
vi.mock("@/lib/utils/useInternalLinkRouter", () => ({ useInternalLinkRouter: () => undefined }))
vi.mock("@/components/message/AgentResultCards", () => ({ AgentResultCards: () => null }))
vi.mock("@/components/message/WorkLinkCards", () => ({ WorkLinkCards: () => null }))

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { channelList } = await import("@/components/conversation/ChannelRows")
const { dmList } = await import("@/components/conversation/DmRows")
const { groupList } = await import("@/components/conversation/GroupRows")
const { getGroupingId } = await import("@/lib/utils/getGroupingId")

const ME = "u-reader"
const by = { user_uuid: "maya", user_name: "Maya Chen" }
const at = "2026-12-08T09:00:00Z"
const file = { attachment_uuid: "f1", attachment_file_name: "plan.png", attachment_obj_key: "k-f1", attachment_type: "image", attachment_size: 1024, attachment_created_at: at }
const reply = { comment_uuid: "r1", comment_text: "<p>Yes</p>", comment_by: by, comment_created_at: at }
const chat = { chat_uuid: "m1", chat_body_text: "<p>See the plan</p>", chat_from: by, chat_created_at: at, chat_attachments: [file], chat_comments: [reply], chat_comment_count: 1 }
const post = { post_uuid: "m1", post_text: "<p>See the plan</p>", post_by: by, post_created_at: at, post_attachments: [file], post_comments: [reply], post_comment_count: 1 }

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  mediaRequests.length = 0
  nav.push.mockClear()
})
afterEach(cleanup)

const noPages = { has: false, loading: false, load: () => {} }

describe.each([
  {
    name: "a channel's",
    list: channelList("c1"),
    row: post,
    // Split view: the other pane is another channel.
    address: "/app/channel/c9",
    thread: { channelUUID: "c1", postUUID: "m1" },
    phoneThread: "/app/channel/c1/m1",
    media: "/ch/getFile/c1/f1",
  },
  {
    name: "a DM's",
    list: dmList({ kind: "dm", id: getGroupingId(ME, "maya"), other: "maya" }),
    row: chat,
    address: "/app/chat/zed",
    thread: { chatUUID: "maya", chatMessageUUID: "m1" },
    phoneThread: "/app/chat/maya/m1",
    media: "/dm/getFile/maya/f1",
  },
  {
    name: "a group's",
    list: groupList("g1"),
    row: chat,
    address: "/app/chat/group/g9",
    thread: { groupUUID: "g1", chatMessageUUID: "m1" },
    phoneThread: "/app/chat/group/g1/m1",
    media: "/groupChat/getFile/g1/f1",
  },
].map((k) => [k.name, k] as const))("%s rows, while the address is another conversation's", (_, { list, row, address, thread, phoneThread, media: fileAddress }) => {
  const draw = async () => {
    nav.pathname = address
    const { Rows } = list
    await act(async () => {
      render(
        <Provider store={store}>
          <TooltipProvider>
            <Rows conversation={list.ref} rows={[row as never]} older={noPages as never} newer={noPages as never} toLatest={() => {}} />
          </TooltipProvider>
        </Provider>,
      )
    })
  }

  it("open their own thread and read their own files, on a computer", async () => {
    media.isMobile = false
    await draw()
    expect([...new Set(mediaRequests)]).toEqual([fileAddress])
    fireEvent.click(screen.getByRole("button", { name: /View thread/ }))
    expect(store.getState().rightPanel.rightPanelState.data).toEqual(expect.objectContaining(thread))
  })

  it("open their own thread and read their own files, on a phone (390)", async () => {
    media.isMobile = true
    await draw()
    expect([...new Set(mediaRequests)]).toEqual([fileAddress])
    fireEvent.click(screen.getByText("<p>See the plan</p>"))
    expect(nav.push).toHaveBeenCalledTimes(1)
    expect(nav.push).toHaveBeenCalledWith(phoneThread)
  })
})
