import type React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// A COMPUTER'S FORWARD CARRIES ITS MESSAGE'S KIND (CODE-REVIEWER-886 N1, the
// phone's side in components/drawers/forwardKinds.test). Forward in a message's
// More menu (and F, which opens the same row) names the message by its kind:
// a channel's post with its channel, a direct message's or a group's by its id.
// The dialog reads the preview by that kind's route, and forwards it by its id.
// A DM's row also names the other person (chatUUID), which is never the
// message forwarded.

type Req = { payload: Record<string, unknown> }
const { fetched, makeRequest } = vi.hoisted(() => ({
  // Every address the dialog reads, in order.
  fetched: [] as string[],
  makeRequest: vi.fn<(req: Req) => Promise<unknown>>(async () => ({})),
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    if (key) fetched.push(key)
    return { data: undefined, isLoading: false, isError: false }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useClientConfig", async (original) => ({ ...(await original<object>()), useFeature: () => true, useAIAvailable: () => true }))
vi.mock("@/components/conversation/pins/usePins", () => ({ usePins: () => ({ canPin: false, pins: [], byMessage: new Map(), status: "ready", retry: vi.fn(), setPin: vi.fn() }) }))
vi.mock("@/components/conversation/useThreadFollow", () => ({ useThreadFollow: () => ({ following: false, loading: false, label: "Follow thread", toggle: vi.fn() }) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/app/chat" }))
// The dialog's note without an editor, and its picker as one person to choose.
vi.mock("@/components/textInput/textInput", () => ({ default: () => <textarea aria-label="Note" /> }))
const MAYA = { id: "maya", name: "Maya Chen", type: "user" }
vi.mock("@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown", () => ({
  ForwardMessageDropdown: ({ onSelect }: { onSelect: (v: unknown[]) => void }) => <button type="button" onClick={() => onSelect([MAYA])}>Choose Maya</button>,
}))
vi.mock("@/components/message/MessagePreview", () => ({ MessagePreview: () => null }))

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { MessageDesktopHoverOptionsForMainChatAndChannel } = await import("./messageDesktopHoverOptionsForMainChatAndChannel")
const { ForwardMessage } = await import("@/components/dialog/forwardMessage")
const { rowIds } = await import("@/lib/conversation/rowIds")

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  makeRequest.mockClear()
  fetched.length = 0
})
afterEach(cleanup)

const app = (ui: React.ReactNode) => render(<Provider store={store}><TooltipProvider>{ui}</TooltipProvider></Provider>)

// The three routes a forward's preview is read by: only its own kind's is.
const PREVIEWS = ["/dm/getChatOnlyText/", "/groupChat/getChatOnlyText/", "/po/getOnlyPostText/"]

// What each list (components/channel, chat, groupChat: hoverOptionsConfig) and the thread panel's root hand the toolbar.
const rows = [
  ["a channel's post", { channelUUID: "c1", postUUID: "p1" }, {}, { preview: "/po/getOnlyPostText/c1/p1", sent: { fwd_channel_uuid: "c1", fwd_post_uuid: "p1", fwd_chat_uuid: "" } }],
  ["a channel thread's root, in its panel", { channelUUID: "c1", postUUID: "p1" }, { inThread: true }, { preview: "/po/getOnlyPostText/c1/p1", sent: { fwd_channel_uuid: "c1", fwd_post_uuid: "p1", fwd_chat_uuid: "" } }],
  ["a direct message", { chatUUID: "maya-uuid", chatMessageID: "m1", chatGrpID: "pair" }, {}, { preview: "/dm/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }],
  ["a group's message", { groupUUID: "g1", chatMessageID: "m1" }, {}, { preview: "/groupChat/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }],
  // A DM's or group's thread root, by the ids its panel hands (messageContent, by the thread it heads: FWD-1).
  ["a DM thread's root, in its panel", rowIds({ kind: "dm", id: "maya-uuid me", other: "maya-uuid" }, "m1"), { inThread: true }, { preview: "/dm/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }],
  ["a group thread's root, in its panel", rowIds({ kind: "group", id: "g1" }, "m1"), { inThread: true }, { preview: "/groupChat/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }],
] as const

describe("a computer's Forward, from a message's More menu", () => {
  for (const [what, ids, extra, want] of rows) {
    it(`on ${what}: the dialog reads the preview by the message's own kind, and forwards it by its id`, async () => {
      app(
        <div data-message-row="" tabIndex={0}>
          <div data-message-toolbar="">
            <MessageDesktopHoverOptionsForMainChatAndChannel
              setIsDropdownOpen={() => {}}
              {...ids}
              {...extra}
              messageText="<p>The launch notes are in.</p>"
              authorName="Maya Chen"
              editMessage={() => {}}
              deleteMessage={() => {}}
              isOwner={false}
              onReactionSelect={() => {}}
            />
          </div>
        </div>,
      )
      fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" })
      const menu = await screen.findByRole("menu")
      await act(async () => void fireEvent.click(menu.querySelector<HTMLElement>('[data-action="forward"]')!))
      const { isOpen, data } = store.getState().ui.forwardMessage
      expect(isOpen).toBe(true)
      cleanup()
      fetched.length = 0
      app(<ForwardMessage source={data!} open onOpenChange={() => {}} />)
      expect(fetched.filter((key) => PREVIEWS.some((route) => key.startsWith(route)))).toEqual([want.preview])
      fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
      await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Forward" })))
      expect(makeRequest).toHaveBeenCalledTimes(1)
      expect(makeRequest.mock.calls[0][0].payload).toEqual(expect.objectContaining({ ...want.sent, fwd_list: [MAYA] }))
    })
  }

  it("offers no Forward on a message it can't name (a thread's reply)", async () => {
    app(
      <div data-message-row="" tabIndex={0}>
        <div data-message-toolbar="">
          <MessageDesktopHoverOptionsForMainChatAndChannel
            setIsDropdownOpen={() => {}}
            channelUUID="c1"
            commentUUID="r1"
            inThread
            messageText="<p>Agreed.</p>"
            editMessage={() => {}}
            deleteMessage={() => {}}
            isOwner={false}
            onReactionSelect={() => {}}
          />
        </div>
      </div>,
    )
    fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" })
    const menu = await screen.findByRole("menu")
    expect(menu.querySelector('[data-action="forward"]')).toBeNull()
  })
})
