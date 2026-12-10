import type React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// A PHONE'S FORWARD CARRIES ITS MESSAGE'S KIND (CODE-REVIEWER-886 N1). A group's
// message, forwarded from its sheet, opened the forward page as a direct
// message's: the page read its preview by the direct message's route, which lets
// in only the sender and the one they wrote to, so every other member of the
// group read "Couldn't load the message preview". Each of the six sheets that
// offer Forward (a channel's, a DM's and a group's, in the list and on a thread's
// own page) opens the page for its own kind, which reads the preview by that
// kind's route and forwards the message by its id.

type Req = { payload: Record<string, unknown> }
const { router, params, fetched, makeRequest } = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
  params: {} as Record<string, string>,
  // Every address the page reads, in order.
  fetched: [] as string[],
  makeRequest: vi.fn<(req: Req) => Promise<unknown>>(async () => ({})),
}))
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/app/chat", useParams: () => params }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    if (key) fetched.push(key)
    return { data: undefined, isLoading: false, isError: false, mutate: vi.fn() }
  },
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
// The page's note without an editor, and its picker as one person to choose.
vi.mock("@/components/textInput/textInput", () => ({ default: () => <textarea aria-label="Note" /> }))
const MAYA = { id: "maya", name: "Maya Chen", type: "user" }
vi.mock("@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown", () => ({
  ForwardMessageDropdown: ({ onSelect }: { onSelect: (v: unknown[]) => void }) => <button type="button" onClick={() => onSelect([MAYA])}>Choose Maya</button>,
}))
vi.mock("@/components/message/MessagePreview", () => ({ MessagePreview: () => null }))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { ChannelMessageLongPressDrawer } = await import("./channelMessageLongPressDrawer")
const { ChatMessageLongPressDrawer } = await import("./chatMessageLongPressDrawer")
const { GroupChatMessageLongPressDrawer } = await import("./groupChatMessageLongPressDrawer")
const { PostMessageLongPressDrawer } = await import("./postMessageLongPressDrawer")
const { DmChatMessageLongPressDrawer } = await import("./dmChatMessageLongPressDrawer")
const { DmGroupChatMessageLongPressDrawer } = await import("./dmGroupChatMessageLongPressDrawer")
const { default: ForwardPage } = await import("@/app/app/forward/[forward-type]/[forward-id]/page")

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  router.push.mockClear()
  makeRequest.mockClear()
  fetched.length = 0
})
afterEach(cleanup)

const app = (ui: React.ReactNode) => render(<Provider store={store}>{ui}</Provider>)

/** What UnifiedUIManager hands every sheet, whatever it is. */
const common = {
  drawerOpenState: true,
  setOpenState: vi.fn(),
  onAddEmoji: vi.fn(),
  copyTextToClipboard: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  handleEmojiClick: vi.fn(),
  messageText: "<p>The launch notes are in.</p>",
}

// The three routes a forward's preview is read by: only its own kind's is.
const PREVIEWS = ["/dm/getChatOnlyText/", "/groupChat/getChatOnlyText/", "/po/getOnlyPostText/"]
const POST = { preview: "/po/getOnlyPostText/c1/p1", sent: { fwd_channel_uuid: "c1", fwd_post_uuid: "p1", fwd_chat_uuid: "" } }
const DM = { preview: "/dm/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }
const GROUP = { preview: "/groupChat/getChatOnlyText/m1", sent: { fwd_channel_uuid: "", fwd_post_uuid: "", fwd_chat_uuid: "m1" } }

const sheets = [
  ["a channel's list", <ChannelMessageLongPressDrawer key="c" {...common} channelUUID="c1" postUUID="p1" />, POST],
  ["a DM's list", <ChatMessageLongPressDrawer key="d" {...common} chatUUID="m1" otherUserUUID="maya" />, DM],
  ["a group's list", <GroupChatMessageLongPressDrawer key="g" {...common} chatUUID="m1" grpId="g1" />, GROUP],
  ["a channel thread's page", <PostMessageLongPressDrawer key="ct" {...common} channelUUID="c1" postUUID="p1" />, POST],
  ["a DM thread's page", <DmChatMessageLongPressDrawer key="dt" {...common} chatUUID="m1" otherUserUUID="maya" />, DM],
  ["a group thread's page", <DmGroupChatMessageLongPressDrawer key="gt" {...common} chatUUID="m1" grpId="g1" />, GROUP],
] as const

describe("a phone's Forward, from each sheet that offers it", () => {
  for (const [where, sheet, want] of sheets) {
    it(`from ${where}: the page reads the preview by the message's own kind, and forwards it by its id`, async () => {
      app(sheet)
      fireEvent.click(document.querySelector<HTMLElement>('[data-message-sheet] [data-action="forward"]')!)
      expect(router.push).toHaveBeenCalledTimes(1)
      const [type, id] = String(router.push.mock.calls[0][0]).replace(/^\/app\/forward\//, "").split("/")
      cleanup()
      fetched.length = 0
      params["forward-type"] = type
      params["forward-id"] = id
      app(<ForwardPage />)
      expect(fetched.filter((key) => PREVIEWS.some((route) => key.startsWith(route)))).toEqual([want.preview])
      fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Forward" }))
      })
      expect(makeRequest).toHaveBeenCalledTimes(1)
      expect(makeRequest.mock.calls[0][0].payload).toEqual(expect.objectContaining({ ...want.sent, fwd_list: [MAYA] }))
    })
  }
})
