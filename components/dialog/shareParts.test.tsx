import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/hooks/useCapabilities", async () => (await import("@/lib/testing/shareInvite")).capabilitiesModule())
const post = vi.hoisted(() => vi.fn())
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { post } }))

import { AccessCard, AccessTile, CopyLinkButton, GeneralAccessMark, ShareTokenInvite, ShareUserRow, generalAccessLine, levelRoles, withoutOwner } from "./shareParts"
import { inviteInput } from "@/lib/testing/shareInvite"

afterEach(cleanup)

const sam = { user_uuid: "u1", user_full_name: "Sam Rivera" } as never
const maya = { user_uuid: "u2", user_full_name: "Maya Chen", user_email_id: "maya@acme.test" } as never
const ROLES = [{ value: "editor", label: "Can edit" }, { value: "viewer", label: "Can view" }]

// The share dialog in v3 (content.md D18): sentence case, one primary (Invite,
// and only once someone is picked), Copy link secondary, access as cards.
describe("the share dialogs' source", () => {
  for (const f of ["components/dialog/shareParts.tsx", "components/dialog/docShareDialog.tsx", "components/dialog/boardShareDialog.tsx", "components/calendar/sharing/shareCalendarDialog.tsx"]) {
    it(`${f} has no uppercase eyebrow and no second primary`, () => {
      const src = readFileSync(f, "utf8")
      expect(src).not.toMatch(/\buppercase\b|eyebrowClass/)
      expect(src).not.toMatch(/<Button onClick=\{[^}]*\}>Done/)
    })
  }
})

describe("the invite row", () => {
  it("shows Invite, the one primary, only once someone is picked", async () => {
    vi.useFakeTimers()
    const search = vi.fn().mockResolvedValue([maya, sam])
    const onInvite = vi.fn().mockResolvedValue(undefined)
    render(<ShareTokenInvite search={search} roles={ROLES} defaultRole="editor" existing={new Set(["u1"])} onInvite={onInvite} />)
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull()
    fireEvent.change(screen.getByRole("combobox", { name: "Add people" }), { target: { value: "ma" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(350) })
    vi.useRealTimers()
    // Someone with access already says so and can't be picked.
    expect(screen.getByText("Already has access")).toBeTruthy()
    fireEvent.click(screen.getByRole("option", { name: /Maya Chen/ }))
    const invite = screen.getByRole("button", { name: "Invite" })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(1)
    await act(async () => fireEvent.click(invite))
    expect(onInvite).toHaveBeenCalledWith([{ kind: "user", id: "u2", name: "Maya Chen", user: maya }], "editor", null)
    expect(screen.queryByRole("button", { name: "Invite" })).toBeNull()
  })

  // Review, 15 Oct 2026: typing a name in Japanese, the Enter that picks the
  // word picked whoever was highlighted, or sent the invites (lib/keys/ime.ts).
  // Safari's says keyCode 229 and not isComposing.
  it("leaves an input method's Enter to pick its word, never a person", async () => {
    vi.useFakeTimers()
    const onInvite = vi.fn().mockResolvedValue(undefined)
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([maya])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={onInvite} />)
    const box = screen.getByRole("combobox", { name: "Add people" })
    fireEvent.change(box, { target: { value: "ma" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(350) })
    vi.useRealTimers()
    fireEvent.keyDown(box, { key: "Enter", isComposing: true })
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(0)
    expect(onInvite).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: "Enter" })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(1)
  })

  it("and the doc's invite row, with teams, leaves it too", async () => {
    vi.useFakeTimers()
    const onInvite = vi.fn().mockResolvedValue(undefined)
    render(
      <ShareTokenInvite
        search={vi.fn().mockResolvedValue([maya])}
        teams={[{ team_uuid: "t1", team_name: "Marketing" }]}
        roles={levelRoles(["edit", "view"])}
        defaultRole="edit"
        until
        existing={new Set()}
        onInvite={onInvite}
      />,
    )
    const box = screen.getByRole("combobox", { name: "Add people or teams" })
    fireEvent.change(box, { target: { value: "ma" } })
    await act(async () => { await vi.advanceTimersByTimeAsync(350) })
    vi.useRealTimers()
    fireEvent.keyDown(box, { key: "Enter", isComposing: true })
    fireEvent.keyDown(box, { key: "Enter", keyCode: 229 })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(0)
    expect(onInvite).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: "Enter" })
    expect(document.querySelectorAll("[data-share-chip]")).toHaveLength(1)
  })
})

// DESIGN-BUILD-3, 20 Oct 2026: at 390 the level picker cut the field's
// placeholder mid-word ("Add people by name or e"). Under about 420px of
// row, the field takes its own line and the picker sits under it.
describe("the invite row on a narrow dialog", () => {
  const field = () => screen.getByRole("combobox")
  const container = () => field().closest("[data-share-field-row]") as HTMLElement
  it("puts the level under the field in a narrow container, for every share dialog", () => {
    render(<ShareTokenInvite search={vi.fn()} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    expect(container().className).toMatch(/(^|\s)@container(\s|$)/)
    expect(field().className).toMatch(/@max-\[26\.25rem\]:basis-full/)
    cleanup()
    render(<ShareTokenInvite search={vi.fn()} teams={[]} roles={levelRoles(["edit", "view"])} defaultRole="view" until existing={new Set()} onInvite={vi.fn()} />)
    expect(container().className).toMatch(/(^|\s)@container(\s|$)/)
    expect(field().className).toMatch(/@max-\[26\.25rem\]:basis-full/)
  })
})

// V-1461: the one invite input says when no one matches, and offers an
// address no one has as a workspace invite (the member's own POST
// /invitations, its refusal said in the row) to whoever may invite.
describe("the invite input with no one to pick", () => {
  const ADDRESS = "new@outside.test"
  const box = () => screen.getByRole("combobox", { name: "Add people" })
  const answered = (status: number, msg: string) => Object.assign(new Error(`Request failed with status code ${status}`), { isAxiosError: true, response: { status, data: { msg } } })
  afterEach(() => {
    inviteInput.caps.clear()
    inviteInput.loading = false
    post.mockReset()
  })

  it("says nothing until the search answers, then that no one matches", async () => {
    let answer: (v: never[]) => void = () => {}
    const search = vi.fn(() => new Promise<never[]>((r) => (answer = r)))
    render(<ShareTokenInvite search={search} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: "zq" } })
    await waitFor(() => expect(search).toHaveBeenCalledWith("zq"))
    expect(screen.queryByText("No one in your workspace matches")).toBeNull()
    await act(async () => answer([]))
    expect(await screen.findByText("No one in your workspace matches")).toBeTruthy()
  })

  it("sends the member's own workspace invite from the keyboard, once, with the toast left to the row", async () => {
    inviteInput.caps.add("invitation.create")
    post.mockResolvedValue({ data: { email_sent: true } })
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: ADDRESS } })
    const row = await screen.findByRole("option", { name: `Invite ${ADDRESS} to the workspace` })
    expect(box().getAttribute("aria-activedescendant")).toBe(row.id)
    fireEvent.keyDown(box(), { key: "Enter" })
    expect(await screen.findByText(`Invited ${ADDRESS}. Share with them once they join.`)).toBeTruthy()
    fireEvent.keyDown(box(), { key: "Enter" })
    expect(post).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith("/invitations", { email: ADDRESS }, expect.objectContaining({ suppressErrorToast: true }))
  })

  it("says the server's 403 and an unreached server in the row", async () => {
    inviteInput.caps.add("invitation.create")
    post.mockRejectedValueOnce(answered(403, "Inviting people is turned off for members.")).mockRejectedValueOnce(Object.assign(new Error("Network Error"), { isAxiosError: true }))
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: ADDRESS } })
    fireEvent.click(await screen.findByRole("option", { name: `Invite ${ADDRESS} to the workspace` }))
    expect((await screen.findByRole("alert")).textContent).toBe("Inviting people is turned off for members.")
    fireEvent.click(screen.getByRole("option", { name: `Invite ${ADDRESS} to the workspace` }))
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("The server could not be reached. Check your connection and try again in a moment."))
  })

  // V-1515: the row fails closed. Until the reader's capabilities are in, it offers nothing and tells no one to ask an
  // admin: the box reads as it did before the row was there, then the row says what this reader may do.
  it("offers nothing, and tells no one to ask an admin, until the capability answer is in", async () => {
    inviteInput.caps.add("invitation.create")
    inviteInput.loading = true
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: ADDRESS } })
    expect(await screen.findByText("No one in your workspace matches")).toBeTruthy()
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(screen.queryByRole("option")).toBeNull()
    expect(screen.queryByText(/isn't in your workspace/)).toBeNull()
    expect(box().getAttribute("aria-expanded")).toBe("false")
    fireEvent.keyDown(box(), { key: "Enter" })
    expect(post).not.toHaveBeenCalled()
    inviteInput.loading = false
    fireEvent.change(box(), { target: { value: `${ADDRESS} ` } })
    const row = await screen.findByRole("option", { name: `Invite ${ADDRESS} to the workspace` })
    expect(box().getAttribute("aria-expanded")).toBe("true")
    expect(box().getAttribute("aria-activedescendant")).toBe(row.id)
  })

  it("offers a member found by their address, never an invite", async () => {
    inviteInput.caps.add("invitation.create")
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([maya])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: "maya@acme.test" } })
    expect(await screen.findByRole("option", { name: /Maya Chen/ })).toBeTruthy()
    expect(screen.queryByRole("option", { name: /^Invite / })).toBeNull()
    expect(screen.queryByText("No one in your workspace matches")).toBeNull()
  })

  it("searching a project's people, says no one in the project matches and offers no workspace invite", async () => {
    inviteInput.caps.add("invitation.create")
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([])} from="project" roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: ADDRESS } })
    expect(await screen.findByText("No one in the project matches")).toBeTruthy()
    // Settled first, the row's code in: run alone, it may still be coming, and a row drawn once it came must not be there.
    await act(async () => {
      await import("@/components/dialog/shareInviteRow")
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(screen.queryByRole("option")).toBeNull()
    expect(screen.queryByText(/isn't in your workspace/)).toBeNull()
  })

  it("gives the invite row a finger's height on a touch screen", async () => {
    inviteInput.caps.add("invitation.create")
    render(<ShareTokenInvite search={vi.fn().mockResolvedValue([])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
    fireEvent.change(box(), { target: { value: ADDRESS } })
    expect((await screen.findByRole("option", { name: `Invite ${ADDRESS} to the workspace` })).className).toMatch(/pointer-coarse:min-h-11/)
  })

  // V-1515 (CR-730 F1): the Invite row whose code couldn't come is no read. A chunk's failure raises no toast
  // (lib/lazy/lazyPiece's codeOrSaid only warns), so the box's words are the one saying it. Marked as a read's error
  // state, the box took back a toast raised just before it, for a read that failed beside it (the doc's, the
  // dialog's own), and kept quiet a read that failed as it drew. A fresh copy of the module, as the row's code is
  // already in for this file's other tests.
  it("says in the box that the row's code couldn't come, and takes back no one else's toast", async () => {
    vi.resetModules()
    const dismiss = vi.fn()
    const toast = vi.fn(() => ({ id: "t", dismiss, update: () => {} }))
    vi.doMock("@/hooks/use-toast", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/hooks/use-toast")>()), toast }))
    vi.doMock("@/components/dialog/shareInviteRow", () => Promise.reject(new TypeError("Failed to fetch dynamically imported module")))
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      const { READ_FAILURE_BEAT_MS, tellReadFailure } = await import("@/lib/http/loadFailure")
      const fresh = await import("./shareParts")
      const failed = (url: string, status: number, msg: string) => ({ config: { url, method: "get" }, response: { status, data: { msg } } })
      const beat = () => act(() => new Promise((r) => setTimeout(r, READ_FAILURE_BEAT_MS + 50)))
      tellReadFailure(failed("/doc/info/d1", 500, "The doc is resting."))
      await beat()
      expect(toast).toHaveBeenCalledTimes(1)
      render(<fresh.ShareTokenInvite search={vi.fn().mockResolvedValue([])} roles={ROLES} defaultRole="editor" existing={new Set()} onInvite={vi.fn()} />)
      fireEvent.change(box(), { target: { value: ADDRESS } })
      expect((await screen.findByText(/Couldn't load the invite/)).closest("[data-share-invite-unavailable]")).toBeTruthy()
      expect(dismiss, "the read's toast raised just before still shows").not.toHaveBeenCalled()
      tellReadFailure(failed("/doc/members/d1", 503, "Members couldn't be read."))
      await beat()
      expect(toast, "a read that fails as the box draws still says itself").toHaveBeenCalledTimes(2)
    } finally {
      warn.mockRestore()
      vi.doUnmock("@/hooks/use-toast")
      vi.doUnmock("@/components/dialog/shareInviteRow")
      vi.resetModules()
    }
  })
})

describe("a person with access", () => {
  it("is a row whose role is a menu (Remove access lives there); the owner's is plain text", () => {
    render(
      <div>
        <ShareUserRow user={sam} role="owner" roles={ROLES} canEdit={false} />
        <ShareUserRow user={maya} role="editor" roles={ROLES} canEdit onRemove={() => {}} />
      </div>,
    )
    const roles = [...document.querySelectorAll("[data-share-role]")] as HTMLElement[]
    expect(roles.map((r) => r.textContent)).toEqual(["Owner", "Can edit"])
    expect(roles[0].tagName).toBe("SPAN")
    expect(roles[1].tagName).toBe("BUTTON")
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull()
    expect(document.querySelectorAll("[data-share-row] [data-hue]").length).toBe(2)
  })

  it("lists the owner once", () => {
    expect(withoutOwner([{ user_uuid: "u1" }, { user_uuid: "u2" }], "u1")).toEqual([{ user_uuid: "u2" }])
  })
})

describe("general access", () => {
  it("says what it does: the workspace, not the internet", () => {
    for (const v of ["public", "public_comment"] as const) {
      expect(generalAccessLine(v, "doc")).toMatch(/workspace/)
      expect(generalAccessLine(v, "doc")).not.toMatch(/internet/)
    }
    expect(generalAccessLine("restricted", "board")).toMatch(/^Only the people above/)
  })

  it("is a card whose workspace tile is neutral ink, never a hue or the accent: the workspace names no area", () => {
    const { container } = render(<AccessCard tile={<GeneralAccessMark value="public" />} label="Everyone in the workspace" description="x" />)
    expect(container.querySelector("[data-access-card]")?.className).toMatch(/bg-sunken/)
    expect(container.innerHTML).not.toMatch(/primary/)
    const tile = container.querySelector('[data-access-tile="workspace"]')!
    // The shared Tile in ink, on the hover ground so it shows on the sunken card.
    expect(tile.className).toContain("hue-ink")
    expect(tile.className).toMatch(/bg-hover/)
    expect(tile.className).not.toMatch(/bg-hue-tint/)
    expect(container.querySelector("[class*='hue-']:not(.hue-ink)")).toBeNull()
  })

  it("offers Copy link as a secondary button", () => {
    render(<CopyLinkButton />)
    const b = screen.getByRole("button", { name: "Copy link" })
    expect(b.className).toMatch(/bg-raised|shadow-e1/)
    expect(b.className).not.toMatch(/bg-primary/)
  })
})

describe("the access tile", () => {
  it("takes the hover ground on the sunken access card, so the neutral tile still shows there", () => {
    const { container } = render(<AccessTile data-access-tile="link" className="content-pop-in" />)
    const tile = container.querySelector("[data-access-tile]")!
    expect(tile.className).toMatch(/\bbg-hover\b/)
    expect(tile.className).not.toMatch(/bg-hue-tint/)
    expect(tile.className).toMatch(/content-pop-in/)
  })
})
