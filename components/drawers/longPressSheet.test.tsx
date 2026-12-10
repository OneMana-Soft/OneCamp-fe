import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type { PreviewApi } from "@/components/message/linkPreviewsBody"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// Design v3 chat, C61: the phone's long-press sheet lifts the pressed message
// above itself as a copy, offers six reactions and three tiles, and keeps Edit
// and Delete to the message's owner.
// Who may add a customer request (hooks/useIsMember) reads the signed-in profile: nobody here, so no request row.
vi.mock("@/hooks/useIsMember", () => ({ useIsMember: () => false, useMemberId: () => null }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))

const { MessageActionSheet, SHEET_EMOJIS } = await import("./messageActionSheet")
const { default: LinkPreviewsBody } = await import("@/components/message/linkPreviewsBody")

function sheet(extra: Record<string, unknown> = {}) {
  return render(
    <MessageActionSheet
      open
      onOpenChange={() => {}}
      preview={{ name: "Maya Chen", html: "<p>Added them under Decisions.</p>", createdAt: "2026-10-10T10:31:00Z" }}
      threadPath="/app/channel/c1/p1"
      laterTarget={{ itemType: "post", itemId: "p1", link: "/app/channel/c1/p1", title: "Added them" }}
      onReply={() => {}}
      onAddEmoji={() => {}}
      handleEmojiClick={() => {}}
      copyText={() => {}}
      editMessage={() => {}}
      deleteMessage={() => {}}
      messageText="Added them under Decisions."
      {...extra}
    />,
  )
}

describe("the long-press sheet", () => {
  afterEach(cleanup)

  it("lifts a copy of the pressed message above the sheet", () => {
    sheet()
    const copy = document.querySelector("[data-sheet-preview]")!
    expect(copy).toBeTruthy()
    expect(copy.textContent).toContain("Maya Chen")
    expect(copy.textContent).toContain("Added them under Decisions.")
    expect(copy.className).toContain("bottom-full")
  })

  it("offers six reactions, a picker, and the three tiles", () => {
    sheet()
    expect(SHEET_EMOJIS).toHaveLength(6)
    for (const e of SHEET_EMOJIS) expect(screen.getByRole("button", { name: `React with ${e.label}` })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Pick another reaction" })).toBeTruthy()
    for (const name of ["Thread", "Quote", "Save"]) expect(screen.getByRole("button", { name })).toBeTruthy()
  })

  // MC-77: the six were always the same six; they lead with your recent ones.
  it("leads its reactions with the ones you used last", async () => {
    const { noteReaction } = await import("@/lib/chat/recentReactions")
    noteReaction({ id: "fire", native: "🔥", name: "Fire" })
    try {
      const picked = vi.fn()
      sheet({ handleEmojiClick: picked })
      const names = screen.getAllByRole("button", { name: /^React with / }).map((b) => b.getAttribute("aria-label"))
      expect(names).toEqual(["React with Fire", "React with done", "React with looking", "React with nice work", "React with rocket", "React with celebrate"])
      screen.getByRole("button", { name: "React with Fire" }).click()
      expect(picked).toHaveBeenCalledWith("fire")
    } finally {
      localStorage.clear()
    }
  })

  // SD-5: Delete asks here, in the sheet, as a computer's More menu does; a
  // dialog opened half a second after the sheet had closed.
  it("asks before deleting, in the sheet, and deletes on Delete", async () => {
    const deleted = vi.fn()
    const closed = vi.fn()
    sheet({ isOwner: true, deleteMessage: deleted, onOpenChange: closed })
    fireEvent.click(screen.getByRole("button", { name: "Delete message" }))
    const ask = screen.getByRole("group", { name: "Delete this message?" })
    expect(ask.textContent).toContain("Delete for everyone?")
    expect(deleted).not.toHaveBeenCalled()

    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }))
    expect(screen.queryByRole("group", { name: "Delete this message?" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: "Delete message" }))
    fireEvent.click(within(screen.getByRole("group", { name: "Delete this message?" })).getByRole("button", { name: "Delete" }))
    expect(closed).toHaveBeenCalledWith(false)
    await waitFor(() => expect(deleted).toHaveBeenCalledTimes(1))
  })

  // The question takes the place of the row that asked it: the focus goes to
  // its Cancel, and back to the row when it's cancelled. It was left on the
  // removed row, so a keyboard or a screen reader lost its place in the sheet.
  it("moves the focus into the question, and back to Delete message on Cancel", () => {
    sheet({ isOwner: true })
    const row = screen.getByRole("button", { name: "Delete message" })
    row.focus()
    fireEvent.click(row)
    const ask = screen.getByRole("group", { name: "Delete this message?" })
    expect(document.activeElement).toBe(within(ask).getByRole("button", { name: "Cancel" }))

    fireEvent.click(within(ask).getByRole("button", { name: "Cancel" }))
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Delete message" }))
  })

  it("hides the owner's actions from everyone else", () => {
    sheet()
    expect(screen.queryByRole("button", { name: "Edit message" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Delete message" })).toBeNull()
    cleanup()
    sheet({ isOwner: true })
    expect(screen.getByRole("button", { name: "Edit message" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Delete message" }).className).toContain("text-danger-ink")
  })

  // chat P4: a message's link cards come off from its sheet on a phone, for
  // its sender or an admin (the server checks again); the cards hear the
  // sheet's event with the message's id. The sheet counts the cards drawn
  // for the message, not its links: a link with no card offers nothing.
  describe("Remove preview", () => {
    const withHtml = (html: string) => ({ name: "Maya Chen", html, createdAt: "2026-10-10T10:31:00Z" })
    const a = (url: string) => `<a href="${url}">${url}</a>`
    const card = async (url: string) => ({ data: { data: { url, fetched: true, title: `Launch of ${new URL(url).hostname}`, description: "" } } })

    /** The message's row as the page draws it: its cards, read through this server. */
    async function row(id: string, html: string, get: (url: string) => Promise<unknown> = card) {
      const api = { get: vi.fn((_path: string, config: { params: Record<string, string> }) => get(config.params.url)), post: vi.fn(async () => ({})) }
      render(<LinkPreviewsBody text={html} kind="post" id={id} api={api as unknown as PreviewApi} />)
      await waitFor(() => expect(document.querySelector("[data-card-skeleton]")).toBeNull())
    }

    it("offers it for the message's cards to its sender or an admin, and tells the cards", async () => {
      const { REMOVE_PREVIEWS_EVENT } = await import("@/lib/links/externalLinks")
      const two = `<p>${a("https://news.example/a")} ${a("https://blog.example/b")} ${a(`${window.location.origin}/app/task/1`)}</p>`
      await row("p1", two)
      expect(document.querySelectorAll('[data-previews-of="p1"] [data-link-preview]')).toHaveLength(2)
      sheet({ preview: withHtml(two), linkPreviewsOf: "p1" })
      expect(screen.queryByRole("button", { name: /Remove preview/ })).toBeNull()
      cleanup()
      const ours = `<p>${a(`${window.location.origin}/app/task/1`)}</p>`
      await row("p1", ours)
      sheet({ preview: withHtml(ours), linkPreviewsOf: "p1", isOwner: true })
      expect(screen.queryByRole("button", { name: /Remove preview/ })).toBeNull()
      cleanup()
      const one = `<p>${a("https://news.example/a")}</p>`
      await row("p2", one)
      sheet({ preview: withHtml(one), linkPreviewsOf: "p1", isAdmin: true })
      expect(screen.queryByRole("button", { name: /Remove preview/ })).toBeNull()
      cleanup()
      await row("p2", one)
      sheet({ preview: withHtml(one), linkPreviewsOf: "p2", isAdmin: true })
      expect(screen.getByRole("button", { name: "Remove preview" })).toBeTruthy()
      cleanup()
      const heard = vi.fn()
      window.addEventListener(REMOVE_PREVIEWS_EVENT, (e) => heard((e as CustomEvent<string>).detail))
      await row("p1", two)
      sheet({ preview: withHtml(two), linkPreviewsOf: "p1", isOwner: true, messageText: "a b ours" })
      fireEvent.click(screen.getByRole("button", { name: "Remove previews" }))
      await waitFor(() => expect(heard).toHaveBeenCalledWith("p1"))
    })

    it("offers none while an admin has previews switched off, or for a card that failed to load", async () => {
      const off = `<p>${a("https://off.example/a")}</p>`
      await row("p3", off, async (url) => ({ data: { data: { url, fetched: false, reason: "off" } } }))
      sheet({ preview: withHtml(off), linkPreviewsOf: "p3", isOwner: true })
      expect(screen.queryByRole("button", { name: /Remove preview/ })).toBeNull()
      cleanup()
      const down = `<p>${a("https://down.example/a")}</p>`
      await row("p4", down, () => Promise.reject(Object.assign(new Error("Request failed with status code 429"), { response: { status: 429 } })))
      sheet({ preview: withHtml(down), linkPreviewsOf: "p4", isOwner: true })
      expect(screen.queryByRole("button", { name: /Remove preview/ })).toBeNull()
    })
  })

  it("dims the page with the shared sheet's one scrim, no blur, and buzzes once", async () => {
    const { readFileSync } = await import("node:fs")
    const src = readFileSync("components/drawers/messageActionSheet.tsx", "utf8")
    // The shared sheet's scrim (32% ink, 55% black in dark), none of its own:
    // its own could stay over the page after an interrupted close (db2 F2).
    expect(src).toMatch(/<DrawerContent\b/)
    expect(src).not.toMatch(/Overlay|bg-black\//)
    expect(src).not.toMatch(/backdrop-blur/)
    // The long press that opened it buzzes through feedback() (mobile F3: impact).
    expect(src).toContain(`feedback("impact")`)
  })
})
