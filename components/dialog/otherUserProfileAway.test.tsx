import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

const { profile, self } = vi.hoisted(() => ({
  profile: { data: undefined as { data: Record<string, unknown> } | undefined },
  self: { data: { data: { user_uuid: "u-sam" } } },
}))

vi.mock("@/hooks/useFetch", () => ({ useFetch: () => profile, useFetchOnlyOnce: () => self }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: "" }) }))
vi.mock("@/hooks/useUserInfoState", () => ({ useUserInfoState: () => undefined }))
vi.mock("@/hooks/reactions/useEmojiMartData", () => ({ useEmojiMartData: () => ({ data: undefined }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/ai/AgentCardDetails", () => ({ AgentCardDetails: () => null }))
vi.mock("@/components/ui/botTag", () => ({ BotTag: () => null }))
vi.mock("@/components/admin/InvitePlaceholder", () => ({ InvitePlaceholder: () => null }))

const { setLastAnchor } = await import("@/lib/hub/lastAnchor")
const { default: OtherProfileDialog } = await import("@/components/dialog/otherUserProfileDialog")

afterEach(() => {
  cleanup()
  setLastAnchor(null)
  profile.data = undefined
})

const maya = { user_uuid: "u-maya", user_name: "maya", user_full_name: "Maya Chen", user_handle: "maya", user_status: "online", user_device_connected: 1 }
const open = () => render(<OtherProfileDialog userUUID="u-maya" dialogOpenState setOpenState={() => {}} />)

// Time off on a teammate's profile (calendar basecamp-37 W): the server adds
// away_until (the day back) only while it runs and only for a member reading;
// the card says it on its status row, beside the status they set.
describe("a teammate's profile while they're away", () => {
  pinTestClock()
  it("says away until the day they're back, beside their status", () => {
    profile.data = { data: { ...maya, away_until: "2026-12-01", user_emoji_statuses: [{ status_user_emoji_id: "palm_tree", status_user_emoji_desc: "Hiking in Kerala" }] } }
    const { container } = open()
    expect(screen.getByText("Away until Tuesday 1 December")).toBeTruthy()
    expect(screen.getByText("Hiking in Kerala")).toBeTruthy()
    expect(container.ownerDocument.querySelector("[data-profile-away]")).not.toBeNull()
  })

  it("says nothing of away without a day it can read", () => {
    profile.data = { data: { ...maya, away_until: "someday" } }
    open()
    expect(document.body.textContent).not.toMatch(/away|invalid/i)
  })

  it("shows no away to a reader the server told nothing (a guest, a token)", () => {
    profile.data = { data: { ...maya } }
    open()
    expect(document.querySelector("[data-profile-away]")).toBeNull()
    expect(document.body.textContent).not.toMatch(/away until/i)
  })
})
