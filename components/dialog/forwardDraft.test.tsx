import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// A FORWARD'S DRAFT IS ITS FORM'S (UX review 7 Dec, A1). The note and the
// phone's "Send pressed" flag lived in the store and were emptied only after
// a forward went: a note typed and abandoned went out, unseen, with the next
// forward; after a failure the phone's Send stayed disabled, and the next
// forward page sent itself at once, to no one. The dialog and the page now
// hold one draft each (components/dialog/useForwardDraft).

type Req = { apiEndpoint: string; payload: { fwd_text: string; fwd_list: unknown[]; fwd_chat_uuid: string } }
const { makeRequest, params, router } = vi.hoisted(() => ({
  makeRequest: vi.fn<(req: Req) => Promise<unknown>>(async () => ({})),
  params: { "forward-type": "chat", "forward-id": "m1" } as Record<string, string>,
  // The page's one router: a sent forward leaves the page through it, a failed one never does.
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined, isLoading: false, isError: false }) }))
vi.mock("next/navigation", () => ({ useParams: () => params, usePathname: () => "/app/forward/chat/m1", useRouter: () => router }))
// The note's box without an editor, and the picker as one person to choose.
vi.mock("@/components/textInput/textInput", () => ({
  default: ({ onChange }: { onChange: (v: string) => void }) => <textarea aria-label="Note" onChange={(e) => onChange(e.target.value)} />,
}))
const MAYA = { id: "maya", name: "Maya Chen", type: "user" }
vi.mock("@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown", () => ({
  ForwardMessageDropdown: ({ onSelect }: { onSelect: (v: unknown[]) => void }) => <button type="button" onClick={() => onSelect([MAYA])}>Choose Maya</button>,
}))
vi.mock("@/components/message/MessagePreview", () => ({ MessagePreview: () => null }))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { ForwardMessage } = await import("@/components/dialog/forwardMessage")
const { default: ForwardPage } = await import("@/app/app/forward/[forward-type]/[forward-id]/page")

const app = (ui: React.ReactNode) => render(<Provider store={store}>{ui}</Provider>)
const forward = () => screen.getByRole("button", { name: "Forward" })

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  makeRequest.mockReset()
  makeRequest.mockImplementation(async () => ({}))
  for (const move of Object.values(router)) move.mockClear()
})
const leftThePage = () => [...router.push.mock.calls, ...router.replace.mock.calls, ...router.back.mock.calls].length
afterEach(cleanup)

describe("the computer's Forward dialog", () => {
  it("never sends a note typed into an earlier, abandoned forward", async () => {
    const first = app(<ForwardMessage source={{ kind: "dm", messageId: "m1" }} open onOpenChange={() => {}} />)
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "<p>not this</p>" } })
    first.unmount()
    app(<ForwardMessage source={{ kind: "dm", messageId: "m2" }} open onOpenChange={() => {}} />)
    fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
    await act(async () => {
      fireEvent.click(forward())
    })
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest.mock.calls[0][0].payload).toEqual(expect.objectContaining({ fwd_text: "", fwd_chat_uuid: "m2", fwd_list: [MAYA] }))
  })

  it("sends nothing until a place is chosen", () => {
    app(<ForwardMessage source={{ kind: "dm", messageId: "m1" }} open onOpenChange={() => {}} />)
    expect(forward()).toHaveProperty("disabled", true)
    fireEvent.click(forward())
    expect(makeRequest).not.toHaveBeenCalled()
  })

  it("stays open after a failed send, with the places and the note, and closes once it's sent", async () => {
    const onOpenChange = vi.fn()
    makeRequest.mockRejectedValueOnce(new Error("Request failed with status code 500"))
    app(<ForwardMessage source={{ kind: "dm", messageId: "m1" }} open onOpenChange={onOpenChange} />)
    fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "<p>for you</p>" } })
    await act(async () => {
      fireEvent.click(forward())
    })
    expect(onOpenChange).not.toHaveBeenCalled()
    expect(forward()).toHaveProperty("disabled", false)
    await act(async () => {
      fireEvent.click(forward())
    })
    expect(makeRequest).toHaveBeenCalledTimes(2)
    expect(makeRequest.mock.calls[1][0].payload).toEqual(makeRequest.mock.calls[0][0].payload)
    expect(makeRequest.mock.calls[1][0].payload).toEqual(expect.objectContaining({ fwd_text: "<p>for you</p>", fwd_list: [MAYA], fwd_chat_uuid: "m1" }))
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})

describe("a phone's Forward page", () => {
  it("keeps the places and the note after a failed send, and Forward works again", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Request failed with status code 500"))
    app(<ForwardPage />)
    fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
    fireEvent.change(screen.getByLabelText("Note"), { target: { value: "<p>for you</p>" } })
    await act(async () => {
      fireEvent.click(forward())
    })
    // Still on the page: a failure never goes back, so nothing chosen or typed is lost.
    expect(leftThePage()).toBe(0)
    expect(forward()).toHaveProperty("disabled", false)
    await act(async () => {
      fireEvent.click(forward())
    })
    expect(makeRequest).toHaveBeenCalledTimes(2)
    expect(makeRequest.mock.calls[1][0].payload).toEqual(expect.objectContaining({ fwd_text: "<p>for you</p>", fwd_list: [MAYA], fwd_chat_uuid: "m1" }))
    // Sent: the page goes back, once.
    expect(leftThePage()).toBe(1)
  })

  it("never sends by itself: the next page after a failure waits for a place and a press", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Request failed with status code 500"))
    const first = app(<ForwardPage />)
    fireEvent.click(screen.getByRole("button", { name: "Choose Maya" }))
    await act(async () => {
      fireEvent.click(forward())
    })
    expect(leftThePage()).toBe(0)
    first.unmount()
    makeRequest.mockClear()
    params["forward-id"] = "m2"
    await act(async () => {
      app(<ForwardPage />)
    })
    expect(makeRequest).not.toHaveBeenCalled()
    expect(forward()).toHaveProperty("disabled", true)
    params["forward-id"] = "m1"
  })
})
