import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// The pickers' Custom group (chat B25b): the workspace's own emoji, read
// from the server (GET /emoji) by the picker that offers them, first after
// the frequent ones. A picker that doesn't offer them (a doc's icon, a
// status) shows none, even once the page has read them. It used to ask with
// an empty address and never load; there was no store of them.

vi.mock("@/hooks/reactions/useFrequentlyUsedReactions", () => ({
  useFrequentlyUsedReactions: () => ({ frequentlyUsedReactions: [] }),
  useAddFrequentlyUsedReaction: () => ({ addReactionIdToFrequents: () => {} }),
}))

const { ALL_REACTION_CATEGORIES, getReactionCategoryLabel } = await import("@/types/reaction")
const { EmojiPickerDrawer } = await import("@/components/drawers/emojiPickerDrawer")
const { settingsSection } = await import("@/lib/settingsSections")

const parrot = { id: "e1", name: "partyparrot", aliases: ["birb"], created_by: "u1", created_at: "2026-12-07T00:00:00Z", mine: true }
const get = vi.fn(async () => ({ data: { data: [parrot], may_add: true } }))

afterEach(cleanup)

const headings = () => screen.getAllByRole("heading").map((h) => h.textContent)

describe("the emoji pickers", () => {
  it("name a Custom group, after the frequent ones", () => {
    expect(ALL_REACTION_CATEGORIES.slice(0, 2)).toEqual(["frequent", "custom"])
    expect(getReactionCategoryLabel("custom")).toBe("Custom")
  })

  it("offer the workspace's own emoji on the phone, and a pick is its name", async () => {
    const picked = vi.fn()
    render(<EmojiPickerDrawer reactionDrawerOpenState setReactionDrawerOpenState={() => {}} showCustomReactions customFrom={get} onReactionSelect={picked} />)
    await waitFor(() => expect(headings()).toEqual(expect.arrayContaining(["Custom", "Smileys and people"])), { timeout: 5000 })
    expect(get).toHaveBeenCalledWith("/emoji", { suppressErrorToast: true })
    expect(headings().indexOf("Custom")).toBeLessThan(headings().indexOf("Smileys and people"))
    const picture = screen.getByRole("img", { name: ":partyparrot:" })
    expect(picture.getAttribute("src")).toMatch(/\/emoji\/partyparrot\/picture$/)
    // A reader who may add one (may_add) has Add emoji at the group's foot, to Settings › Custom emoji.
    const add = within(screen.getByRole("region", { name: "Custom" })).getByRole("link", { name: "Add emoji" })
    expect(add.getAttribute("href")).toBe(settingsSection("/app/settings/emoji")?.href)
    fireEvent.click(picture.closest("button")!)
    expect(picked.mock.calls[0][0].id).toBe("partyparrot")
  })

  it("offer none where the picker doesn't take them, even once the page has them", async () => {
    render(<EmojiPickerDrawer reactionDrawerOpenState setReactionDrawerOpenState={() => {}} showCustomReactions={false} customFrom={get} onReactionSelect={() => {}} />)
    await waitFor(() => expect(headings()).toContain("Smileys and people"), { timeout: 5000 })
    expect(headings()).not.toContain("Custom")
    expect(screen.queryByRole("img", { name: ":partyparrot:" })).toBeNull()
    expect(screen.queryByRole("link", { name: "Add emoji" })).toBeNull()
  })
})
