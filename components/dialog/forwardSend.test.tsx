import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { Provider } from "react-redux"

// A FORWARD GOES AS WRITTEN, ONCE, AND ONLY FROM WHERE IT WAS WRITTEN
// (CODE-REVIEWER-886 N2 to N4, on the computer's dialog and the phone's page).
// N2: the note reached the draft up to 300 ms after it was typed, and Forward is
// outside the note, so the last words typed before Forward were not sent.
// N3: a forward answered after the page was left (or the dialog closed) still
// went back from wherever the person was by then, or closed the next dialog.
// N4: a forward carried no id of its own, so Send again after an answer that
// was lost (it went; the app never heard) forwarded it twice.

type Req = { payload: { fwd_text: string; fwd_list: unknown[]; fwd_chat_uuid: string; client_msg_id?: string } }
const { makeRequest, params, at, router } = vi.hoisted(() => ({
  makeRequest: vi.fn<(req: Req) => Promise<unknown>>(async () => ({})),
  params: { "forward-type": "chat", "forward-id": "m1" } as Record<string, string>,
  // Where the phone is: the page's address, until the person goes somewhere else.
  at: { path: "/app/forward/chat/m1" },
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => ({ useFetch: () => ({ data: undefined, isLoading: false, isError: false }) }))
vi.mock("next/navigation", () => ({ useParams: () => params, usePathname: () => at.path, useRouter: () => router }))
// The note's box without an editor, handing on its words as the real one does
// (components/textInput): late by its throttleDelay when it has one, and on
// Enter at once, flushed, to buttonOnclick (a phone's Enter is a new line).
type Box = { onChange: (v: string) => void; throttleDelay?: number; buttonOnclick?: (latest?: string) => void }
vi.mock("@/components/textInput/textInput", () => ({
  default: ({ onChange, throttleDelay = 0, buttonOnclick }: Box) => (
    <textarea
      aria-label="Note"
      onChange={(e) => {
        const words = e.target.value
        if (throttleDelay) setTimeout(() => onChange(words), throttleDelay)
        else onChange(words)
      }}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.shiftKey || !buttonOnclick) return
        e.preventDefault()
        buttonOnclick(e.currentTarget.value)
      }}
    />
  ),
}))
// Places as the picker hands them on (fwdMsgToDropdown): a person by user_uuid.
const MAYA = { user_uuid: "maya", user_name: "Maya Chen", type: "user" }
const SAM = { user_uuid: "sam", user_name: "Sam Ortiz", type: "user" }
// The picker, as the places chosen so far, in the order they were picked.
const PICKS: Record<string, unknown[]> = {
  "Choose Maya": [MAYA],
  "Choose Sam": [SAM],
  "Choose Maya, then Sam": [MAYA, SAM],
  "Choose Sam, then Maya": [SAM, MAYA],
}
vi.mock("@/components/searchDropdown/fwdMsgToDropdown/fwdMsgToDropdown", () => ({
  ForwardMessageDropdown: ({ onSelect }: { onSelect: (v: unknown[]) => void }) => (
    <>
      {Object.entries(PICKS).map(([name, places]) => (
        <button key={name} type="button" onClick={() => onSelect(places)}>{name}</button>
      ))}
    </>
  ),
}))
vi.mock("@/components/message/MessagePreview", () => ({ MessagePreview: () => null }))

const { default: store, RESET_STORE_ACTION } = await import("@/store/store")
const { ForwardMessage } = await import("@/components/dialog/forwardMessage")
const { default: ForwardPage } = await import("@/app/app/forward/[forward-type]/[forward-id]/page")

const app = (ui: React.ReactNode) => render(<Provider store={store}>{ui}</Provider>)
const forward = () => screen.getByRole("button", { name: "Forward" })
const choose = (pick = "Choose Maya") => fireEvent.click(screen.getByRole("button", { name: pick }))
const write = (words: string) => fireEvent.change(screen.getByLabelText("Note"), { target: { value: words } })
const press = () => act(async () => void fireEvent.click(forward()))
const sent = (i = 0) => makeRequest.mock.calls[i][0].payload
const leftThePage = () => [...router.push.mock.calls, ...router.replace.mock.calls, ...router.back.mock.calls].length
/** A DM message's forward dialog, by the message's id. */
const dialog = (id: string, onOpenChange = vi.fn()) => <ForwardMessage source={{ kind: "dm", messageId: id }} open onOpenChange={onOpenChange} />
/** The phone's forward page for a DM message, by its id. */
const page = (id: string) => {
  params["forward-id"] = id
  at.path = `/app/forward/chat/${id}`
  return <ForwardPage />
}
/** A send whose answer comes when the test says. */
function later() {
  let answer!: () => void
  makeRequest.mockImplementationOnce(() => new Promise((resolve) => (answer = () => resolve({}))))
  return () => act(async () => answer())
}

beforeEach(() => {
  store.dispatch({ type: RESET_STORE_ACTION })
  makeRequest.mockReset()
  makeRequest.mockImplementation(async () => ({}))
  for (const move of Object.values(router)) move.mockClear()
})
afterEach(cleanup)

describe("the note goes as it was typed (N2)", () => {
  it("Forward pressed straight after typing sends the last words, on a phone's page", async () => {
    app(page("n2-page"))
    choose()
    write("<p>for you, Maya</p>")
    await press()
    expect(sent().fwd_text).toBe("<p>for you, Maya</p>")
  })

  it("Forward pressed straight after typing sends the last words, in a computer's dialog", async () => {
    app(dialog("n2-dialog"))
    choose()
    write("<p>for you, Maya</p>")
    await press()
    expect(sent().fwd_text).toBe("<p>for you, Maya</p>")
  })

  it("Enter in the note forwards it with its last words, in a computer's dialog", async () => {
    const onOpenChange = vi.fn()
    app(dialog("n2-enter", onOpenChange))
    choose()
    write("<p>see this</p>")
    await act(async () => void fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Enter" }))
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(sent()).toEqual(expect.objectContaining({ fwd_text: "<p>see this</p>", fwd_list: [MAYA], fwd_chat_uuid: "n2-enter" }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it("Enter with no place chosen forwards nothing", async () => {
    app(dialog("n2-none"))
    write("<p>see this</p>")
    await act(async () => void fireEvent.keyDown(screen.getByLabelText("Note"), { key: "Enter" }))
    expect(makeRequest).not.toHaveBeenCalled()
  })
})

describe("a forward answered after its form went does nothing there (N3)", () => {
  it("the phone's page never goes back once the person has left it mid-send", async () => {
    const answer = later()
    const shown = app(page("n3-left"))
    choose()
    await press()
    shown.unmount()
    await answer()
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(leftThePage()).toBe(0)
  })

  it("the phone's page never goes back from where the person went mid-send", async () => {
    const answer = later()
    const shown = app(page("n3-moved"))
    choose()
    await press()
    at.path = "/app/chat/maya"
    shown.rerender(<Provider store={store}><ForwardPage /></Provider>)
    await answer()
    expect(leftThePage()).toBe(0)
  })

  it("the phone's page goes back once, when it is still where the forward was sent from", async () => {
    const answer = later()
    app(page("n3-stayed"))
    choose()
    await press()
    await answer()
    expect(leftThePage()).toBe(1)
  })

  it("a dialog closed mid-send never closes another when its answer comes", async () => {
    const answer = later()
    const onOpenChange = vi.fn()
    const shown = app(dialog("n3-dialog", onOpenChange))
    choose()
    await press()
    shown.unmount()
    await answer()
    expect(onOpenChange).not.toHaveBeenCalled()
  })
})

describe("Send again is the same forward (N4)", () => {
  it("a forward carries an id of its own, and the same one on Send again after a failure", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    app(dialog("n4-again"))
    choose()
    write("<p>for you</p>")
    await press()
    await press()
    expect(makeRequest).toHaveBeenCalledTimes(2)
    expect(sent(0).client_msg_id).toMatch(/^local-/)
    expect(sent(1).client_msg_id).toBe(sent(0).client_msg_id)
  })

  it("the same on a phone's page", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    app(page("n4-page"))
    choose()
    await press()
    await press()
    expect(sent(0).client_msg_id).toMatch(/^local-/)
    expect(sent(1).client_msg_id).toBe(sent(0).client_msg_id)
  })

  it("a forward changed after a failure, or written again after it went, is another forward with its own id", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    const first = app(dialog("n4-new"))
    choose()
    write("<p>one</p>")
    await press()
    write("<p>two</p>")
    await press()
    expect(sent(1).client_msg_id).toMatch(/^local-/)
    expect(sent(1).client_msg_id).not.toBe(sent(0).client_msg_id)
    first.unmount()
    // It went; the same message to the same person with the same words, forwarded again, is a second forward.
    app(dialog("n4-new"))
    choose()
    write("<p>two</p>")
    await press()
    expect(sent(2).client_msg_id).toMatch(/^local-/)
    expect(sent(2).client_msg_id).not.toBe(sent(1).client_msg_id)
  })

  // CODE-REVIEWER-897 item 1: the server keys a forward by its message and its
  // id, not its places, so a forward that went to Maya (its answer lost) and is
  // sent again to Sam with that id is answered from Maya's: Sam gets nothing.
  it("a forward sent again to other places, after a failure, is another forward with its own id", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    app(dialog("n4-places"))
    choose("Choose Maya")
    write("<p>for you</p>")
    await press()
    choose("Choose Sam")
    await press()
    expect(sent(1).fwd_list).toEqual([SAM])
    expect(sent(1).client_msg_id).toMatch(/^local-/)
    expect(sent(1).client_msg_id).not.toBe(sent(0).client_msg_id)
  })

  // Item 3: only the places count, not the order they were picked in. A new id
  // for the same places, after a first try that went, forwards to each twice.
  it("the same places picked again in another order, after a failure, are the same forward", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    app(dialog("n4-order"))
    choose("Choose Maya, then Sam")
    write("<p>for you both</p>")
    await press()
    choose("Choose Sam, then Maya")
    await press()
    expect(sent(1).fwd_list).toEqual([SAM, MAYA])
    expect(sent(1).client_msg_id).toBe(sent(0).client_msg_id)
    // A place dropped is a change: another forward.
    choose("Choose Sam")
    await press()
    expect(sent(2).client_msg_id).not.toBe(sent(1).client_msg_id)
  })

  // Item 2: a forward's id is its message's. Message A's try fails (its answer
  // lost: it went); B goes to the same place with the same note; A's Send again
  // must still carry A's id, or the server writes A a second time.
  it("each message keeps its own forward's id: another message's forward never takes or empties it", async () => {
    makeRequest.mockRejectedValueOnce(new Error("Network Error"))
    const a = app(dialog("n4-message-a"))
    choose()
    write("<p>see this</p>")
    await press()
    a.unmount()
    const b = app(dialog("n4-message-b"))
    choose()
    write("<p>see this</p>")
    await press()
    expect(sent(1).fwd_chat_uuid).toBe("n4-message-b")
    expect(sent(1).client_msg_id).not.toBe(sent(0).client_msg_id)
    b.unmount()
    app(dialog("n4-message-a"))
    choose()
    write("<p>see this</p>")
    await press()
    expect(sent(2).fwd_chat_uuid).toBe("n4-message-a")
    expect(sent(2).client_msg_id).toBe(sent(0).client_msg_id)
  })
})
