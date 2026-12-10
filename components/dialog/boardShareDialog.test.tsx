import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"

// A board's share dialog on its roles (miro-32): owner, co-owners, Can edit,
// Can comment and Can view, one each. What a reader may do in it is what
// getBoardInfo offers (board_can_share, board_can_manage); the server checks
// every change and answers a refusal in words, which the dialog says.

const OWNER = { user_uuid: "u-owner", user_name: "Sam Rivera", user_full_name: "Sam Rivera" }
const ANN = { user_uuid: "u-ann", user_name: "Ann Lee", user_full_name: "Ann Lee" }
const BEA = { user_uuid: "u-bea", user_name: "Bea Park", user_full_name: "Bea Park" }
const CAL = { user_uuid: "u-cal", user_name: "Cal Moss", user_full_name: "Cal Moss" }
const DI = { user_uuid: "u-di", user_name: "Di Okafor", user_full_name: "Di Okafor" }

const hoisted = vi.hoisted(() => ({
  answers: new Map<string, unknown>(),
  me: { current: "u-owner" },
  post: vi.fn(),
  toast: vi.fn(),
  /** Every key the dialog read through useFetch, in order. */
  keys: [] as string[],
  /** The guest invite's write, through the app's axios instance (as services/guestBoardLinks writes). */
  axiosPost: vi.fn(),
  /** Keys whose read fails (useFetch's isError), matched as answers are. */
  errors: new Map<string, unknown>(),
  /** Every key the dialog asked to read again (useFetch's mutate), in order. */
  rereads: [] as string[],
  /** useConfirm's confirm: what it was asked, its onConfirm run by the test. */
  confirm: vi.fn(),
  /** turnOffGuestLink, called with an invite's id. */
  turnOff: vi.fn(),
}))

vi.mock("react-redux", () => ({ useSelector: () => undefined, useDispatch: () => vi.fn() }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isTablet: false, isDesktop: true }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/components/guest/GuestLinkSection", () => ({
  GuestLinkSection: ({ canShare }: { canShare: boolean }) => (canShare ? <div data-guest-link-card=""><button type="button">Anyone with the link</button></div> : null),
}))
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
vi.mock("@/services/invitationService", async () => (await import("@/lib/testing/shareInvite")).invitationModule())
vi.mock("@/components/guest/BoardEmbedRow", () => ({ BoardEmbedRow: () => null }))
vi.mock("@/hooks/use-toast", () => ({ toast: hoisted.toast, useToast: () => ({ toast: hoisted.toast }) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: hoisted.post, isSubmitting: false }) }))
vi.mock("@/hooks/useFetch", () => {
  const read = (from: Map<string, unknown>, key: string) => {
    if (!key) return undefined
    // GET /guest/links?kind=invite is a route of its own (a board's guest invites); the plain list answers links alone.
    if (/^\/guest\/links\?(.*&)?kind=invite(&|$)/.test(key)) return from.get("/guest/links?kind=invite")
    for (const [k, v] of from) if (key.startsWith(k)) return v
    return undefined
  }
  return {
    useFetch: (key: string) => {
      hoisted.keys.push(key)
      return {
        data: read(hoisted.answers, key),
        isLoading: false,
        isError: read(hoisted.errors, key),
        mutate: vi.fn(async () => void hoisted.rereads.push(key)),
      }
    },
    useFetchOnlyOnce: () => ({ data: { data: { user_uuid: hoisted.me.current } }, isLoading: false }),
  }
})
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => hoisted.confirm }))
vi.mock("@/services/guestService", async (real) => ({ ...(await real<typeof import("@/services/guestService")>()), turnOffGuestLink: hoisted.turnOff }))
// The real instance, its POST the test's: an invite says the server's msg, and a refusal the server's words.
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule(
  await vi.importActual<typeof import("@/lib/axiosInstance")>("@/lib/axiosInstance").then((real) => ({
    ...real,
    default: new Proxy(real.default, { get: (t, k) => (k === "post" ? hoisted.axiosPost : Reflect.get(t, k)) }),
  })),
))

import { BoardShareDialog } from "./boardShareDialog"
import { TooltipProvider } from "@/components/ui/tooltip"
import { inviteInputContract } from "@/lib/testing/shareInvite"
import { pinTestClock } from "@/lib/testing/testClock"

// The guests' invites write dates, so every test of the file runs on the one pinned clock (app/testClock.test.ts).
pinTestClock()

/** The board as GET /board/getBoardPermissions answers it: Ann a co-owner (an editor too), Bea an editor, Cal a commenter, Di a viewer. */
function serve(me: string, offers: Record<string, boolean>, editorsShare?: boolean) {
  hoisted.me.current = me
  hoisted.answers.set("/board/getBoardPermissions", {
    data: {
      board_uuid: "b1",
      board_title: "Launch plan",
      board_private: true,
      board_created_by: OWNER,
      board_owning_users: [ANN],
      board_editing_users: [ANN, BEA],
      board_commenting_users: [CAL],
      board_reading_users: [DI],
      ...(editorsShare === undefined ? {} : { board_editors_share: editorsShare }),
    },
  })
  hoisted.answers.set("/board/getBoardInfo/b1", { data: { board_uuid: "b1", ...offers } })
}
const MANAGES = { board_can_share: true, board_can_manage: true }

const open = () =>
  render(
    <TooltipProvider>
      <BoardShareDialog dialogOpenState setOpenState={() => {}} boardId="b1" />
    </TooltipProvider>,
  )
const press = (el: Element) => fireEvent.keyDown(el, { key: "Enter" })
const rowOf = (name: string) => screen.getByText(name).closest("[data-share-row]") as HTMLElement
const menuItems = async () => (await screen.findAllByRole("menuitem")).map((m) => m.textContent?.trim())
const refused = (msg: string) => Object.assign(new Error("Request failed with status code 403"), { isAxiosError: true, response: { status: 403, data: { msg } } })

describe("a board's share dialog, by who opens it", () => {
  afterEach(() => {
    cleanup()
    hoisted.answers.clear()
    hoisted.post.mockReset()
    hoisted.toast.mockReset()
  })

  it("lists each person once in their one role, a co-owner as Co-owner", () => {
    serve(OWNER.user_uuid, MANAGES)
    open()
    expect(screen.getAllByText("Ann Lee")).toHaveLength(1)
    expect(within(rowOf("Ann Lee")).getByText("Co-owner")).toBeTruthy()
    expect(within(rowOf("Bea Park")).getByText("Can edit")).toBeTruthy()
    expect(within(rowOf("Cal Moss")).getByText("Can comment")).toBeTruthy()
    expect(within(rowOf("Di Okafor")).getByText("Can view")).toBeTruthy()
    expect(within(rowOf("Sam Rivera")).getByText("Owner")).toBeTruthy()
  })

  it("lets the owner make a co-owner and give Can comment, by the server's one-role rule", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.post.mockResolvedValue({})
    open()
    press(screen.getByRole("button", { name: "Role: Can edit" }))
    expect(await menuItems()).toEqual(["Co-owner", "Can edit", "Can comment", "Can view"])
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }) // an open menu hides the page from the a11y tree
    press(await screen.findByRole("button", { name: "Bea Park: Can edit" }))
    await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: /^Co-owner/ })))
    expect(hoisted.post).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/updateBoardPermissions", payload: { board_uuid: "b1", add_co_owners: ["u-bea"] } }))
    expect(within(rowOf("Bea Park")).getByText("Co-owner")).toBeTruthy()
    press(screen.getByRole("button", { name: "Di Okafor: Can view" }))
    await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: /^Can comment/ })))
    expect(hoisted.post).toHaveBeenLastCalledWith(expect.objectContaining({ payload: { board_uuid: "b1", add_commenters: ["u-di"] } }))
  })

  it("lets the owner take a co-owner's access away whole", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.post.mockResolvedValue({})
    open()
    press(screen.getByRole("button", { name: "Ann Lee: Co-owner" }))
    await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: "Remove access" })))
    expect(hoisted.post).toHaveBeenCalledWith(expect.objectContaining({ payload: { board_uuid: "b1", remove_co_owners: ["u-ann"], remove_editors: ["u-ann"] } }))
    expect(screen.queryByText("Ann Lee")).toBeNull()
  })

  it("gives the owner and co-owners the editors-may-share switch, on unless turned off", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.post.mockResolvedValue({})
    open()
    const sw = screen.getByRole("switch", { name: "Editors can share" })
    expect(sw.getAttribute("aria-checked")).toBe("true")
    // The switch lets editors invite people, never make links (miro-33 M-4); the owner's card is there.
    expect(screen.getByText("They can invite people, up to Can edit.")).toBeTruthy()
    expect(document.querySelector("[data-guest-link-card]")).toBeTruthy()
    await act(async () => fireEvent.click(sw))
    expect(hoisted.post).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/updateBoard", payload: { board_uuid: "b1", board_editors_share: false } }))
    expect(screen.getByRole("switch", { name: "Editors can share" }).getAttribute("aria-checked")).toBe("false")
  })

  it("lets a co-owner give the roles below co-owner, never touching a co-owner", async () => {
    serve(ANN.user_uuid, MANAGES)
    open()
    expect(screen.getByRole("switch", { name: "Editors can share" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Ann Lee:/ })).toBeNull()
    expect(within(rowOf("Ann Lee")).getByText("Co-owner")).toBeTruthy()
    press(screen.getByRole("button", { name: "Role: Can edit" }))
    expect(await menuItems()).toEqual(["Can edit", "Can comment", "Can view"])
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" }) // an open menu hides the page from the a11y tree
    press(await screen.findByRole("button", { name: "Bea Park: Can edit" }))
    expect((await menuItems()).filter((t) => t !== "Remove access")).toEqual(["Can edit", "Can comment", "Can view"])
  })

  it("lets an editor invite up to Can edit while the switch is on, and change no one's access", async () => {
    serve(BEA.user_uuid, { board_can_share: true }, true)
    open()
    expect(screen.queryByRole("switch", { name: "Editors can share" })).toBeNull()
    expect(screen.queryByRole("button", { name: /^Di Okafor:/ })).toBeNull()
    // miro-33 M-4: links are the owner's and co-owners' alone; the server refuses an editor's.
    expect(document.querySelector("[data-guest-link-card]")).toBeNull()
    press(screen.getByRole("button", { name: "Role: Can edit" }))
    expect(await menuItems()).toEqual(["Can edit", "Can comment", "Can view"])
  })

  it("tells an editor sharing is off, with no invite and no guest link, when the switch is off", () => {
    hoisted.keys.length = 0
    serve(BEA.user_uuid, {}, false)
    open()
    expect(screen.getByText("The board's owner has turned off sharing by editors.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /^Role:/ })).toBeNull()
    expect(document.querySelector("[data-guest-link-card]")).toBeNull()
    expect(screen.queryByRole("switch")).toBeNull()
    // No guest is invited by one who may not share, and their invites are never asked for.
    expect(screen.queryByRole("region", { name: "Guests" })).toBeNull()
    expect(hoisted.keys.filter((k) => k.includes("kind=invite"))).toEqual([])
  })

  it("gives a commenter and a viewer no guests to invite, and never asks for the invites", () => {
    for (const me of [CAL.user_uuid, DI.user_uuid]) {
      hoisted.keys.length = 0
      serve(me, {})
      open()
      expect(screen.queryByRole("region", { name: "Guests" })).toBeNull()
      expect(hoisted.keys.filter((k) => k.includes("kind=invite"))).toEqual([])
      cleanup()
    }
  })

  it("says a refusal in the server's words, and puts the role back", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.post.mockRejectedValue(refused("Only the board's owner can make or remove co-owners."))
    open()
    press(screen.getByRole("button", { name: "Di Okafor: Can view" }))
    await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: /^Can edit/ })))
    await waitFor(() => expect(hoisted.toast).toHaveBeenCalled())
    expect(hoisted.toast.mock.calls[0][0]).toMatchObject({ title: "Couldn't change their access", description: "Only the board's owner can make or remove co-owners.", variant: "destructive" })
    expect(within(rowOf("Di Okafor")).getByText("Can view")).toBeTruthy()
  })

  it("says an invite's refusal in the server's words under the field (the switch went off meanwhile)", async () => {
    serve(BEA.user_uuid, { board_can_share: true }, true)
    const EVE = { user_uuid: "u-eve", user_name: "Eve Stone", user_full_name: "Eve Stone" }
    hoisted.post.mockImplementation(({ apiEndpoint }: { apiEndpoint: string }) =>
      apiEndpoint === "/board/searchUsers" ? Promise.resolve([EVE]) : Promise.reject(refused("The board's owner has turned off sharing by editors.")),
    )
    open()
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Eve" } })
    fireEvent.click(await screen.findByRole("option", { name: /Eve Stone/ }, { timeout: 2000 }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Invite" })))
    expect((await screen.findByRole("alert")).textContent).toBe("The board's owner has turned off sharing by editors.")
    expect(hoisted.post).toHaveBeenCalledWith(expect.objectContaining({ payload: { board_uuid: "b1", add_editors: ["u-eve"] } }))
  })

  it("says the switch's refusal in the server's words, and puts it back", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.post.mockRejectedValue(refused("Only the board's owner and co-owners can change that."))
    open()
    await act(async () => fireEvent.click(screen.getByRole("switch", { name: "Editors can share" })))
    expect(hoisted.toast.mock.calls[0][0]).toMatchObject({ description: "Only the board's owner and co-owners can change that." })
    expect(screen.getByRole("switch", { name: "Editors can share" }).getAttribute("aria-checked")).toBe("true")
  })
})

describe("a board's share dialog, inviting someone it can't find", () => {
  afterEach(() => {
    cleanup()
    hoisted.answers.clear()
    hoisted.post.mockReset()
    hoisted.toast.mockReset()
  })
  inviteInputContract({
    open: () => {
      serve("u-owner", MANAGES)
      open()
    },
    linkCard: true,
    toasts: () => hoisted.toast.mock.calls.length,
  })
})

// claude-boards-08 + miro-33: a guest invited by email to this one board, as a named guest grant
// (POST /board/inviteGuest), its role at most Can edit, an end of 7 to 90 days and never "for good",
// a password the email never carries. Whoever may share the board invites (MayShare); its owner and
// co-owners see, change and turn off every invite and read the link history; an editor sees and turns
// off only the invites they made. The server checks every rule and refuses in words, which the dialog says.
// Its invites come from GET /guest/links?kind=invite alone (an editor's: only theirs); the plain
// GET /guest/links is the board's links and never carries an invite (an editor's: none).
describe("a board's guests, invited by email to this board alone", () => {
  const GUESTS = "/guest/links"
  const INVITES = "/guest/links?kind=invite"
  const HISTORY = "/board/guestLinkHistory"
  const invite = (over: Record<string, unknown> = {}) => ({
    id: "i1", capability: "comment", expires_at: "2026-10-29T12:00:00Z", created_at: "2026-10-15T09:00:00Z",
    mine: true, has_password: false, invitee_email: "ext@partner.example", ...over,
  })
  const guests = () => screen.getByRole("region", { name: "Guests" })
  const conflict = (msg: string) => Object.assign(new Error("Request failed with status code 409"), { isAxiosError: true, response: { status: 409, data: { msg } } })
  afterEach(() => {
    cleanup()
    hoisted.answers.clear()
    hoisted.errors.clear()
    hoisted.keys.length = 0
    hoisted.rereads.length = 0
    hoisted.post.mockReset()
    hoisted.axiosPost.mockReset()
    hoisted.toast.mockReset()
    hoisted.confirm.mockReset()
    hoisted.turnOff.mockReset()
  })
  const invitesReread = () => hoisted.rereads.filter((k) => k.includes("kind=invite"))

  it("lets the owner invite a guest by email to comment, for 30 days, with a password the email never carries", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.axiosPost.mockResolvedValue({
      data: { msg: "Invited guest@outside.example.", data: { grant_id: "g-new", invitee_email: "guest@outside.example", capability: "comment", expires_at: "2026-11-14T12:00:00Z", mailed: true } },
    })
    open()
    const section = guests()
    fireEvent.change(within(section).getByRole("textbox", { name: "Guest's email" }), { target: { value: "guest@outside.example" } })
    expect(within(section).getByRole("button", { name: "Guest permission: Can comment" })).toBeTruthy()
    press(within(section).getByRole("button", { name: "Ends: 14 days" }))
    await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: "30 days" })))
    fireEvent.click(within(section).getByRole("button", { name: "Add a password" }))
    fireEvent.change(within(section).getByLabelText("Link password"), { target: { value: "open-sesame-7" } })
    expect(within(section).getByText(/isn.t in the email/)).toBeTruthy()
    await act(async () => fireEvent.click(within(section).getByRole("button", { name: "Invite guest" })))
    expect(hoisted.axiosPost).toHaveBeenCalledWith("/board/inviteGuest", { board_uuid: "b1", email: "guest@outside.example", role: "comment", days: 30, password: "open-sesame-7" })
    expect((await within(section).findByRole("status")).textContent).toBe("Invited guest@outside.example.")
  })

  it("offers a guest Can view, Can comment or Can edit and never co-owner, to the owner and to an editor alike", async () => {
    for (const [me, offers] of [[OWNER.user_uuid, MANAGES], [BEA.user_uuid, { board_can_share: true }]] as const) {
      serve(me, offers, true)
      hoisted.answers.set(GUESTS, { data: [] })
      hoisted.answers.set(INVITES, { data: [] })
      open()
      press(within(guests()).getByRole("button", { name: "Guest permission: Can comment" }))
      expect(await menuItems()).toEqual(["Can view", "Can comment", "Can edit"])
      cleanup()
    }
  })

  it("ends an invite in 7, 14, 30 or 90 days and never for good, within the workspace's cap", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    open()
    press(within(guests()).getByRole("button", { name: "Ends: 14 days" }))
    expect(await menuItems()).toEqual(["7 days", "14 days", "30 days", "90 days"])
    cleanup()
    hoisted.answers.set(GUESTS, { data: [], max_days: 30 })
    hoisted.answers.set(INVITES, { data: [], max_days: 30 })
    open()
    expect(within(guests()).getByText("Links in this workspace last at most 30 days.")).toBeTruthy()
    press(within(guests()).getByRole("button", { name: "Ends: 14 days" }))
    expect(await menuItems()).toEqual(["7 days", "14 days", "30 days"])
  })

  it("shows an editor only the invites they made, to turn off but not change, and none of the board's links", () => {
    serve(BEA.user_uuid, { board_can_share: true }, true)
    // The server answers an editor's lists so: the plain one no links, the invites only theirs.
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [invite()] })
    open()
    const rows = [...guests().querySelectorAll<HTMLElement>("[data-guest-invite-row]")]
    expect(rows.map((r) => r.textContent?.includes("ext@partner.example"))).toEqual([true])
    expect(within(rows[0]).getByRole("button", { name: /^Turn off/ })).toBeTruthy()
    expect(within(rows[0]).queryByRole("button", { name: /^Change/ })).toBeNull()
  })

  it("shows the link history to the owner and a co-owner, and never asks for it for an editor", async () => {
    const event = { action: "board.guest_invited", summary: "Invited ext@partner.example to comment", actor: "Sam Rivera", at: "2026-10-14T09:00:00Z" }
    for (const me of [OWNER.user_uuid, ANN.user_uuid]) {
      serve(me, MANAGES)
      hoisted.answers.set(GUESTS, { data: [] })
      hoisted.answers.set(INVITES, { data: [] })
      hoisted.answers.set(HISTORY, { data: [event] })
      open()
      fireEvent.click(screen.getByRole("button", { name: "Link history" }))
      expect(await screen.findByText(event.summary)).toBeTruthy()
      cleanup()
    }
    hoisted.keys.length = 0
    serve(BEA.user_uuid, { board_can_share: true }, true)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    open()
    expect(guests()).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Link history" })).toBeNull()
    expect(hoisted.keys.filter((k) => k.startsWith(HISTORY))).toEqual([])
  })

  it("says a refused invite in the server's words and keeps what was typed", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.axiosPost.mockRejectedValue(conflict("That address already has a live invite to this board."))
    open()
    const section = guests()
    const email = within(section).getByRole("textbox", { name: "Guest's email" })
    fireEvent.change(email, { target: { value: "ext@partner.example" } })
    expect(invitesReread()).toEqual([])
    await act(async () => fireEvent.click(within(section).getByRole("button", { name: "Invite guest" })))
    expect((await within(section).findByRole("alert")).textContent).toBe("That address already has a live invite to this board.")
    expect(email).toHaveValue("ext@partner.example")
    expect(hoisted.axiosPost).toHaveBeenCalledWith("/board/inviteGuest", { board_uuid: "b1", email: "ext@partner.example", role: "comment", days: 14 })
    // A 409 means the invites changed meanwhile: they are read again.
    expect(invitesReread()).toHaveLength(1)
  })

  it("reads the invites again after a 503 too, saying the server's words", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.axiosPost.mockRejectedValue(Object.assign(new Error("Request failed with status code 503"), { isAxiosError: true, response: { status: 503, data: { msg: "Email is busy. Try again in a minute." } } }))
    open()
    const section = guests()
    fireEvent.change(within(section).getByRole("textbox", { name: "Guest's email" }), { target: { value: "ext@partner.example" } })
    await act(async () => fireEvent.click(within(section).getByRole("button", { name: "Invite guest" })))
    expect((await within(section).findByRole("alert")).textContent).toBe("Email is busy. Try again in a minute.")
    expect(invitesReread()).toHaveLength(1)
  })

  it("shows no row for a link an older server answers to the invites' read, only that there are no guests yet", () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    // A server that ignores kind=invite answers the board's links: no guest's address on any row.
    hoisted.answers.set(INVITES, { data: [{ id: "l1", capability: "comment", expires_at: "2026-10-29T12:00:00Z", created_at: "2026-10-15T09:00:00Z", mine: true, has_password: false }] })
    open()
    expect(guests().querySelectorAll("[data-guest-invite-row]")).toHaveLength(0)
    expect(within(guests()).getByText("No guests yet. A guest opens this board alone, with no account.")).toBeTruthy()
  })

  it("says there are no guests yet when the board has none", () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    open()
    expect(within(guests()).getByText("No guests yet. A guest opens this board alone, with no account.")).toBeTruthy()
    expect(guests().querySelector("[data-guest-invites-failed]")).toBeNull()
  })

  it("turns an invite off only once its owner confirms, then reads the invites again", async () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [invite()] })
    hoisted.turnOff.mockResolvedValue(undefined)
    open()
    fireEvent.click(within(guests()).getByRole("button", { name: "Turn off ext@partner.example's invite" }))
    expect(hoisted.confirm).toHaveBeenCalledTimes(1)
    const asked = hoisted.confirm.mock.calls[0][0] as { confirmText: string; destructive: boolean; onConfirm: () => unknown }
    expect(asked).toMatchObject({ confirmText: "Turn off invite", destructive: true })
    expect(hoisted.turnOff).not.toHaveBeenCalled()
    expect(invitesReread()).toEqual([])
    await act(async () => void asked.onConfirm())
    expect(hoisted.turnOff).toHaveBeenCalledWith("i1")
    await waitFor(() => expect(invitesReread()).toHaveLength(1))
  })

  it("lets the owner and a co-owner change every invite, each row saying its role, its end, its password and whose it is", async () => {
    const rows = [invite(), invite({ id: "i2", invitee_email: "two@partner.example", capability: "view", expires_at: "2026-10-22T12:00:00Z", mine: false, has_password: true })]
    for (const me of [OWNER.user_uuid, ANN.user_uuid]) {
      serve(me, MANAGES)
      hoisted.answers.set(GUESTS, { data: [] })
      hoisted.answers.set(INVITES, { data: rows })
      open()
      const shown = [...guests().querySelectorAll<HTMLElement>("[data-guest-invite-row]")]
      expect(shown.map((r) => r.querySelector("[data-link-facts]")?.textContent)).toEqual([
        "Can comment · ends in 14 days · No password · yours",
        "Can view · ends in 7 days · Password set",
      ])
      expect(within(shown[0]).getByRole("button", { name: "Change ext@partner.example's invite" })).toBeTruthy()
      fireEvent.click(within(shown[1]).getByRole("button", { name: "Change two@partner.example's invite" }))
      // Changed as a link is, its end 7 to 90 days and never "Does not expire".
      const change = guests().querySelector<HTMLElement>("[data-link-change]")!
      press(within(change).getByRole("button", { name: "Link expires: Keeps its end" }))
      expect(await menuItems()).toEqual(["Expires in 7 days", "Expires in 14 days", "Expires in 30 days", "Expires in 90 days"])
      cleanup()
    }
  })

  it("holds the invite form under a label that holds guest links back", () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.answers.set("/labels/items/board/b1", { data: { id: "l-c", name: "Confidential", colour: "red", rank: 2, rules: ["no_guest_links", "no_export"] } })
    open()
    expect(guests().querySelector("[data-label-held='no_guest_links']")).toBeTruthy()
    expect(within(guests()).queryByRole("textbox", { name: "Guest's email" })).toBeNull()
    expect(within(guests()).queryByRole("button", { name: "Invite guest" })).toBeNull()
  })

  it("says the invites couldn't load, and Try again asks for them again", () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.errors.set(INVITES, new Error("Request failed with status code 500"))
    open()
    const failed = guests().querySelector<HTMLElement>("[data-guest-invites-failed]")!
    expect(failed.textContent).toContain("Couldn't load the guests.")
    expect(invitesReread()).toEqual([])
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }))
    expect(invitesReread()).toHaveLength(1)
  })

  it("says the history couldn't load, and Try again asks for it again", () => {
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.errors.set(HISTORY, new Error("Request failed with status code 500"))
    open()
    fireEvent.click(screen.getByRole("button", { name: "Link history" }))
    const history = guests().querySelector<HTMLElement>("[data-guest-link-history]")!
    expect(history.textContent).toContain("Couldn't load the history.")
    expect(hoisted.rereads.filter((k) => k.startsWith(HISTORY))).toEqual([])
    fireEvent.click(within(history).getByRole("button", { name: "Try again" }))
    expect(hoisted.rereads.filter((k) => k.startsWith(HISTORY))).toHaveLength(1)
  })

  it("never asks the owner's history until Link history is tapped", () => {
    hoisted.keys.length = 0
    serve(OWNER.user_uuid, MANAGES)
    hoisted.answers.set(GUESTS, { data: [] })
    hoisted.answers.set(INVITES, { data: [] })
    hoisted.answers.set(HISTORY, { data: [] })
    open()
    expect(screen.getByRole("button", { name: "Link history" })).toBeTruthy()
    expect(hoisted.keys.filter((k) => k.startsWith(HISTORY))).toEqual([])
  })
})
