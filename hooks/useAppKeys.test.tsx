import { useRef } from "react"
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { GO_KEYS, disarmGo, goArmed } from "@/lib/goKeys"
import { pageGroups, showPageKeys } from "@/lib/shortcuts/pageGroups"
import { loadMessageKeys, useMessageFocus } from "@/components/conversation/useMessageFocus"
import { MESSAGE_KEYS, type MessageKeysDeps } from "@/components/conversation/messageFocusKeys"

const push = vi.fn()
const dispatch = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
vi.mock("react-redux", () => ({ useStore: () => ({ getState: () => ({}), dispatch }) }))

import { loadKeys, useAppKeys } from "./useAppKeys"
import { useEscapeClosesPanel } from "./useEscapeClosesPanel"

// The message keys' own chunk, loaded before a conversation mounts, so its list binds at once (slack-11 H4).
await loadMessageKeys()

function Keys({ on = true }: { on?: boolean }) {
  useAppKeys(on)
  return null
}

/** A conversation's list with one focused message whose toolbar has Reply in thread (T, slack-11 H4). */
function Conversation({ thread }: { thread: () => void }) {
  const list = useRef<HTMLDivElement>(null)
  useAppKeys(true)
  useMessageFocus(list, true)
  return (
    <div ref={list}>
      <div data-message-row="" tabIndex={0}>
        <div data-message-toolbar="">
          <button data-action="thread" onClick={thread}>
            Reply in thread
          </button>
        </div>
      </div>
    </div>
  )
}

const at = (path: string) => window.history.replaceState({}, "", path)
const press = (...keys: string[]) => keys.forEach((key) => fireEvent.keyDown(document.body, { key }))

afterEach(() => {
  cleanup()
  push.mockReset()
  dispatch.mockReset()
  disarmGo()
  at("/")
})

describe("G then a letter", () => {
  it("goes there from any page: G then T is My tasks", () => {
    at("/app/home")
    render(<Keys />)
    press("g", "t")
    expect(push).toHaveBeenCalledWith("/app/myTask")
  })

  // The calendar's G is Google Calendar's "Go to a date"; a whiteboard's letters are its tools.
  it("gives way where the page's own keys take G", () => {
    for (const path of ["/app/calendar", "/app/board/b1"]) {
      at(path)
      render(<Keys />)
      press("g", "t")
      cleanup()
    }
    expect(push).not.toHaveBeenCalled()
  })

  it("still works on the calendar's other pages", () => {
    at("/app/calendar/booking")
    render(<Keys />)
    press("g", "h")
    expect(push).toHaveBeenCalledWith("/app/home")
  })

  // T is also a focused message's Reply in thread: the key after G is the chord's alone.
  it("is the chord's on a focused message: G then T goes to My tasks and opens no thread", () => {
    at("/app/channel/c1")
    const thread = vi.fn()
    render(<Conversation thread={thread} />)
    const row = document.querySelector<HTMLElement>("[data-message-row]")!
    row.focus()
    for (const key of ["g", "t"]) fireEvent.keyDown(row, { key })
    expect(push).toHaveBeenCalledWith("/app/myTask")
    expect(thread).not.toHaveBeenCalled()
    fireEvent.keyDown(row, { key: "t" })
    expect(thread).toHaveBeenCalledTimes(1)
  })

  // The keys' chunk imports neither lib/goKeys nor lib/shortcuts/pageGroups: the layout hands both
  // over at run time (APP_KEYS_ASK, MAIN 03:0x 3 Dec). The chord above is the first; this is the list.
  it("hands a focused conversation's keys the keys list: its Message group shows while the list is up, and leaves with it", () => {
    at("/app/channel/c1")
    const { unmount } = render(<Conversation thread={vi.fn()} />)
    expect(pageGroups().map((g) => g.title)).toContain("Message")
    unmount()
    expect(pageGroups().map((g) => g.title)).not.toContain("Message")
    // The layout hands the two over untyped (hooks/useAppKeys: no type import on every route's first load), so
    // this holds what it hands to what the keys take.
    expectTypeOf({ goArmed, showPageKeys }).toMatchTypeOf<MessageKeysDeps>()
  })

  it("is the chord's for every letter a focused message shares with Go to: G then F is Threads and forwards nothing", () => {
    at("/app/channel/c1")
    const acted = vi.fn()
    function Message() {
      const list = useRef<HTMLDivElement>(null)
      useAppKeys(true)
      useMessageFocus(list, true)
      return (
        <div ref={list}>
          <div data-message-row="" tabIndex={0}>
            <div data-message-toolbar="">
              {["thread", "react", "save"].map((id) => (
                <button key={id} data-action={id} onClick={acted} />
              ))}
              <button aria-label="More actions" data-actions={Object.keys(MESSAGE_KEYS).join(" ")} onKeyDown={acted} />
            </div>
          </div>
        </div>
      )
    }
    render(<Message />)
    const row = document.querySelector<HTMLElement>("[data-message-row]")!
    row.focus()
    const shared = GO_KEYS.filter((g) => Object.values(MESSAGE_KEYS).flat().includes(g.key))
    expect(shared.map((g) => g.key)).toContain("f")
    for (const g of shared) {
      for (const key of ["g", g.key]) fireEvent.keyDown(row, { key })
      expect(push, `G then ${g.key}`).toHaveBeenLastCalledWith(g.to)
    }
    expect(acted).not.toHaveBeenCalled()
    fireEvent.keyDown(row, { key: "f" })
    expect(acted).toHaveBeenCalledTimes(1)
  })
})

describe("the shell's one listener", () => {
  it("goes to every place the dialog's Go to lists", () => {
    at("/app/home")
    render(<Keys />)
    for (const g of GO_KEYS) {
      press("g", g.key)
      expect(push, `G then ${g.key}`).toHaveBeenLastCalledWith(g.to)
    }
  })

  it("hands the key table what G leaves, once it has loaded, and binds nothing on a phone", async () => {
    await loadKeys()
    at("/app/home")
    render(<Keys />)
    // Slack's Ctrl/⌘+Shift+2, by the key's place: Shift turns the digit into a symbol.
    fireEvent.keyDown(document.body, { key: "@", code: "Digit2", ctrlKey: true, shiftKey: true })
    expect(push).toHaveBeenCalledWith("/app/chat")
    cleanup()
    push.mockReset()
    render(<Keys on={false} />)
    fireEvent.keyDown(document.body, { key: "@", code: "Digit2", ctrlKey: true, shiftKey: true })
    press("g", "h")
    expect(push).not.toHaveBeenCalled()
  })

  it("hands the key table Shift+Esc past a panel open beside the page: Mark all read asks, and the panel stays", async () => {
    await loadKeys()
    at("/app/inbox?tab=threads")
    const close = vi.fn()
    function Panel() {
      useEscapeClosesPanel(true, close)
      return null
    }
    render(<><Panel /><Keys /><button data-mark-all="threads">Mark all read</button></>)
    fireEvent.keyDown(document.body, { key: "Escape", shiftKey: true })
    expect(close, "the panel took Shift+Esc").not.toHaveBeenCalled()
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ key: "confirmAlert", data: expect.objectContaining({ description: "Every thread you follow is marked read." }) }) }))
    // Escape alone still closes the panel.
    fireEvent.keyDown(document.body, { key: "Escape" })
    expect(close).toHaveBeenCalledTimes(1)
  })
})
