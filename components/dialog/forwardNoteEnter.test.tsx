import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { Provider } from "react-redux"
import { TooltipProvider } from "@/components/ui/tooltip"

// ENTER IN A FORWARD'S NOTE, ON A COMPUTER, WITH THE REAL EDITOR
// (CODE-REVIEWER-897 SF). Enter in the note forwards, as a message box sends
// (CODE-REVIEWER-886 N2). With no place chosen there is nothing to forward, and
// the editor's Enter was taken all the same: the note got no new line, where
// before it did. Only with a place chosen does Enter forward.

type Req = { payload: { fwd_list: unknown[]; fwd_chat_uuid: string } }
const { makeRequest } = vi.hoisted(() => ({ makeRequest: vi.fn<(req: Req) => Promise<unknown>>(async () => ({})) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
vi.mock("@/components/minimal-tiptap/components/bubble-menu/link-bubble-menu", () => ({ LinkBubbleMenu: () => null }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKindMap: () => ({}), useBotKind: () => undefined }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: () => ({ data: undefined, isLoading: false, isError: false }),
  useFetchOnlyOnce: () => ({ data: { data: { user_uuid: "me" } } }),
}))
const MAYA = { user_uuid: "maya", user_name: "Maya Chen", type: "user" }
vi.mock("@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown", () => ({
  ForwardMessageDropdown: ({ onSelect }: { onSelect: (v: unknown[]) => void }) => <button type="button" onClick={() => onSelect([MAYA])}>Choose Maya</button>,
}))
vi.mock("@/components/message/MessagePreview", () => ({ MessagePreview: () => null }))

const { default: store } = await import("@/store/store")
const { ForwardMessage } = await import("@/components/dialog/forwardMessage")

afterEach(() => {
  cleanup()
  makeRequest.mockClear()
})

/** The note's editor in an open forward dialog, once it is built. */
async function note() {
  render(
    <Provider store={store}>
      <TooltipProvider>
        <ForwardMessage source={{ kind: "dm", messageId: "enter-m1" }} open onOpenChange={() => {}} />
      </TooltipProvider>
    </Provider>,
  )
  return waitFor(() => screen.getByRole("dialog").querySelector<HTMLElement>(".ProseMirror")!)
}
const lines = (box: HTMLElement) => box.querySelectorAll("p").length
const enter = (box: HTMLElement) => act(async () => void fireEvent.keyDown(box, { key: "Enter" }))

describe("Enter in a forward's note, on a computer", () => {
  it("makes a new line while no place is chosen, and forwards nothing", async () => {
    const box = await note()
    expect(lines(box)).toBe(1)
    await enter(box)
    expect(lines(box)).toBe(2)
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("forwards once a place is chosen, and makes no new line", async () => {
    const box = await note()
    fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
    await enter(box)
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest.mock.calls[0][0].payload).toEqual(expect.objectContaining({ fwd_list: [MAYA], fwd_chat_uuid: "enter-m1" }))
    expect(lines(box)).toBe(1)
  })
})
