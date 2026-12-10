import { fireEvent, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { InviteOutcome } from "@/services/invitationService"

/**
 * The share dialogs' one invite input (V-1461), as each dialog's own test
 * drives it: a search that finds no one says so; a whole address no one in
 * the workspace has is offered as a workspace invite to whoever may invite
 * (the member's own POST /invitations) and the row says how it went, refused,
 * unreached or made with no email (its link to copy), never a toast; everyone
 * else is told to ask an admin, or
 * to share a link where the dialog has a link card. vi.mock is hoisted above
 * the imports, so a test reaches this inside its factories:
 *
 *   vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
 *   vi.mock("@/services/invitationService", async () => (await import("@/lib/testing/shareInvite")).invitationModule())
 */
export const inviteInput = {
  /** The reader's capabilities: "invitation.create" or none. */
  caps: new Set<string>(),
  /** Whether the capability answer is still coming (useCapabilities' isLoading). */
  loading: false,
  invite: vi.fn<(email: string, asAdmin: boolean) => Promise<InviteOutcome>>(),
}

export const capabilitiesModule = () => ({
  useCapabilities: () => ({ can: (c: string) => !inviteInput.loading && inviteInput.caps.has(c), caps: {}, isLoading: inviteInput.loading, isError: false, mutate: () => {} }),
})

export const invitationModule = () => ({ invite: (email: string, asAdmin: boolean) => inviteInput.invite(email, asAdmin) })

const ADDRESS = "new@outside.test"
const INVITE_ROW = `Invite ${ADDRESS} to the workspace`
const LINK = "https://camp.example/invite/accept?token=t1"
const OFFLINE = "The server could not be reached. Check your connection and try again in a moment."

/** A paragraph whose whole text is `text`, a button inside it or not. */
const line = (text: string) => screen.findByText((_, el) => el?.tagName === "P" && el.textContent === text)

export function inviteInputContract(o: {
  /** Renders the dialog with its invite input showing; its search finds no one for "zq" or the address. */
  open: () => unknown
  /** The input's name: "Add people", or "Add people or teams" with teams. */
  field?: string
  /** Whether the dialog draws a link card ([data-guest-link-card]) for this reader. */
  linkCard: boolean
  /** The toasts the dialog raised so far. */
  toasts: () => number
}) {
  const type = async (text: string) => {
    const box = await screen.findByRole("combobox", { name: o.field ?? "Add people" })
    fireEvent.change(box, { target: { value: text } })
    return box
  }

  describe("its one invite input (V-1461)", () => {
    beforeEach(() => {
      inviteInput.caps.clear()
      inviteInput.loading = false
      inviteInput.invite.mockReset()
    })

    it("says when no one in the workspace matches, and Enter then sends nothing", async () => {
      await o.open()
      const box = await type("zq")
      expect(await line("No one in your workspace matches")).toBeTruthy()
      fireEvent.keyDown(box, { key: "Enter" })
      expect(screen.queryByRole("button", { name: "Invite" })).toBeNull()
      expect(inviteInput.invite).not.toHaveBeenCalled()
    })

    it("offers whoever may invite an address no one has, sends the workspace invite once and says so in the row", async () => {
      inviteInput.caps.add("invitation.create")
      inviteInput.invite.mockResolvedValue({ ok: true, answer: { email_sent: true } })
      await o.open()
      const box = await type(ADDRESS)
      expect(await line("No one in your workspace matches")).toBeTruthy()
      fireEvent.click(await screen.findByRole("option", { name: INVITE_ROW }))
      expect(await line(`Invited ${ADDRESS}. Share with them once they join.`)).toBeTruthy()
      fireEvent.keyDown(box, { key: "Enter" })
      expect(inviteInput.invite).toHaveBeenCalledTimes(1)
      expect(inviteInput.invite).toHaveBeenCalledWith(ADDRESS, false)
      expect(o.toasts()).toBe(0)
    })

    // The invitation was made but its email didn't go (no email provider on
    // this server, the day's limit, a refused sender): the row says so in the
    // invite dialogs' own words and hands over the link, never "Invited".
    it("says an invitation whose email didn't go in the invite dialogs' words, with its link to copy in the row", async () => {
      inviteInput.caps.add("invitation.create")
      inviteInput.invite.mockResolvedValue({ ok: true, answer: { email_sent: false, email_error: "email isn't set up on this server", invite_link: LINK } })
      const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined)
      Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true })
      await o.open()
      await type(ADDRESS)
      fireEvent.click(await screen.findByRole("option", { name: INVITE_ROW }))
      const said = await line("Invitation created. Couldn't email it: email isn't set up on this server. Copy the link instead.")
      expect(screen.queryByText(/^Invited /)).toBeNull()
      fireEvent.click(within(said.closest<HTMLElement>("[data-share-invite-none]")!).getByRole("button", { name: "Copy invitation link" }))
      expect(writeText).toHaveBeenCalledWith(LINK)
      expect(inviteInput.invite).toHaveBeenCalledTimes(1)
      expect(o.toasts()).toBe(0)
    })

    it("says a refusal in the server's words, and no connection, in the row and never a toast", async () => {
      inviteInput.caps.add("invitation.create")
      inviteInput.invite
        .mockResolvedValueOnce({ ok: false, msg: "Only admins can invite people here.", code: "forbidden" })
        .mockResolvedValueOnce({ ok: false, msg: OFFLINE })
      await o.open()
      await type(ADDRESS)
      fireEvent.click(await screen.findByRole("option", { name: INVITE_ROW }))
      expect((await screen.findByRole("alert")).textContent).toBe("Only admins can invite people here.")
      fireEvent.click(screen.getByRole("option", { name: INVITE_ROW }))
      expect(await line(OFFLINE)).toBeTruthy()
      expect(screen.getAllByRole("alert")).toHaveLength(1)
      expect(o.toasts()).toBe(0)
    })

    it(o.linkCard ? "tells everyone else to ask an admin, or share a link, and points at the link card" : "tells everyone else to ask an admin, with no link to share here", async () => {
      await o.open()
      await type(ADDRESS)
      if (o.linkCard) {
        expect(await line(`${ADDRESS} isn't in your workspace: ask an admin, or share a link`)).toBeTruthy()
        fireEvent.click(screen.getByRole("button", { name: "share a link" }))
        expect(document.activeElement?.closest("[data-guest-link-card]")).toBeTruthy()
      } else {
        expect(await line(`${ADDRESS} isn't in your workspace: ask an admin`)).toBeTruthy()
      }
      expect(screen.queryByRole("option", { name: INVITE_ROW })).toBeNull()
      expect(inviteInput.invite).not.toHaveBeenCalled()
    })
  })
}
