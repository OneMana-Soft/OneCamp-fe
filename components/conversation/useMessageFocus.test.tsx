import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// A conversation's message keys come in their own chunk (slack-11 H4): the list is a Tab stop from the
// start, and a focus or a key in the conversation asks for the keys (so does the page's first quiet moment).
// What comes while the chunk is on its way is handled as it binds, and a chunk that didn't come is asked
// for again on the next focus or key (CODE-REVIEWER-806 F4). An empty conversation's list is no Tab stop:
// nothing in it takes focus (F1).

/** Each ask for the keys' chunk waits here until the case lets it come (go) or fails it (offline). */
const asks: { go: () => void; fail: () => void }[] = []
vi.mock("@/lib/lazy/once", async (original) => {
  const real = await original<typeof import("@/lib/lazy/once")>()
  return {
    ...real,
    once: <T,>(load: () => Promise<T>) =>
      real.once(() => new Promise<void>((go, fail) => asks.push({ go, fail: () => fail(new Error("offline")) })).then(load)),
  }
})
// The page's first quiet moment never comes here: only a focus or a key asks.
vi.mock("@/components/message/primeActions", () => ({ whenPrimed: () => () => {} }))

let convo: { rows: unknown[]; status: string } = { rows: [], status: "ready" }
vi.mock("@/hooks/useConversation", () => ({ useConversation: () => ({ ...convo, retry() {}, older() {}, newer() {}, toLatest() {} }) }))
vi.mock("@/components/conversation/openCount", () => ({ useOpenCount: () => 0 }))

let useMessageFocus: typeof import("@/components/conversation/useMessageFocus").useMessageFocus
beforeEach(async () => {
  // The keys, once come, stay for the page: each case starts on a page that has none yet.
  vi.resetModules()
  asks.length = 0
  ;({ useMessageFocus } = await import("@/components/conversation/useMessageFocus"))
})
afterEach(cleanup)

/** Your own message with its toolbar's More, whose menu has Edit. */
function Row({ id, text, onEdit }: { id: string; text: string; onEdit: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-message-row="" data-own="">
      {text}
      <input aria-label={`Note on ${id}`} />
      <div data-message-toolbar="">
        <button aria-label="More actions" data-actions="edit delete" aria-controls={`menu-${id}`} onKeyDown={(e) => e.key === "Enter" && setOpen(true)} />
        {open && (
          <div id={`menu-${id}`} role="menu">
            <button data-action="edit" onClick={onEdit}>
              Edit message
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Conversation({ onEdit = () => {} }: { onEdit?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useMessageFocus(ref, true)
  return (
    <div data-conversation="">
      <div ref={ref} data-testid="list">
        <Row id="m1" text="Banner copy is ready." onEdit={onEdit} />
        <Row id="m2" text="Launch moved to 10:30." onEdit={onEdit} />
      </div>
      <div contentEditable suppressContentEditableWarning data-testid="composer" />
    </div>
  )
}

const focused = () => (document.activeElement?.matches("[data-message-row]") ? document.activeElement.textContent : "")

describe("a conversation's message keys, while their chunk is on its way", () => {
  it("a focus on the list and Up in the empty composer, both before the chunk lands, are handled as it binds", async () => {
    const onEdit = vi.fn()
    render(<Conversation onEdit={onEdit} />)
    const list = screen.getByTestId("list")
    expect(list.tabIndex, "the list is a Tab stop before the keys come").toBe(0)
    act(() => list.focus())
    expect(asks, "the focus asks for the keys").toHaveLength(1)
    fireEvent.keyDown(screen.getByTestId("composer"), { key: "ArrowUp" })
    expect(asks, "asked once while on its way").toHaveLength(1)
    await act(async () => asks[0].go())
    await waitFor(() => expect(onEdit, "Up in the empty composer edits your last message").toHaveBeenCalledTimes(1))
    expect(focused()).toContain("Launch moved")
  })

  it("a Tab into the list before the chunk lands hands focus to the newest message as it binds, even when a later key asked first", async () => {
    render(<Conversation />)
    const list = screen.getByTestId("list")
    fireEvent.keyDown(screen.getByTestId("composer"), { key: "a" })
    expect(asks, "a key in the conversation asks for the keys").toHaveLength(1)
    act(() => list.focus())
    await act(async () => asks[0].go())
    await waitFor(() => expect(focused()).toContain("Launch moved"))
  })

  it("a chunk that didn't come is asked for again on the next focus, and binds", async () => {
    render(<Conversation />)
    const list = screen.getByTestId("list")
    act(() => list.focus())
    expect(asks).toHaveLength(1)
    await act(async () => asks[0].fail())
    expect(focused(), "no keys, no hand-off").toBe("")
    act(() => list.blur())
    act(() => list.focus())
    expect(asks, "the next focus asks again").toHaveLength(2)
    await act(async () => asks[1].go())
    await waitFor(() => expect(focused()).toContain("Launch moved"))
  })

  it("a chunk that didn't come is asked for again on the next key, which acts as it binds", async () => {
    const onEdit = vi.fn()
    render(<Conversation onEdit={onEdit} />)
    const composer = screen.getByTestId("composer")
    fireEvent.keyDown(composer, { key: "ArrowUp" })
    await act(async () => asks[0].fail())
    fireEvent.keyDown(composer, { key: "ArrowUp" })
    expect(asks, "the next key asks again").toHaveLength(2)
    await act(async () => asks[1].go())
    await waitFor(() => expect(onEdit).toHaveBeenCalledTimes(1))
  })

  it("a click's focus on the list (the browser marks it not focus-visible) stays on the list: no message takes it", async () => {
    render(<Conversation />)
    const list = screen.getByTestId("list")
    act(() => list.focus())
    await act(async () => asks[0].go())
    await waitFor(() => expect(focused(), "a keyboard's focus is handed on").toContain("Launch moved"))
    // A click on another message's words focuses the list, its nearest focusable; a pointer's focus is not focus-visible.
    const matches = Element.prototype.matches
    const pointer = vi.spyOn(Element.prototype, "matches").mockImplementation(function (this: Element, selector: string) {
      return selector === ":focus-visible" ? false : matches.call(this, selector)
    })
    try {
      act(() => list.focus())
      expect(document.activeElement, "focus stays where the click put it").toBe(list)
    } finally {
      pointer.mockRestore()
    }
  })

  it("Backspace in a field inside a message is the field's, never the message's Delete", async () => {
    render(<Conversation />)
    act(() => screen.getByTestId("list").focus())
    await act(async () => asks[0].go())
    await waitFor(() => expect(focused()).toContain("Launch moved"))
    const field = screen.getByRole("textbox", { name: "Note on m2" })
    act(() => field.focus())
    const key = new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true })
    act(() => void field.dispatchEvent(key))
    expect(key.defaultPrevented).toBe(false)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByRole("menu")).toBeNull()
  })
})

/**
 * A message whose More opens its menu over the page (a portal, as Radix's), which gives focus back to More as it
 * closes on Escape (Radix's rule); with a thread summary in its words, as a control a Tab can reach.
 */
function OverRow({ id, text }: { id: string; text: string }) {
  const [open, setOpen] = useState(false)
  const more = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) menu.current?.focus()
  }, [open])
  return (
    <div data-message-row="">
      {text}
      <button>{`${id}: 1 reply`}</button>
      <div data-message-toolbar="">
        <button ref={more} aria-label="More actions" data-actions="forward" aria-controls={`over-${id}`} onKeyDown={(e) => e.key === "Enter" && setOpen(true)} />
      </div>
      {open &&
        createPortal(
          <div
            id={`over-${id}`}
            ref={menu}
            role="menu"
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return
              setOpen(false)
              more.current?.focus()
            }}
          >
            Forward
          </div>,
          document.body,
        )}
    </div>
  )
}

/** A conversation as the page draws it: the list, its scroller (a Tab stop of its own), the composer's send button after. */
function Scrolled({ on = true }: { on?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useMessageFocus(ref, on)
  return (
    <div data-conversation="">
      <button>Search</button>
      <div ref={ref} data-testid="list">
        <div data-message-viewport="" tabIndex={0} data-testid="viewport">
          <OverRow id="m1" text="Banner copy is ready." />
          <OverRow id="m2" text="Launch moved to 10:30." />
        </div>
      </div>
      <button>Send</button>
    </div>
  )
}

async function keysOnNewest() {
  act(() => screen.getByTestId("list").focus())
  await act(async () => asks[0].go())
  await waitFor(() => expect(focused()).toContain("Launch moved"))
}

// slack-11 gap 2: Esc from a message's More left focus on the More button, where the arrows stopped.
describe("a message's More menu, closed", () => {
  it("gives focus back to the message, where the arrows and letters go on", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const row = document.activeElement as HTMLElement
    fireEvent.keyDown(row, { key: "Enter" })
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menu"))
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(screen.queryByRole("menu")).toBeNull()
    expect(focused(), "back on the message, not its More button").toContain("Launch moved")
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
    expect(focused()).toContain("Banner copy")
  })

  it("leaves focus where it was when the menu was opened from its button, not the message", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const more = screen.getAllByRole("button", { name: "More actions" })[1]
    act(() => more.focus())
    fireEvent.keyDown(more, { key: "Enter" })
    await waitFor(() => expect(document.activeElement?.getAttribute("role")).toBe("menu"))
    fireEvent.keyDown(document.activeElement!, { key: "Escape" })
    expect(document.activeElement).toBe(more)
  })
})

// CODE-REVIEWER-837: a dialog a More item opens (Forward: F, then Esc) can remember the menu's row, gone by the
// time it closes, so focus fell to the page and the list never heard of it.
describe("a dialog a message opened, closing with focus on nothing", () => {
  /** A dialog over the page (a portal, as Radix's), its field taking focus as it opens. */
  function openDialog() {
    const dialog = document.createElement("div")
    dialog.setAttribute("role", "dialog")
    const field = document.createElement("input")
    dialog.append(field)
    document.body.append(dialog)
    act(() => field.focus())
    return { dialog, field }
  }
  /** Closed by Escape, it takes the focus with it: nothing hands it back. */
  function closeOnNothing({ dialog, field }: ReturnType<typeof openDialog>) {
    fireEvent.keyDown(field, { key: "Escape" })
    act(() => {
      field.blur()
      dialog.remove()
    })
    expect(document.activeElement, "nothing has the focus as it closes").toBe(document.body)
  }
  /** Lets `n` frames go by. */
  const frames = async (n = 4) => {
    for (let i = 0; i < n; i++) await act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
  }

  it("gives focus back to the message after a key", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    closeOnNothing(openDialog())
    await waitFor(() => expect(focused()).toContain("Launch moved"))
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
    expect(focused(), "the arrows go on from there").toContain("Banner copy")
  })

  it("gives it back to the control that opened it, or to its message when the control went with its toolbar", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const row = document.activeElement as HTMLElement
    const control = document.createElement("button")
    row.append(control)
    act(() => control.focus())
    closeOnNothing(openDialog())
    await waitFor(() => expect(document.activeElement).toBe(control))
    const dialog = openDialog()
    control.remove()
    closeOnNothing(dialog)
    await waitFor(() => expect(focused()).toContain("Launch moved"))
  })

  it("leaves it where a press put it", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const dialog = openDialog()
    fireEvent.pointerDown(document.body)
    act(() => {
      dialog.field.blur()
      dialog.dialog.remove()
    })
    await frames()
    expect(document.activeElement).toBe(document.body)
  })

  it("forgets the message once focus left what it opened for a place outside the list: a later close there gives nothing back to it", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const first = openDialog()
    act(() => screen.getByRole("button", { name: "Send" }).focus())
    first.dialog.remove()
    closeOnNothing(openDialog())
    await frames()
    expect(document.activeElement, "the second dialog was opened from Send, not the message").toBe(document.body)
  })
})

// slack-11 gap 3: the list is one Tab stop; its scroller was a second, where the arrows did nothing.
describe("a conversation's list, one Tab stop", () => {
  it("takes its scroller out of the Tab order while the keys are bound, and puts it back as they unbind", async () => {
    const { rerender } = render(<Scrolled />)
    const viewport = screen.getByTestId("viewport")
    expect(viewport.tabIndex, "a stop of its own until the keys come").toBe(0)
    await keysOnNewest()
    expect(viewport.tabIndex).toBe(-1)
    expect(screen.getByTestId("list").tabIndex, "the current message is the stop").toBe(-1)
    rerender(<Scrolled on={false} />)
    expect(viewport.tabIndex).toBe(0)
  })

  it("hands a keyboard's focus on the scroller to the current message", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" })
    expect(focused()).toContain("Banner copy")
    act(() => screen.getByRole("button", { name: "Send" }).focus())
    act(() => screen.getByTestId("viewport").focus())
    expect(focused()).toContain("Banner copy")
  })

  it("lands Shift+Tab from the composer on the current message, not the newest message's last button", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    act(() => screen.getByRole("button", { name: "Send" }).focus())
    // The browser's Shift+Tab from Send reaches the newest message's last control first.
    act(() => screen.getByRole("button", { name: "m2: 1 reply" }).focus())
    expect(focused()).toContain("Launch moved")
    // A Tab from the message into its own controls keeps them.
    const reply = screen.getByRole("button", { name: "m2: 1 reply" })
    act(() => reply.focus())
    expect(document.activeElement).toBe(reply)
  })

  it("leaves the list on Shift+Tab from a message: focus steps onto the list for the browser's move, and stays", async () => {
    render(<Scrolled />)
    await keysOnNewest()
    const list = screen.getByTestId("list")
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true })
    expect(document.activeElement, "the browser moves on from the list to what comes before it").toBe(list)
  })

  it("hands a field's focus nowhere: the caret stays where it was given", async () => {
    render(<Conversation />)
    act(() => screen.getByTestId("list").focus())
    await act(async () => asks[0].go())
    await waitFor(() => expect(focused()).toContain("Launch moved"))
    act(() => (screen.getByTestId("composer") as HTMLElement).focus())
    const field = screen.getByRole("textbox", { name: "Note on m1" })
    act(() => field.focus())
    expect(document.activeElement).toBe(field)
  })
})

describe("an empty conversation's list", () => {
  // The list loads once, before any case's clock (lib/testing/inTestImportsGuard: it brings ~1.4 MB of source);
  // no case here asks for the keys, so its own copy of the hook needs no fresh start.
  let ConversationMessages: typeof import("@/components/conversation/ConversationMessages").ConversationMessages
  beforeAll(async () => {
    ;({ ConversationMessages } = await import("@/components/conversation/ConversationMessages"))
  })
  it("is no Tab stop, and its first message makes it one", () => {
    const Rows = ({ rows }: { rows: unknown[] }) => (
      <>
        {rows.map((_, i) => (
          <div key={i} data-message-row="">
            Hello
          </div>
        ))}
      </>
    )
    const list = { ref: { kind: "channel" as const, id: "c1" }, subject: "this channel's messages", Rows: Rows as never }
    convo = { rows: [], status: "ready" }
    const { container } = render(<ConversationMessages list={list} />)
    expect(container.querySelector("[tabindex]"), "an empty list takes no Tab").toBeNull()
    cleanup()
    convo = { rows: [{}], status: "ready" }
    const shown = render(<ConversationMessages list={list} />)
    expect(shown.container.querySelector("[data-message-row]")?.parentElement?.getAttribute("tabindex")).toBe("0")
  })
})

/**
 * A message whose toolbar's Save for later is a menu's trigger, as Radix's: a click never opens it, a keyboard's
 * Enter does, and its first item saves with no reminder. A saved one (the bookmark filled) has no Save item.
 */
function SaveRow({ text, saved, did }: { text: string; saved: boolean; did: string[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div data-message-row="">
      {text}
      <div data-message-toolbar="">
        <span data-action="save" className="contents">
          <button
            aria-label="Save for later"
            aria-haspopup="menu"
            aria-controls={open ? "save-menu" : undefined}
            data-saved={saved ? "" : undefined}
            onClick={() => did.push("clicked")}
            onKeyDown={(e) => e.key === "Enter" && setOpen(true)}
          />
        </span>
      </div>
      {open &&
        createPortal(
          <div id="save-menu" role="menu">
            {!saved && (
              <div role="menuitem" onClick={() => (did.push("saved"), setOpen(false))}>
                Save, no reminder
              </div>
            )}
            <div role="menuitem" onClick={() => did.push("reminder")}>
              Tomorrow morning
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}

function Saving({ saved, did }: { saved: boolean; did: string[] }) {
  const ref = useRef<HTMLDivElement>(null)
  useMessageFocus(ref, true)
  return (
    <div data-conversation="">
      <div ref={ref} data-testid="list">
        <SaveRow text="Launch moved to 10:30." saved={saved} did={did} />
      </div>
    </div>
  )
}

// slack-11 gap 4: A clicked Save for later's bookmark, a menu's trigger that a click never opens, so it did nothing.
describe("A on a message", () => {
  it("saves one not saved yet with its Save for later menu's first item, as Slack's A", async () => {
    const did: string[] = []
    render(<Saving saved={false} did={did} />)
    await keysOnNewest()
    fireEvent.keyDown(document.activeElement!, { key: "a" })
    await waitFor(() => expect(did).toEqual(["saved"]))
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("opens a saved one's menu for its choices, and saves nothing", async () => {
    const did: string[] = []
    render(<Saving saved did={did} />)
    await keysOnNewest()
    fireEvent.keyDown(document.activeElement!, { key: "a" })
    await waitFor(() => expect(screen.getByRole("menu")).toBeTruthy())
    expect(did).toEqual([])
  })
})
