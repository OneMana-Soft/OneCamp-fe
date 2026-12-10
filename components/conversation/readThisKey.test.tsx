import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Provider } from "react-redux"
import type { RowsParts } from "@/components/conversation/ConversationRows"

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({}), useFetchOnlyOnce: () => ({}) }))
vi.mock("@/components/conversation/MessageList", () => ({ MessageList: () => null }))

const { default: store } = await import("@/store/store")
const { ConversationRows } = await import("@/components/conversation/ConversationRows")
const { emitChatKey } = await import("@/lib/keys/chatKeys")
const { holdUnread, releaseUnread } = await import("@/lib/conversation/unreadHold")

const way = { has: false, loading: false, ask: () => {} }

/** A conversation as its page draws it (the *IdDesktop pages' data-conversation), with its own Mark as read. */
function Conversation({ kind, id, markRead }: { kind: "channel" | "group"; id: string; markRead: () => void }) {
  const parts: RowsParts<never> = { renderRow: () => null, label: "", markRead, empty: null, start: null }
  return (
    <div data-conversation={`${kind}:${id}`}>
      <ConversationRows conversation={{ kind, id }} rows={[]} older={way} newer={way} toLatest={() => {}} parts={parts} />
    </div>
  )
}

afterEach(() => {
  cleanup()
  releaseUnread("c1")
  releaseUnread("g2")
})

describe("Esc in a conversation marked unread (lib/keys/chatKeys read-this)", () => {
  it("reads the one it was asked from through its own Mark as read, only while it's held unread", () => {
    const channel = vi.fn()
    const group = vi.fn()
    const { container } = render(
      <Provider store={store}>
        <Conversation kind="channel" id="c1" markRead={channel} />
        <Conversation kind="group" id="g2" markRead={group} />
      </Provider>,
    )
    const from = (k: string) => container.querySelector(`[data-conversation="${k}"]`)!

    // Nothing held unread: the press goes on to whatever else takes Esc.
    expect(emitChatKey("read-this", from("channel:c1"))).toBe(false)
    expect(channel).not.toHaveBeenCalled()

    holdUnread("c1")
    holdUnread("g2")
    expect(emitChatKey("read-this", from("channel:c1"))).toBe(true)
    expect(channel).toHaveBeenCalledTimes(1)
    expect(group).not.toHaveBeenCalled()

    // Asked from no conversation: none of them reads.
    expect(emitChatKey("read-this")).toBe(false)
    expect(group).not.toHaveBeenCalled()
  })
})
