import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { ComposerHost } from "@/components/conversation/ComposerHost"

// A conversation's tabbed body (chat B16) holds the tab strip's room (its
// 40 px and its line) from the first frame, while the strip's code comes, so
// the messages under it never move when the strip lands. The strip is stood in
// for by a mark with no room of its own, so only the held room passes.
// The tabs sit first in the body and the messages follow them, never inside
// them (CHAT-B16-8): an open tab hides what follows by its own box's rule, and
// what follows stays mounted. The conversation is the composers' host's.
vi.mock("./TabStrip", () => ({
  TabStrip: ({ onOpen }: { onOpen: (id: string | null) => void }) => (
    <button data-testid="tab-strip" onClick={() => onOpen("t1")}>
      Open the tab
    </button>
  ),
}))
vi.mock("./TabPanel", () => ({ TabPanel: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>Back to Messages</button> }))

const { TabbedBody } = await import("./TabbedBody")

afterEach(() => {
  cleanup()
})

const body = () =>
  render(
    <ComposerHost target={{ kind: "channel", id: "c1" }}>
      <TabbedBody />
      <p>Staging is green.</p>
    </ComposerHost>,
  )

describe("the tabbed body", () => {
  it("holds the strip's room before the strip's code is in, and gives it to the strip once it is", async () => {
    const { container } = body()
    const room = container.firstElementChild as HTMLElement
    expect(room.getAttribute("aria-hidden")).toBe("true")
    expect(room.className).toContain("h-10")
    expect(room.nextElementSibling?.textContent).toBe("Staging is green.")
    await screen.findByTestId("tab-strip")
    expect(container.firstElementChild?.hasAttribute("data-tabs")).toBe(true)
    expect(container.firstElementChild?.firstElementChild?.getAttribute("data-testid")).toBe("tab-strip")
  })

  it("hides what follows it while a tab is open, keeps it mounted, and shows it again on the way back", async () => {
    const { container } = body()
    fireEvent.click(await screen.findByTestId("tab-strip"))
    const back = await screen.findByRole("button", { name: "Back to Messages" })
    const box = container.firstElementChild as HTMLElement
    expect(box.className.split(" ")).toContain("[&~*]:hidden!")
    expect(box.nextElementSibling?.textContent).toBe("Staging is green.")
    fireEvent.click(back)
    expect(box.className).toBe("contents")
    expect(screen.queryByRole("button", { name: "Back to Messages" })).toBeNull()
  })

  it("holds no tabs outside a channel's or a group's host", async () => {
    const { container } = render(
      <ComposerHost target={{ kind: "dm", id: "d1", other: "u2" }}>
        <TabbedBody />
      </ComposerHost>,
    )
    await new Promise((r) => setTimeout(r, 0))
    expect(screen.queryByTestId("tab-strip")).toBeNull()
    expect(container.querySelector("[data-tabs]")).toBeNull()
  })
})
