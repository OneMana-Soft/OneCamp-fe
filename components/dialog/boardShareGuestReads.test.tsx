import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react"
import { SWRConfig } from "swr"

// The share dialog's Guests read on their own (GET /guest/links?kind=invite, and GET
// /board/guestLinkHistory once Link history opens), through the app's real useFetch. Whatever
// those reads do (fail, never answer, answer what the guests can't draw), the dialog opens, its
// people keep their roles and can be given others, the link card works, and the guests say
// their state under their own heading. The board specs that never answered those reads lost the
// whole dialog to an answer that wasn't a list.

const OWNER = { user_uuid: "u-owner", user_name: "Sam Rivera", user_full_name: "Sam Rivera" }
const ANN = { user_uuid: "u-ann", user_name: "Ann Lee", user_full_name: "Ann Lee" }
const BEA = { user_uuid: "u-bea", user_name: "Bea Park", user_full_name: "Bea Park" }

const hoisted = vi.hoisted(() => ({
  /** How the two guest reads answer, per test: a promise of the response, or one that rejects or never settles. */
  invites: (() => new Promise(() => {})) as () => Promise<unknown>,
  history: (() => new Promise(() => {})) as () => Promise<unknown>,
  /** Every address read, in order. */
  asked: [] as string[],
  post: vi.fn(),
  toast: vi.fn(),
}))

const answer = (data: unknown) => Promise.resolve({ data })
const fails = (status: number, msg: string) => () => Promise.reject({ config: { method: "get" }, response: { status, data: { msg } } })
const never = () => new Promise(() => {})

vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: (url: string) => {
      hoisted.asked.push(url)
      if (/^\/guest\/links\?(.*&)?kind=invite(&|$)/.test(url)) return hoisted.invites()
      if (url.startsWith("/board/guestLinkHistory")) return hoisted.history()
      if (url.startsWith("/guest/links")) return answer({ data: [], publish_allowed: true, max_days: 0 })
      if (url.startsWith("/board/getBoardPermissions")) {
        return answer({
          data: {
            board_uuid: "b1", board_title: "Launch plan", board_private: true, board_created_by: OWNER,
            board_owning_users: [ANN], board_editing_users: [ANN, BEA], board_commenting_users: [], board_reading_users: [],
          },
        })
      }
      if (url.startsWith("/board/getBoardInfo/b1")) return answer({ data: { board_uuid: "b1", board_can_share: true, board_can_manage: true } })
      if (url === "/user/profile") return answer({ data: { user_uuid: OWNER.user_uuid } })
      return answer({ data: null })
    },
    post: vi.fn(),
  },
}))
vi.mock("react-redux", () => ({ useSelector: () => undefined, useDispatch: () => vi.fn() }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isTablet: false, isDesktop: true }) }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
vi.mock("@/services/invitationService", async () => (await import("@/lib/testing/shareInvite")).invitationModule())
vi.mock("@/components/guest/BoardEmbedRow", () => ({ BoardEmbedRow: () => null }))
vi.mock("@/hooks/use-toast", () => ({ toast: hoisted.toast, useToast: () => ({ toast: hoisted.toast }) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: hoisted.post, isSubmitting: false }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))

const { BoardShareDialog } = await import("./boardShareDialog")
const { TooltipProvider } = await import("@/components/ui/tooltip")

// A cache of its own per render, and no retries: one read, one outcome.
const open = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <TooltipProvider>
        <BoardShareDialog dialogOpenState setOpenState={() => {}} boardId="b1" />
      </TooltipProvider>
    </SWRConfig>,
  )
const guests = () => screen.getByRole("region", { name: "Guests" })
/** The Guests, once the board's reads say this reader may share it. */
const guestsShown = () => screen.findByRole("region", { name: "Guests" })
const rowOf = (name: string) => screen.getByText(name).closest("[data-share-row]") as HTMLElement
const asked = (prefix: string) => hoisted.asked.filter((u) => u.startsWith(prefix))

/** The dialog's own parts, drawn and working: its people in their roles, a role given, the link card switched on. */
async function dialogStillWorks() {
  expect(await screen.findByText("Ann Lee")).toBeTruthy()
  expect(within(rowOf("Ann Lee")).getByText("Co-owner")).toBeTruthy()
  expect(within(rowOf("Bea Park")).getByText("Can edit")).toBeTruthy()
  expect(within(rowOf("Sam Rivera")).getByText("Owner")).toBeTruthy()
  hoisted.post.mockResolvedValue({})
  fireEvent.keyDown(screen.getByRole("button", { name: "Bea Park: Can edit" }), { key: "Enter" })
  await act(async () => fireEvent.click(await screen.findByRole("menuitem", { name: /^Can comment/ })))
  expect(hoisted.post).toHaveBeenCalledWith(expect.objectContaining({ payload: { board_uuid: "b1", add_commenters: ["u-bea"] } }))
  expect(within(rowOf("Bea Park")).getByText("Can comment")).toBeTruthy()
  const link = screen.getByRole("switch", { name: "Anyone with the link" })
  fireEvent.click(link)
  expect(link.getAttribute("aria-checked")).toBe("true")
}

afterEach(() => {
  cleanup()
  hoisted.asked.length = 0
  hoisted.invites = never
  hoisted.history = never
  hoisted.post.mockReset()
  hoisted.toast.mockReset()
})

describe("a board's share dialog, whatever its guests' reads do", () => {
  it("works when both guest reads fail, and the guests say so in their own place, each with Try again", async () => {
    hoisted.invites = fails(503, "Couldn't load the links. Try again.")
    hoisted.history = fails(503, "Couldn't read the board's link history. Try again.")
    open()
    const failed = await within(await guestsShown()).findByText(/Couldn't load the guests\./)
    await dialogStillWorks()
    // The invite form stands: inviting doesn't wait on the list.
    expect(within(guests()).getByRole("textbox", { name: "Guest's email" })).toBeTruthy()
    fireEvent.click(within(guests()).getByRole("button", { name: "Link history" }))
    const history = await within(guests()).findByText(/Couldn't load the history\./)
    // Each Try again asks its own read again, and only that one.
    const invitesBefore = asked("/guest/links?").filter((u) => u.includes("kind=invite")).length
    const historyBefore = asked("/board/guestLinkHistory").length
    hoisted.invites = () => answer({ data: [], max_days: 0 })
    fireEvent.click(within(failed).getByRole("button", { name: "Try again" }))
    expect(await within(guests()).findByText(/No guests yet\./)).toBeTruthy()
    expect(asked("/guest/links?").filter((u) => u.includes("kind=invite")).length).toBe(invitesBefore + 1)
    hoisted.history = () => answer({ msg: "Success", data: [] })
    fireEvent.click(within(history).getByRole("button", { name: "Try again" }))
    expect(await within(guests()).findByText("No changes to its links yet.")).toBeTruthy()
    expect(asked("/board/guestLinkHistory").length).toBe(historyBefore + 1)
    // The guests' failures are said in place, never as a toast.
    expect(hoisted.toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }))
  })

  it("works while both guest reads never answer, the guests and their history each showing they're loading", async () => {
    open()
    await dialogStillWorks()
    expect(within(await guestsShown()).getByLabelText("Loading the guests")).toBeTruthy()
    expect(within(guests()).getByRole("textbox", { name: "Guest's email" })).toBeTruthy()
    fireEvent.click(within(guests()).getByRole("button", { name: "Link history" }))
    expect(within(guests()).getByLabelText("Loading the history")).toBeTruthy()
    expect(asked("/board/guestLinkHistory")).toHaveLength(1)
  })

  it("reads an answer that isn't a list (an older or a faked server's) as no guests and no changes", async () => {
    hoisted.invites = () => answer({ msg: "ok", data: {} })
    hoisted.history = () => answer({ msg: "ok", data: null })
    open()
    expect(await within(await guestsShown()).findByText(/No guests yet\./)).toBeTruthy()
    await dialogStillWorks()
    fireEvent.click(within(guests()).getByRole("button", { name: "Link history" }))
    expect(await within(guests()).findByText("No changes to its links yet.")).toBeTruthy()
  })

  it("keeps an answer the guests can't draw under their own heading, with Try again, and the dialog working", async () => {
    // An address that isn't text can't be drawn: whatever breaks the guests breaks only them.
    hoisted.invites = () => answer({ data: [{ id: "i1", capability: "comment", expires_at: null, invitee_email: { address: "ext@partner.example" } }] })
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      open()
      expect(await within(await guestsShown()).findByText("Couldn't show the guests.")).toBeTruthy()
      expect(within(guests()).getByRole("button", { name: "Try again" })).toBeTruthy()
      expect(within(guests()).getByRole("heading", { name: "Guests" })).toBeTruthy()
      await dialogStillWorks()
    } finally {
      quiet.mockRestore()
    }
  })
})
