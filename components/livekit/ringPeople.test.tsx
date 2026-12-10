// Ring, in a channel's call (V-1436): someone in the call picks members of the
// channel, up to seven at a time, and the call's door rings those it may. The
// list leaves out everyone it never rings; the answer is the server's count.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"

const posts = vi.fn()
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post: (...a: unknown[]) => posts(...a) } }))
vi.mock("@/components/message/chatFace", () => ({ ChatFace: ({ name }: { name: string }) => <span data-face={name} /> }))
const toasts = vi.fn()
vi.mock("@/components/livekit/callSurface", async (orig) => ({ ...(await orig<object>()), callToast: (...a: unknown[]) => toasts(...a) }))
// The channel's one member read (useChannelMemberList), set per test.
type Read = { data?: unknown; isLoading?: boolean; isError?: unknown; mutate?: () => void }
let read: Read = {}
const reads = vi.fn()
vi.mock("@/components/member/useChannelMemberList", () => ({ useChannelMemberList: (id: string) => (reads(id), read) }))
// The phone rule (components/ui/overlayMode), set per test.
let phone = false
vi.mock("@/components/ui/overlayMode", () => ({ useSheetMode: () => phone, SHEET_QUERY: "(max-width: 0px)" }))

import RingPeople, { RING_MAX } from "./RingPeople"
import { OWN_ERRORS } from "@/lib/http/ownErrors"

const member = (uuid: string, name: string, more: object = {}) => ({ user_uuid: uuid, user_name: name, user_profile_object_key: "", ...more })
const members = (...ms: ReturnType<typeof member>[]) => ({ data: { channel_info: { ch_members: ms } } })
const person = (uuid: string, in_call = true) => ({ identity: uuid, user_uuid: uuid, name: uuid, role: "participant", in_call })
const SESSION = { id: "s 1", people: [person("me"), person("ana"), person("bo", false)] }

function open() {
  render(<RingPeople channelId="c1" session={SESSION} selfId="me" />)
  return act(async () => fireEvent.click(screen.getByRole("button", { name: "Ring people from this channel" })))
}
// Ring, or Ring 2: never the pill, "Ring people from this channel".
const RING = /^Ring( \d+)?$/
const boxes = () => screen.queryAllByRole("checkbox").map((b) => b.getAttribute("aria-label"))

beforeEach(() => {
  read = members(member("me", "Me Self"), member("ana", "Ana Ito"), member("bo", "Bo Lee"), member("cy", "Cy Park"), member("bot", "Helper", { is_bot: true }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  phone = false
})

describe("Ring, in a channel's call", () => {
  it("offers the channel's members less you, those in the call and bots, and rings those chosen at the call's door", async () => {
    posts.mockResolvedValueOnce({ data: { data: { session: "s 1", rung: 2 } } })
    await open()
    expect(reads).toHaveBeenCalledWith("c1")
    // Bo left the call: rung again like anyone else not in it.
    expect(boxes()).toEqual(["Bo Lee", "Cy Park"])
    const ring = screen.getByRole("button", { name: RING })
    expect(ring).toBeDisabled()
    fireEvent.click(screen.getByRole("checkbox", { name: "Cy Park" }))
    fireEvent.click(screen.getByRole("checkbox", { name: "Bo Lee" }))
    expect(ring).toHaveTextContent("Ring 2")
    await act(async () => fireEvent.click(ring))
    expect(posts).toHaveBeenCalledWith("/calls/s%201/ring", { people: ["cy", "bo"] }, OWN_ERRORS)
    // The server's count, and the panel closes with nothing chosen.
    expect(toasts).toHaveBeenCalledWith({ title: "Ringing 2 people" })
    expect(screen.queryByText("Ring people")).toBeNull()
  })

  it(`takes up to ${RING_MAX} at a time`, async () => {
    read = members(...Array.from({ length: 9 }, (_, i) => member(`p${i}`, `Person ${i}`)))
    await open()
    expect(boxes()).toHaveLength(9)
    for (let i = 0; i < RING_MAX; i++) fireEvent.click(screen.getByRole("checkbox", { name: `Person ${i}` }))
    expect(screen.getByRole("checkbox", { name: "Person 7" })).toBeDisabled()
    expect(screen.getByRole("checkbox", { name: "Person 0" })).not.toBeDisabled()
    expect(screen.getByText(`Ring up to ${RING_MAX} at a time.`)).toBeInTheDocument()
    expect(screen.getByRole("button", { name: RING })).toHaveTextContent(`Ring ${RING_MAX}`)
  })

  it(`counts the ${RING_MAX} on those still to ring: one who joins the call frees a place`, async () => {
    read = members(...Array.from({ length: 9 }, (_, i) => member(`p${i}`, `Person ${i}`)))
    const { rerender } = render(<RingPeople channelId="c1" session={SESSION} selfId="me" />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ring people from this channel" })))
    for (let i = 0; i < RING_MAX; i++) fireEvent.click(screen.getByRole("checkbox", { name: `Person ${i}` }))
    expect(screen.getByRole("checkbox", { name: "Person 7" })).toBeDisabled()
    // Person 0 joins the call while the panel is open.
    rerender(<RingPeople channelId="c1" session={{ ...SESSION, people: [...SESSION.people, person("p0")] }} selfId="me" />)
    const freed = screen.getByRole("checkbox", { name: "Person 7" })
    expect(freed).not.toBeDisabled()
    fireEvent.click(freed)
    expect(freed).toBeChecked()
    expect(screen.getByRole("button", { name: RING })).toHaveTextContent(`Ring ${RING_MAX}`)
  })

  it("finds someone by name", async () => {
    await open()
    fireEvent.change(screen.getByRole("searchbox", { name: "Find someone" }), { target: { value: "cy" } })
    expect(boxes()).toEqual(["Cy Park"])
    fireEvent.change(screen.getByRole("searchbox", { name: "Find someone" }), { target: { value: "zed" } })
    expect(boxes()).toEqual([])
    expect(screen.getByText("No one here matches “zed”.")).toBeInTheDocument()
  })

  it("Escape with a search typed clears the search and keeps the panel open", async () => {
    await open()
    const search = screen.getByRole("searchbox", { name: "Find someone" })
    fireEvent.change(search, { target: { value: "cy" } })
    expect(boxes()).toEqual(["Cy Park"])
    await act(async () => fireEvent.keyDown(search, { key: "Escape", code: "Escape" }))
    expect(screen.getByRole("searchbox", { name: "Find someone" })).toHaveValue("")
    expect(boxes()).toEqual(["Bo Lee", "Cy Park"])
  })

  it("says so when nobody chosen can be rung, and keeps the choice", async () => {
    posts.mockResolvedValueOnce({ data: { data: { session: "s 1", rung: 0 } } })
    await open()
    fireEvent.click(screen.getByRole("checkbox", { name: "Bo Lee" }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: RING })))
    expect(screen.getByRole("alert")).toHaveTextContent("Nobody you chose can be rung.")
    expect(toasts).not.toHaveBeenCalled()
    expect(screen.getByRole("checkbox", { name: "Bo Lee" })).toBeChecked()
  })

  it("says a refusal in the server's words, and offline in plain ones", async () => {
    posts.mockRejectedValueOnce({ isAxiosError: true, response: { status: 429, data: { code: "still_ringing", msg: "It's still ringing." } } })
    posts.mockRejectedValueOnce({ isAxiosError: true, message: "Network Error" })
    await open()
    fireEvent.click(screen.getByRole("checkbox", { name: "Bo Lee" }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: RING })))
    expect(screen.getByRole("alert")).toHaveTextContent("It's still ringing.")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: RING })))
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not be reached.")
    expect(toasts).not.toHaveBeenCalled()
  })

  it("says the member read's loading, failure and emptiness in place", async () => {
    const mutate = vi.fn()
    read = { isLoading: true }
    await open()
    expect(screen.getByRole("status", { name: "Loading this channel's members" })).toBeInTheDocument()
    cleanup()
    read = { isError: new Error("no"), mutate }
    await open()
    // The app's one error state: said aloud, and Try again once.
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load this channel's members")
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    expect(mutate).toHaveBeenCalled()
    cleanup()
    read = { isError: new Error("no"), isLoading: true, mutate }
    await open()
    expect(screen.getByRole("button", { name: "Retrying…" })).toBeDisabled()
    cleanup()
    read = members(member("me", "Me Self"), member("ana", "Ana Ito"))
    await open()
    expect(screen.getByText("Everyone in this channel is in the call.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: RING })).toBeDisabled()
  })

  it("on a phone: a drawer on the call's surface, Ring pinned in its footer, rows a thumb's height", async () => {
    phone = true
    await open()
    const sheet = await screen.findByRole("dialog")
    expect(sheet.closest("[data-v3-sheet]")?.classList.contains("dark")).toBe(true)
    const ring = within(document.body).getByRole("button", { name: RING })
    expect(ring.closest("[data-sheet-footer]")).not.toBeNull()
    expect(screen.getByRole("checkbox", { name: "Bo Lee" }).closest("label")?.className).toContain("min-h-11")
    // The drawer is the one scroller: the list never holds its own.
    expect(screen.getByRole("list", { name: "This channel's members" }).className).not.toMatch(/max-h|overflow-y/)
  })

  it("in the popover the list scrolls on its own past a few rows", async () => {
    await open()
    expect(screen.getByRole("list", { name: "This channel's members" }).className).toContain("max-h-64")
  })
})
