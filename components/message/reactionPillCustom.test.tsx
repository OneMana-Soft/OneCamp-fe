import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { TooltipProvider } from "@/components/ui/tooltip"

// A reaction by a workspace's own emoji (chat B25b): emoji-mart doesn't know
// its name, so the pill draws its picture by name from this workspace's
// server, lazily; once the server has none by that name (deleted, D-M8) it
// says `:name:` in words. A standard emoji is drawn as before.

vi.mock("@/hooks/reactions/useEmojiMartData", () => ({
  useEmojiMartData: () => ({ data: { emojis: { eyes: { id: "eyes", name: "Eyes", skins: [{ native: "👀" }] } } } }),
}))

const { ReactionPill } = await import("./reactionPill")

afterEach(cleanup)

const pill = (emojiId: string) =>
  render(
    <TooltipProvider>
      <ReactionPill emojiId={emojiId} reactionUserNames={["Maya Chen"]} onClickEmoji={() => {}} isSelected={false} />
    </TooltipProvider>,
  )

describe("a reaction by a custom emoji", () => {
  it("draws its picture by name, and says its name", async () => {
    const { container } = pill("partyparrot")
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull(), { timeout: 5000 })
    expect(container.querySelector("img")!.getAttribute("src")).toMatch(/\/emoji\/partyparrot\/picture$/)
    expect(screen.getByRole("button").getAttribute("aria-label")).toMatch(/^:partyparrot:: 1 person/)
  })

  it("is its :name: in words once the server has no such emoji", async () => {
    const { container } = pill("gone_now")
    await waitFor(() => expect(container.querySelector("img")).not.toBeNull(), { timeout: 5000 })
    fireEvent.error(container.querySelector("img")!)
    expect(screen.getByRole("button").textContent).toContain(":gone_now:")
    expect(container.querySelector("img")).toBeNull()
  })

  it("leaves a standard emoji as it was", () => {
    const { container } = pill("eyes")
    expect(screen.getByRole("button").textContent).toContain("👀")
    expect(container.querySelector("img")).toBeNull()
  })
})
