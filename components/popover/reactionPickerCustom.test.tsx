import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// The desktop message picker's Custom group (chat B25b) reads the
// workspace's own emoji with the API's get the popover hands it, on a page
// that has read none yet: without it the group stayed away until something
// else on the page had read them (CR-880 MC). A reader who may not add one
// (admins keep it) gets no Add emoji at the group's foot.

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({ default: { get: api.get } }))
vi.mock("@/hooks/reactions/useFrequentlyUsedReactions", () => ({
  useFrequentlyUsedReactions: () => ({ frequentlyUsedReactions: [] }),
  useAddFrequentlyUsedReaction: () => ({ addReactionIdToFrequents: () => {} }),
}))

const { ReactionPickerPopover } = await import("./reactionPickerPopover")
await import("./reactionPickerPanel")

const parrot = { id: "e1", name: "partyparrot", aliases: [], created_by: "u1", created_at: "2026-12-07T00:00:00Z", mine: false }

// jsdom lays nothing out: the picker's list is given a size (the virtualizer
// reads offsetWidth and offsetHeight), so its rows are drawn.
const size = { offsetWidth: { configurable: true, get: () => 360 }, offsetHeight: { configurable: true, get: () => 400 } }
const was = { offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!, offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")! }
beforeEach(() => void Object.defineProperties(HTMLElement.prototype, size))
afterEach(() => {
  cleanup()
  Object.defineProperties(HTMLElement.prototype, was)
})

describe("the desktop message picker", () => {
  it("shows the Custom group from the get it is handed, and no Add emoji to a reader who may not add one", async () => {
    api.get.mockResolvedValue({ data: { data: [parrot], may_add: false } })
    render(
      <ReactionPickerPopover showCustomReactions onReactionSelect={() => {}}>
        <button type="button">React</button>
      </ReactionPickerPopover>,
    )
    fireEvent.click(screen.getByRole("button", { name: "React" }))
    expect(await screen.findByRole("img", { name: ":partyparrot:" }, { timeout: 4000 })).toBeTruthy()
    expect(api.get).toHaveBeenCalledWith("/emoji", { suppressErrorToast: true })
    expect(screen.getByRole("heading", { name: "Custom" })).toBeTruthy()
    expect(screen.queryByRole("link", { name: "Add emoji" })).toBeNull()
  })
})
