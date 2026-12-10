import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { Provider } from "react-redux"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// A THREAD'S FILES ARE READ FROM ITS OWN CONVERSATION (UX review 7 Dec, A4).
// A DM thread's replies read their files from the channel endpoint with the
// panel's channelUUID, which a DM's panel doesn't have: /ch/getFile/undefined,
// and every photo in a DM thread failed to load. The endpoint's name alone
// (app/chatStacks.test.ts) doesn't hold it: the id after it must be the
// thread's own conversation, in each kind's panel, for the root and the
// replies. The panels draw as the app draws them; the requests are counted.

const { answers, mediaRequests } = vi.hoisted(() => ({ answers: {} as Record<string, unknown>, mediaRequests: [] as string[] }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => ({ isLoading: false, isError: undefined, mutate: () => {}, lastRequestStartedAt: 1, ...(answers[url.split("/").pop() || ""] as object) }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: ME, user_name: "Sam Rivera" } } }),
  // A file's address is asked for as it draws: that request is what this test reads.
  useMediaFetch: (url: string) => {
    if (url) mediaRequests.push(url)
    return { data: undefined, isLoading: true, error: undefined, mutate: () => {} }
  },
}))
// The box reads its conversation's command catalog as it draws (LazyCommandSurface).
vi.mock("@/services/commandService", () => ({ fetchCommandCatalog: async () => ({ commands: [] }) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ isSubmitting: false, makeRequest: async () => ({}) }) }))
vi.mock("@/hooks/useUploadFile", () => ({ useUploadFile: () => ({}) }))
// The body as the editor would be given it, without an editor.
vi.mock("@/components/textInput/textInput", () => ({ default: ({ content }: { content?: string }) => <div>{content}</div> }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKind: () => undefined, useBotKindMap: () => ({}) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => ({}) }))
vi.mock("@/components/MessageDesktopHover/messageDesktopHoverOptionsForMainChatAndChannel", () => ({
  MessageDesktopHoverOptionsForMainChatAndChannel: () => null,
  primeMoreMenu: () => {},
}))
vi.mock("@/lib/utils/useInternalLinkRouter", () => ({ useInternalLinkRouter: () => undefined }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/app/home" }))
vi.mock("@/components/message/AgentResultCards", () => ({ AgentResultCards: () => null }))
vi.mock("@/components/message/WorkLinkCards", () => ({ WorkLinkCards: () => null }))
vi.mock("@/components/rightPanel/rightPanelHeader", () => ({ RightPanelHeader: () => <header>Thread</header> }))
vi.mock("@/components/ai/ThreadSummaryButton", () => ({ ThreadSummaryButton: () => null }))
vi.mock("@/components/ai/AgentWorkStrip", () => ({ AgentWorkStrip: () => null }))

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { openRightPanel } = await import("@/store/slice/desktopRightPanelSlice")
const { ChannelComments } = await import("@/components/rightPanel/channelComments")
const { ChatComments } = await import("@/components/rightPanel/chatComments")
const { GroupChatComments } = await import("@/components/rightPanel/groupChatComments")

const ME = "5a000000-0000-4000-8000-0000000000aa"
const CH = "c0ffee00-0000-4000-8000-000000000001"
const MAYA = "a11ce000-0000-4000-8000-00000000000a"
const GRP = "9a0b0000-0000-4000-8000-0000000000aa"
const ROOT = "5007a000-0000-4000-8000-00000000000a"
const REPLY = "5007a000-0000-4000-8000-00000000000b"
const by = { user_uuid: MAYA, user_name: "Maya Chen" }
const file = (uuid: string) => ({ attachment_uuid: uuid, attachment_file_name: `${uuid}.png`, attachment_obj_key: `k-${uuid}`, attachment_type: "image", attachment_size: 1024, attachment_created_at: "2026-12-08T09:00:00Z" })
const reply = { comment_uuid: REPLY, comment_text: "<p>Here</p>", comment_by: by, comment_created_at: "2026-12-08T09:05:00Z", comment_attachments: [file("f-reply")] }

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  mediaRequests.length = 0
})
afterEach(cleanup)

describe.each([
  {
    name: "a channel's thread",
    view: <ChannelComments />,
    panel: { channelUUID: CH, postUUID: ROOT },
    root: { post_uuid: ROOT, post_text: "<p>Plan</p>", post_by: by, post_created_at: "2026-12-08T09:00:00Z", post_attachments: [file("f-root")], post_comments: [reply] },
    media: `/ch/getFile/${CH}`,
  },
  {
    name: "a DM's thread",
    view: <ChatComments />,
    panel: { chatUUID: MAYA, chatMessageUUID: ROOT },
    root: { chat_uuid: ROOT, chat_body_text: "<p>Plan</p>", chat_from: by, chat_created_at: "2026-12-08T09:00:00Z", chat_attachments: [file("f-root")], chat_comments: [reply] },
    media: `/dm/getFile/${MAYA}`,
  },
  {
    name: "a group's thread",
    view: <GroupChatComments />,
    panel: { groupUUID: GRP, chatMessageUUID: ROOT },
    root: { chat_uuid: ROOT, chat_body_text: "<p>Plan</p>", chat_from: by, chat_created_at: "2026-12-08T09:00:00Z", chat_attachments: [file("f-root")], chat_comments: [reply] },
    media: `/groupChat/getFile/${GRP}`,
  },
].map((k) => [k.name, k] as const))("%s in the side panel", (_, { view, panel, root, media }) => {
  it("reads the root's and each reply's files from its own conversation", async () => {
    answers[ROOT] = { data: { data: root } }
    store.dispatch(openRightPanel(panel))
    await act(async () => {
      render(<Provider store={store}><TooltipProvider>{view}</TooltipProvider></Provider>)
    })
    expect([...new Set(mediaRequests)].sort()).toEqual([`${media}/f-reply`, `${media}/f-root`])
  })
})
