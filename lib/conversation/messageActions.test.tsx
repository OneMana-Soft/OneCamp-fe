import { useRef } from "react"
import { createRoot } from "react-dom/client"
import { Provider } from "react-redux"
import { configureStore } from "@reduxjs/toolkit"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"

// A message's actions are registered once (lib/conversation/messageActions,
// slack-11 H4): the computer's More menu, the phone's long-press sheet and the
// keys draw their words and their rule from the same rows, and a key acts only
// where the menu would let the person act.
// A member (hooks/useIsMember): the request row is drawn where the message can be quoted.
vi.mock("@/hooks/useIsMember", () => ({ useIsMember: () => true, useMemberId: () => "2f6b6c3a-1d8e-4c55-9a0b-7c1e2d3f4a5b" }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/hooks/useCopyToClipboard", () => ({ useCopyToClipboard: () => ({ copy: vi.fn() }) }))
vi.mock("@/hooks/useLater", () => ({ useSavedEntry: () => undefined, useLaterActions: () => ({ save: vi.fn(async () => {}), remove: vi.fn(async () => {}) }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: () => <span data-face="" /> }))
vi.mock("@/components/conversation/pins/usePins", () => ({ usePins: () => ({ canPin: true, byMessage: new Map(), setPin: vi.fn() }) }))
vi.mock("@/components/conversation/useThreadFollow", () => ({ useThreadFollow: () => ({ following: false, loading: false, label: "Follow thread", toggle: vi.fn() }) }))

const { canDo } = await import("@/lib/conversation/messageActions")
const { MESSAGE_WORDS } = await import("@/lib/conversation/messageWords")
const { default: MessageDesktopDropdown } = await import("@/components/MessageDesktopHover/MessageDesktopDropdown")
const { MessageActionSheet, PHONE_WORDS } = await import("@/components/drawers/messageActionSheet")
const { loadMessageKeys, useMessageFocus } = await import("@/components/conversation/useMessageFocus")
const { MESSAGE_KEYS } = await import("@/components/conversation/messageFocusKeys")
// The keys' own chunk, loaded before any list mounts, so a list binds at once.
const { MESSAGE_FOCUS_ROWS, messageKeyRows, messageKeyDown } = await loadMessageKeys()
const { pageGroups } = await import("@/lib/shortcuts/pageGroups")
const { useAppKeys } = await import("@/hooks/useAppKeys")

/** Every registered action as each surface reads it: the menu's words and rule, the phone's words, its keys; a slot draws its own words. */
type Id = keyof typeof MESSAGE_WORDS
const TOOLBAR: Id[] = ["thread", "react", "save"]
const SLOTS: Id[] = ["save", "pin", "unread", "follow"]
const MESSAGE_ACTIONS = (Object.keys(MESSAGE_WORDS) as Id[]).map((id) => ({
  id,
  label: MESSAGE_WORDS[id],
  phone: PHONE_WORDS[id],
  keys: MESSAGE_KEYS[id],
  where: TOOLBAR.includes(id) ? "toolbar" : "menu",
  slot: SLOTS.includes(id),
  isEnabled: (c: Parameters<typeof canDo>[1]) => canDo(id, c),
}))

/** A conversation's list, bound to the message keys. */
function List() {
  const ref = useRef<HTMLDivElement>(null)
  useMessageFocus(ref, true)
  return <div ref={ref} />
}

afterEach(cleanup)

// A page's message keys take the Go-to chord and the keys list from the layout at run time: they ask
// (APP_KEYS_ASK) and the layout's useAppKeys answers (since 6812a34e0); with no layout up the list shows
// no group. So a computer's layout is up for this whole file, in its own root that the per-test cleanup
// leaves alone, answering through the layout's own hook. Its side of the hand-off is held by useAppKeys.test.
function Layout() {
  useAppKeys(true)
  return null
}
const layout = createRoot(document.createElement("div"))
beforeAll(() => {
  act(() => layout.render(<Provider store={configureStore({ reducer: () => ({}) })}><Layout /></Provider>))
})
afterAll(() => {
  act(() => layout.unmount())
})

const later = { itemType: "post" as const, itemId: "p1", link: "/app/channel/c1/p1", title: "Launch", context: "#launch" }

function Menu({ isOwner, isAdmin, edit = vi.fn(), del = vi.fn() }: { isOwner: boolean; isAdmin?: boolean; edit?: () => void; del?: () => void }) {
  return (
    <div data-message-row="" tabIndex={0}>
      <div data-message-toolbar="">
        <MessageDesktopDropdown
          setIsDropdownOpen={() => {}}
          isOwner={isOwner}
          isAdmin={isAdmin}
          editMessage={edit}
          deleteMessage={del}
          onReply={() => {}}
          onForward={() => {}}
          onMakeTask={() => {}}
          onAddRequest={() => {}}
          link="/app/channel/c1/p1"
          laterTarget={later}
          messageText="<p>Launch at nine</p>"
          pinSlot={<DropdownMenuItem>Pin message</DropdownMenuItem>}
          unreadSlot={<DropdownMenuItem>Mark unread</DropdownMenuItem>}
          followSlot={<DropdownMenuItem>Follow thread</DropdownMenuItem>}
        />
      </div>
    </div>
  )
}

const openMenu = async () => {
  fireEvent.keyDown(screen.getByRole("button", { name: "More actions" }), { key: "Enter" })
  return screen.findByRole("menu")
}

const words = (el: Element) => el.textContent?.replace(/\s+/g, " ").trim()

describe("a message's actions, registered once", () => {
  it("the More menu draws every menu row, by its words", async () => {
    render(<Menu isOwner isAdmin />)
    const menu = await openMenu()
    for (const row of MESSAGE_ACTIONS.filter((r) => r.where === "menu")) {
      const el = menu.querySelector(`[data-action="${row.id}"]`)
      expect(el, row.id).not.toBeNull()
      if (!row.slot) expect(words(el!), row.id).toBe(row.label)
    }
  })

  it("the phone's sheet draws every row the More menu and the toolbar do, by the same words", () => {
    render(
      <MessageActionSheet
        open
        onOpenChange={() => {}}
        threadPath="/app/channel/c1/p1"
        forwardPath="/app/forward/p1"
        laterTarget={later}
        onReply={() => {}}
        onAddEmoji={() => {}}
        handleEmojiClick={() => {}}
        makeTask={() => {}}
        copyText={() => {}}
        editMessage={() => {}}
        deleteMessage={() => {}}
        isOwner
        messageText="<p>Launch at nine</p>"
        pin={{ conversation: { kind: "channel", id: "c1" }, messageId: "p1" }}
        followRoot="p1"
        unread={{ label: "Mark unread", run: () => {} }}
      />,
    )
    const sheet = document.querySelector("[data-message-sheet]")!
    for (const row of MESSAGE_ACTIONS) {
      const el = sheet.querySelector(`[data-action="${row.id}"]`)
      expect(el, row.id).not.toBeNull()
      if (!row.slot) expect(words(el!) || el!.getAttribute("aria-label"), row.id).toBe(row.phone ?? row.label)
    }
  })

  it("the shortcuts dialog lists every keyed row, by the menu's words", () => {
    const listed = messageKeyRows((k) => k)
    const keyed = MESSAGE_ACTIONS.filter((r) => r.keys?.length)
    expect(keyed.map((r) => r.id).sort()).toEqual(["delete", "edit", "forward", "pin", "react", "remind", "save", "thread", "unread"])
    expect(listed.map((r) => r.does)).toEqual(keyed.map((r) => r.label))
  })

  it("the rule is the menu's: edit is the author's, delete the author's or an admin's", () => {
    const can = (id: string, c: { isOwner: boolean; isAdmin?: boolean }) => MESSAGE_ACTIONS.find((r) => r.id === id)!.isEnabled({ ...c, has: {} })
    expect([can("edit", { isOwner: true }), can("edit", { isOwner: false, isAdmin: true })]).toEqual([true, false])
    expect([can("delete", { isOwner: false }), can("delete", { isOwner: false, isAdmin: true })]).toEqual([false, true])
  })

  it("E edits your own message through the menu's own Edit", async () => {
    const edit = vi.fn()
    render(<Menu isOwner edit={edit} />)
    const row = document.querySelector<HTMLElement>("[data-message-row]")!
    row.focus()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }), row))
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1))
  })

  it("a disabled row's key does nothing: E on someone else's message, Delete without the right", async () => {
    const edit = vi.fn()
    const del = vi.fn()
    render(<Menu isOwner={false} edit={edit} del={del} />)
    const row = document.querySelector<HTMLElement>("[data-message-row]")!
    row.focus()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }), row))
    await new Promise((r) => setTimeout(r, 50))
    // Each key on its own: a second press of More would close what the first opened.
    expect(screen.queryByRole("menu"), "E opens no menu").toBeNull()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }), row))
    await new Promise((r) => setTimeout(r, 50))
    expect(edit).not.toHaveBeenCalled()
    expect(screen.queryByRole("menu")).toBeNull()
    expect(screen.queryByText("Delete for everyone?")).toBeNull()
  })

  it("Delete opens the menu at its own question, for the author", async () => {
    render(<Menu isOwner />)
    const row = document.querySelector<HTMLElement>("[data-message-row]")!
    row.focus()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }), row))
    expect(await screen.findByRole("group", { name: "Delete this message?" })).toBeTruthy()
  })

  // A Mac's delete key sends Backspace (as calendar/planWeek, block-commands, rangePiece and mindMap take it).
  it("Backspace is Delete too: the author's message opens at its question, someone else's opens nothing, and the keys list says both", async () => {
    expect(messageKeyRows().find((r) => r.does === MESSAGE_WORDS.delete)?.keys).toBe("Delete or Backspace")
    render(<Menu isOwner={false} />)
    const theirs = document.querySelector<HTMLElement>("[data-message-row]")!
    theirs.focus()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }), theirs))
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole("menu"), "someone else's message: Backspace opens nothing").toBeNull()
    cleanup()
    render(<Menu isOwner />)
    const mine = document.querySelector<HTMLElement>("[data-message-row]")!
    mine.focus()
    act(() => void messageKeyDown(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }), mine))
    expect(await screen.findByRole("group", { name: "Delete this message?" })).toBeTruthy()
  })

  it("a touch phone's keys never fire", () => {
    const edit = vi.fn()
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      render(<Menu isOwner edit={edit} />)
      const row = document.querySelector<HTMLElement>("[data-message-row]")!
      row.focus()
      expect(messageKeyDown(new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true }), row)).toBe(false)
    } finally {
      window.matchMedia = mm
    }
  })

  // The shell's shortcuts list takes them from the conversation, so only a conversation's page carries the rows.
  it("lists its keys in the shortcuts list while a conversation is up: one Message group in split view, none once both close or on a touch phone", () => {
    const titles = () => pageGroups().map((g) => g.title)
    const view = render(
      <>
        <List />
        <List />
      </>,
    )
    expect(titles()).toEqual(["Message"])
    expect(pageGroups()[0].rows).toEqual([...MESSAGE_FOCUS_ROWS, ...messageKeyRows()])
    view.rerender(<List />)
    expect(titles()).toEqual(["Message"])
    view.unmount()
    expect(titles()).toEqual([])
    const mm = window.matchMedia
    window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
    try {
      render(<List />)
      expect(titles()).toEqual([])
    } finally {
      window.matchMedia = mm
    }
  })
})
