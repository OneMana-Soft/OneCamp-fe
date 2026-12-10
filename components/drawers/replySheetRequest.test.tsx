import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// Add as a request on a phone (linear-25): a thread's reply, long-pressed on its thread's page, is quoted as the
// comment it is, with that page as its way back; the sheet quotes a message, a chat message and a comment each by
// its own kind (a comment once went as a chat message), and nothing else. Members only.

const h = vi.hoisted(() => ({ member: true }))
vi.mock("@/hooks/useIsMember", () => ({ useIsMember: () => h.member, useMemberId: () => (h.member ? "me" : null) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/app/channel/c1/p1" }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))
vi.mock("@/components/conversation/sheetUnread", () => ({ useSheetUnread: () => null }))

const { ReplySheet } = await import("./postCommentMessageLongPressDrawer")
const { quotedOf } = await import("./messageActionSheet")
const store = (await import("@/store/store")).default

const reply = (extra: Record<string, unknown> = {}) =>
  render(
    <ReplySheet
      drawerOpenState
      setOpenState={() => {}}
      onAddEmoji={() => {}}
      copyTextToClipboard={() => {}}
      editMessage={() => {}}
      deleteMessage={() => {}}
      handleEmojiClick={() => {}}
      reply={{ root: "p1", id: "r1" }}
      html="<p>Globex wants it in German too.</p>"
      {...extra}
    />,
  )

beforeEach(() => {
  h.member = true
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe("Add as a request from a phone's sheet", () => {
  it("quotes a thread's reply as the comment it is, its thread's page the way back", async () => {
    const dispatch = vi.spyOn(store, "dispatch")
    reply()
    fireEvent.click(screen.getByRole("button", { name: "Add as a request" }))
    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          payload: { key: "customerRequest", data: { html: "<p>Globex wants it in German too.</p>", message: { commentUUID: "r1", link: "/app/channel/c1/p1" } } },
        }),
      ),
    )
  })

  it("is offered to members only", () => {
    h.member = false
    reply()
    expect(screen.getByRole("button", { name: "Copy text" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Add as a request" })).toBeNull()
  })

  it("quotes a message, a chat message and a comment each by its own kind, and nothing else", () => {
    const at = (itemType: "post" | "chat" | "comment" | "task") => quotedOf({ itemType, itemId: "x1", link: "/app/x", title: "X" }, "<p>X</p>")
    expect(at("post")).toEqual({ html: "<p>X</p>", message: { postUUID: "x1", link: "/app/x" } })
    expect(at("chat")).toEqual({ html: "<p>X</p>", message: { chatMessageID: "x1", link: "/app/x" } })
    expect(at("comment")).toEqual({ html: "<p>X</p>", message: { commentUUID: "x1", link: "/app/x" } })
    expect(at("task")).toBeNull()
    expect(quotedOf(null)).toBeNull()
  })
})
