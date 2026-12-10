import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"
import { configureStore } from "@reduxjs/toolkit"

// MARK UNREAD when its work can't load (CR-706 F1 a): offline after the page
// came, the chunk that does the marking fails to load. The person is told, with
// Try again, rather than the row closing on nothing and the page throwing.

const toasts = vi.fn()
vi.mock("@/hooks/use-toast", async (real) => ({
  ...(await real<typeof import("@/hooks/use-toast")>()),
  toast: (t: unknown) => {
    toasts(t)
    return { id: "t", dismiss: vi.fn(), update: vi.fn() }
  },
}))
vi.mock("@/components/conversation/markUnread", () => {
  throw new Error("Failed to load chunk /_next/static/chunks/markUnread.js")
})
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined, isLoading: false, mutate: vi.fn() }) }))

const { ComposerHost } = await import("@/components/conversation/ComposerHost")
const { useMarkUnread } = await import("@/components/conversation/useMarkUnread")
const { useUnreadOnAltClick } = await import("@/components/conversation/desktopUnread")

afterEach(() => {
  cleanup()
  toasts.mockReset()
})

const store = configureStore({ reducer: () => ({}) })
type Said = { title?: string; action?: { props: { altText?: string } } }
const told = () => vi.waitFor(() => {
  expect(toasts).toHaveBeenCalledTimes(1)
  return toasts.mock.calls[0][0] as Said
})

describe("Mark unread whose work can't load", () => {
  it("says so from a row, with Try again", async () => {
    function Row() {
      const unread = useMarkUnread({ conversation: { kind: "channel", id: "ch1" } }, "p2")
      return <button onClick={unread?.run}>{unread?.label}</button>
    }
    render(<Provider store={store}><Row /></Provider>)
    fireEvent.click(screen.getByRole("button", { name: "Mark unread" }))
    const said = await told()
    expect(said.title).toBe("Couldn't mark it unread")
    expect(said.action?.props.altText).toBe("Try again")
  })

  it("says so from an Alt-click", async () => {
    function Message() {
      return <div data-testid="p2" onClick={useUnreadOnAltClick("p2")} />
    }
    render(
      <Provider store={store}>
        <ComposerHost target={{ kind: "channel", id: "ch1" }}>
          <Message />
        </ComposerHost>
      </Provider>,
    )
    fireEvent.click(screen.getByTestId("p2"), { altKey: true })
    expect((await told()).title).toBe("Couldn't mark it unread")
  })
})
