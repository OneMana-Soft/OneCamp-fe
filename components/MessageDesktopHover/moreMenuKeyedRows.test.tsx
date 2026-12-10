import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import type { Target } from "@/lib/conversation/types"

// A key acts on a focused message through its More menu, only where the menu draws its row (slack-11 H4,
// CODE-REVIEWER-806 F2): Pin and Mark unread draw nothing for someone who may not pin, or on a reply in a
// thread they don't follow, so the More trigger is handed their rows only where they draw, and P or U
// then opens nothing. The rule is the rows' own (PinMenuItem, desktopUnread), read in one place.

vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined }), useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }) }))
vi.mock("@/hooks/useClientConfig", async (original) => ({ ...(await original<object>()), useFeature: () => true, useAIAvailable: () => true }))

let canPin = false
vi.mock("@/components/conversation/pins/usePins", () => ({
  usePins: () => ({ canPin, pins: [], byMessage: new Map(), status: "ready", retry: vi.fn(), setPin: vi.fn() }),
}))
let following = false
vi.mock("@/components/conversation/useThreadFollow", () => ({
  useThreadFollow: () => ({ following, loading: false, label: following ? "Unfollow thread" : "Follow thread", toggle: vi.fn() }),
}))

const { TooltipProvider } = await import("@/components/ui/tooltip")
const { ComposerHost } = await import("@/components/conversation/ComposerHost")
const { MarkUnreadMenuItem } = await import("@/components/conversation/desktopUnread")
const { default: store } = await import("@/store/store")
const { MessageDesktopHoverOptionsForMainChatAndChannel } = await import("./messageDesktopHoverOptionsForMainChatAndChannel")
const { loadMessageKeys } = await import("@/components/conversation/useMessageFocus")
const { messageKeyDown } = await loadMessageKeys()

const CHANNEL: Target = { kind: "channel", id: "c1" }
const THREAD: Target = { in: CHANNEL, root: "p0" }

/** A focused message's row with its toolbar: a channel's post, or a reply in a thread's panel. */
function focusRow(target: Target, ids: { postUUID?: string; commentUUID?: string }) {
  render(
    <Provider store={store}>
      <TooltipProvider>
        <ComposerHost target={target}>
          <div data-message-row="" tabIndex={0}>
            <div data-message-toolbar="">
              <MessageDesktopHoverOptionsForMainChatAndChannel
                setIsDropdownOpen={() => {}}
                channelUUID="c1"
                {...ids}
                messageText="<p>Room booked for Thursday.</p>"
                authorName="Maya Chen"
                onReply={() => {}}
                editMessage={() => {}}
                deleteMessage={() => {}}
                isOwner={false}
                onReactionSelect={() => {}}
                unreadItem={MarkUnreadMenuItem}
              />
            </div>
          </div>
        </ComposerHost>
      </TooltipProvider>
    </Provider>,
  )
  const row = document.querySelector<HTMLElement>("[data-message-row]")!
  row.focus()
  return row
}

const offered = () => screen.getByRole("button", { name: "More actions" }).dataset.actions?.split(" ") ?? []
const press = (row: HTMLElement, key: string) => act(() => void messageKeyDown(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }), row))
const settle = () => act(() => new Promise((r) => setTimeout(r, 100)))

describe("a message's keyed More rows are offered only where the menu draws them", () => {
  afterEach(() => {
    cleanup()
    canPin = false
    following = false
  })

  it("P opens nothing for someone who may not pin, and the Pin row for someone who may", async () => {
    const theirs = focusRow(CHANNEL, { postUUID: "p1" })
    expect(offered(), "no Pin row: the trigger isn't handed one").not.toContain("pin")
    press(theirs, "p")
    await settle()
    expect(screen.queryByRole("menu"), "P opens no menu").toBeNull()
    cleanup()
    canPin = true
    const pinnable = focusRow(CHANNEL, { postUUID: "p1" })
    expect(offered()).toContain("pin")
    press(pinnable, "p")
    const menu = await screen.findByRole("menu")
    expect(menu.querySelector('[data-action="pin"]')?.textContent).toContain("Pin to this channel")
  })

  it("U opens nothing on a reply in a thread you don't follow, and Mark thread unread on one you do", async () => {
    const reply = focusRow(THREAD, { commentUUID: "r1" })
    expect(offered(), "no Mark unread row: the trigger isn't handed one").not.toContain("unread")
    press(reply, "u")
    await settle()
    expect(screen.queryByRole("menu"), "U opens no menu").toBeNull()
    cleanup()
    following = true
    const followed = focusRow(THREAD, { commentUUID: "r1" })
    expect(offered()).toContain("unread")
    press(followed, "u")
    const menu = await screen.findByRole("menu")
    expect(menu.querySelector('[data-action="unread"]')?.textContent).toContain("Mark thread unread")
  })

  it("U on a channel's post is its Mark unread, which every post there offers", async () => {
    const post = focusRow(CHANNEL, { postUUID: "p1" })
    expect(offered()).toContain("unread")
    press(post, "u")
    const menu = await screen.findByRole("menu")
    expect(menu.querySelector('[data-action="unread"]')?.textContent).toContain("Mark unread")
  })
})
