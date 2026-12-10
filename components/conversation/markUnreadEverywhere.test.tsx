import type React from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { routeReach } from "../../scripts/fluidity/reach.mjs"

// MARK UNREAD EVERYWHERE (slack-11, chat B27's tail). A message's More menu on
// a computer could mark it unread in a channel, a DM or a group; a phone's
// long press could not, a thread's reply could not anywhere, and Alt-click
// (Slack's, D-SD3) did nothing. One path now serves them all: in a
// conversation, the message and what follows it are unread again; on a
// thread's reply, the thread is, in Threads, for someone who follows it, and
// nobody else is offered a row that would do nothing.

const post = vi.fn()
const put = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: { post: (...a: unknown[]) => post(...a), put: (...a: unknown[]) => put(...a), get: vi.fn(async () => ({ data: {} })) },
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => null }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))
vi.mock("@/lib/conversation/readMoved", () => ({ applyReadMoved: vi.fn() }))
// What the person is told: every toast, with its action (Try again) when it has one.
const toasts = vi.fn()
vi.mock("@/hooks/use-toast", async (real) => ({
  ...(await real<typeof import("@/hooks/use-toast")>()),
  toast: (t: unknown) => {
    toasts(t)
    return { id: "t", dismiss: vi.fn(), update: vi.fn() }
  },
}))
// The lazy work, watched: whether a click loaded it at all.
const altClickWork = vi.fn()
vi.mock("@/components/conversation/markUnread", async (real) => {
  const m = await real<typeof import("@/components/conversation/markUnread")>()
  return { ...m, unreadOnAltClick: (...a: Parameters<typeof m.unreadOnAltClick>) => (altClickWork(...a), m.unreadOnAltClick(...a)) }
})
// Whether the reader follows thread p1, as its standing reads, and whether that standing is still loading.
let following = true
let followLoading = false
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => ({
    data: followLoading ? undefined : key.endsWith("/follow") ? { data: { root: "p1", following, follow: following ? "on" : "off" } } : undefined,
    isLoading: followLoading && key.endsWith("/follow"),
    mutate: vi.fn(),
  }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
vi.mock("@/lib/swrMutate", async (real) => ({
  ...(await real<typeof import("@/lib/swrMutate")>()),
  cachedData: (key: string) => (key.endsWith("/follow") ? { data: { root: "p1", following, follow: following ? "on" : "off" } } : undefined),
  appMutate: vi.fn(async () => undefined),
}))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { ChannelMessageLongPressDrawer } = await import("@/components/drawers/channelMessageLongPressDrawer")
const { ChatMessageLongPressDrawer } = await import("@/components/drawers/chatMessageLongPressDrawer")
const { GroupChatMessageLongPressDrawer } = await import("@/components/drawers/groupChatMessageLongPressDrawer")
const { PostCommentMessageLongPressDrawer } = await import("@/components/drawers/postCommentMessageLongPressDrawer")
const { DmChatCommentMessageLongPressDrawer } = await import("@/components/drawers/dmChatCommentMessageLongPressDrawer")
const { ComposerHost } = await import("@/components/conversation/ComposerHost")
const { MarkUnreadMenuItem, unreadScopeOf, useUnreadOnAltClick } = await import("@/components/conversation/desktopUnread")
const { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } = await import("@/components/ui/dropdown-menu")

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  following = true
  followLoading = false
  post.mockResolvedValue({ data: { data: { unread: 1, first_unread: "p1" } } })
  put.mockResolvedValue({ data: { data: { root: "p1", read: false } } })
})
afterEach(() => {
  cleanup()
  post.mockReset()
  put.mockReset()
  toasts.mockReset()
  altClickWork.mockReset()
})

const app = (ui: React.ReactNode) => render(<Provider store={store}>{ui}</Provider>)
const sheet = {
  drawerOpenState: true,
  setOpenState: vi.fn(),
  onAddEmoji: vi.fn(),
  copyTextToClipboard: vi.fn(),
  editMessage: vi.fn(),
  deleteMessage: vi.fn(),
  handleEmojiClick: vi.fn(),
}
const settle = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0))
})
/** The request went, once any lazy part it needs has come. */
const called = (spy: ReturnType<typeof vi.fn>, ...args: unknown[]) => vi.waitFor(() => expect(spy).toHaveBeenCalledWith(...args))
const THREAD = { in: { kind: "channel" as const, id: "ch1" }, root: "p1" }

describe("where Mark unread acts", () => {
  it("is the conversation for its messages and a thread's root, and the thread for a reply", () => {
    expect(unreadScopeOf({ kind: "channel", id: "ch1" }, "p2")).toEqual({ conversation: { kind: "channel", id: "ch1" } })
    expect(unreadScopeOf(THREAD, "p1")).toEqual({ conversation: { kind: "channel", id: "ch1" } })
    expect(unreadScopeOf(THREAD, "c1")).toEqual({ thread: "p1" })
    expect(unreadScopeOf(null, "p2")).toBeNull()
    expect(unreadScopeOf(THREAD, undefined)).toBeNull()
  })
})

describe("a phone's long press", () => {
  it("marks a channel's message unread from there", async () => {
    app(<ChannelMessageLongPressDrawer {...sheet} channelUUID="ch1" postUUID="p2" />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark unread" }))
    await called(post, "/conversations/channel/ch1/unread", { from: "p2" }, expect.anything())
  })

  it("marks a DM's message unread, in the DM the service names by both people", async () => {
    app(<ChatMessageLongPressDrawer {...sheet} otherUserUUID="maya" chatUUID="m2" />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark unread" }))
    await called(post, "/conversations/dm/maya%20me/unread", { from: "m2" }, expect.anything())
  })

  it("marks a group's message unread", async () => {
    app(<GroupChatMessageLongPressDrawer {...sheet} grpId="g1" chatUUID="m2" />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark unread" }))
    await called(post, "/conversations/group/g1/unread", { from: "m2" }, expect.anything())
  })

  it("marks a channel thread's reply's thread unread, for someone who follows it", async () => {
    app(<PostCommentMessageLongPressDrawer {...sheet} reply={{ root: "p1", id: "c1" }} />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark thread unread" }))
    await called(put, "/chat-threads/p1/read", { read: false }, expect.anything())
  })

  it("does the same on a DM thread's reply", async () => {
    app(<DmChatCommentMessageLongPressDrawer {...sheet} reply={{ root: "p1", id: "c1" }} />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark thread unread" }))
    await called(put, "/chat-threads/p1/read", { read: false }, expect.anything())
  })

  it("offers no row on a reply in a thread the reader doesn't follow", async () => {
    following = false
    app(<PostCommentMessageLongPressDrawer {...sheet} reply={{ root: "p1", id: "c1" }} />)
    await settle()
    expect(screen.queryByRole("button", { name: /unread/i })).toBeNull()
  })
})

describe("a thread's More menu on a computer", () => {
  const menu = (messageId: string) =>
    app(
      <ComposerHost target={THREAD}>
        <DropdownMenu open>
          <DropdownMenuTrigger>More</DropdownMenuTrigger>
          <DropdownMenuContent>
            <MarkUnreadMenuItem messageId={messageId} />
          </DropdownMenuContent>
        </DropdownMenu>
      </ComposerHost>,
    )

  it("marks a reply's thread unread", async () => {
    menu("c1")
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark thread unread" }))
    await called(put, "/chat-threads/p1/read", { read: false }, expect.anything())
  })

  it("marks the root unread in its channel", async () => {
    menu("p1")
    fireEvent.click(screen.getByRole("menuitem", { name: "Mark unread" }))
    await called(post, "/conversations/channel/ch1/unread", { from: "p1" }, expect.anything())
  })

  it("shows nothing on a reply in a thread the reader doesn't follow", () => {
    following = false
    menu("c1")
    expect(screen.queryByRole("menuitem", { name: /unread/i })).toBeNull()
  })
})

describe("Alt-click on a message (Slack's, D-SD3)", () => {
  function Row({ id, children }: { id: string; children?: React.ReactNode }) {
    const onClick = useUnreadOnAltClick(id)
    return (
      <div data-testid={id} onClick={onClick}>
        Words {children}
      </div>
    )
  }

  it("marks a channel's message unread from there", async () => {
    app(
      <ComposerHost target={{ kind: "channel", id: "ch1" }}>
        <Row id="p2" />
      </ComposerHost>,
    )
    fireEvent.click(screen.getByTestId("p2"), { altKey: true })
    await called(post, "/conversations/channel/ch1/unread", { from: "p2" }, expect.anything())
  })

  it("marks a followed thread unread from a reply", async () => {
    app(
      <ComposerHost target={THREAD}>
        <Row id="c1" />
      </ComposerHost>,
    )
    fireEvent.click(screen.getByTestId("c1"), { altKey: true })
    await called(put, "/chat-threads/p1/read", { read: false }, expect.anything())
  })

  it("leaves a plain click, and an Alt-click on a link, alone", async () => {
    app(
      <ComposerHost target={{ kind: "channel", id: "ch1" }}>
        <Row id="p2">
          <a href="#x">a link</a>
        </Row>
      </ComposerHost>,
    )
    fireEvent.click(screen.getByTestId("p2"))
    fireEvent.click(screen.getByText("a link"), { altKey: true })
    await settle()
    expect(post).not.toHaveBeenCalled()
  })
})

// When a mark fails (CR-706 F1): the person hears why, in the server's words
// when it gave some, and a failure that can pass (no answer, a server fault)
// offers Try again, as a doc's save does (DocSaveNotice).
const refused = (msg: string) => Object.assign(new Error("Request failed with status code 404"), { isAxiosError: true, response: { status: 404, data: { msg } } })
const unreached = () => Object.assign(new Error("Network Error"), { isAxiosError: true })
type Said = { title?: string; description?: string; action?: React.ReactElement<{ onClick?: () => void; altText?: string }> }
const lastToast = () => vi.waitFor(() => {
  expect(toasts).toHaveBeenCalled()
  return toasts.mock.calls.at(-1)?.[0] as Said
})

describe("a mark that fails", () => {
  it("says the server's words when it refuses, with no Try again", async () => {
    post.mockRejectedValueOnce(refused("Conversation not found"))
    app(<ChannelMessageLongPressDrawer {...sheet} channelUUID="ch1" postUUID="p2" />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark unread" }))
    const said = await lastToast()
    expect(said).toMatchObject({ title: "Couldn't mark it unread", description: "Conversation not found" })
    expect(said.action).toBeUndefined()
  })

  it("says it when no answer came, and Try again marks it once more", async () => {
    post.mockRejectedValueOnce(unreached())
    app(<ChannelMessageLongPressDrawer {...sheet} channelUUID="ch1" postUUID="p2" />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark unread" }))
    const said = await lastToast()
    expect(said.title).toBe("Couldn't mark it unread")
    expect(said.description).toMatch(/could not be reached/)
    expect(said.action?.props.altText).toBe("Try again")
    act(() => said.action?.props.onClick?.())
    await vi.waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect(post).toHaveBeenLastCalledWith("/conversations/channel/ch1/unread", { from: "p2" }, expect.anything())
  })

  it("says the server's words when a thread's mark is refused", async () => {
    put.mockRejectedValueOnce(refused("Thread not found"))
    app(<PostCommentMessageLongPressDrawer {...sheet} reply={{ root: "p1", id: "c1" }} />)
    fireEvent.click(await screen.findByRole("button", { name: "Mark thread unread" }))
    expect(await lastToast()).toMatchObject({ title: "Couldn't mark it unread", description: "Thread not found" })
  })
})

describe("a reply's Mark thread unread while its standing loads (CR-706 N5)", () => {
  it("is a busy row, as Follow thread is, not a row that pops in", async () => {
    followLoading = true
    app(<PostCommentMessageLongPressDrawer {...sheet} reply={{ root: "p1", id: "c1" }} />)
    const row = await screen.findByRole("button", { name: "Mark thread unread" })
    expect(row.getAttribute("aria-busy")).toBe("true")
    fireEvent.click(row)
    await settle()
    expect(put).not.toHaveBeenCalled()
  })
})

describe("an Alt-click with nowhere to mark (CR-706 N3)", () => {
  it("loads no work at all", async () => {
    function Bare() {
      const onClick = useUnreadOnAltClick("p2")
      return <div data-testid="bare" onClick={onClick} />
    }
    app(<Bare />)
    fireEvent.click(screen.getByTestId("bare"), { altKey: true })
    await settle()
    expect(altClickWork).not.toHaveBeenCalled()
  })
})

describe("task and doc comments, where there is nothing to mark", () => {
  it("reach none of Mark unread's code: only a conversation's list and thread panel hand it to a message", () => {
    for (const page of ["app/app/task/[task-id]/page.tsx", "app/app/doc/[doc-id]/comment/new/page.tsx", "app/app/doc/[doc-id]/comment/[thread-id]/page.tsx"]) {
      expect([...routeReach(page).keys()].filter((f) => /desktopUnread|useMarkUnread|markUnread\.ts/.test(f)), page).toEqual([])
    }
  })
})
