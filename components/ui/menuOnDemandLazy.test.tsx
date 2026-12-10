import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { installPointerEvent } from "@/lib/testing/pointerEvent"

// MenuOnDemand's handlers and menu are one lazy chunk for every caller
// (components/ui/menuOnDemand), asked for when the first button draws. A press
// or a key made before that code is in must still open the menu, on the same
// button. Each test takes a fresh copy of the part, its code not yet in (and the
// menu's parts from the same fresh modules).
installPointerEvent()
afterEach(() => {
  cleanup()
  vi.resetModules()
})

async function fresh() {
  const [{ MenuOnDemand }, { DropdownMenuContent, DropdownMenuItem }] = await Promise.all([
    import("@/components/ui/menuOnDemandLazy"),
    import("@/components/ui/dropdown-menu"),
  ])
  const opened = vi.fn()
  render(
    <MenuOnDemand
      onOpenChange={opened}
      menu={(onDemand) => (
        <DropdownMenuContent {...onDemand}>
          <DropdownMenuItem>Open</DropdownMenuItem>
          <DropdownMenuItem>Delete</DropdownMenuItem>
        </DropdownMenuContent>
      )}
    >
      <button type="button" aria-label="Card actions">
        ⋯
      </button>
    </MenuOnDemand>,
  )
  return { button: screen.getByRole("button", { name: "Card actions" }), opened }
}

describe("a menu pressed before its code is in", () => {
  it("is drawn as a menu's button at once, and draws no menu", async () => {
    const { button } = await fresh()
    expect(button.getAttribute("aria-haspopup")).toBe("menu")
    expect(button.getAttribute("aria-expanded")).toBe("false")
    expect(screen.queryByRole("menu")).toBeNull()
  })

  it("opened by a key, opens when the code lands, focus on its first item, on the same button", async () => {
    const { button, opened } = await fresh()
    button.focus()
    fireEvent.keyDown(button, { key: "Enter" })
    expect(opened).toHaveBeenCalledWith(true)
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Open" })))
    expect(screen.getByRole("button", { name: "Card actions", hidden: true })).toBe(button)
    expect(button.getAttribute("aria-expanded")).toBe("true")
  })

  it("opened by a click, opens when the code lands, focus on no item", async () => {
    const { button } = await fresh()
    fireEvent.click(button)
    const menu = await screen.findByRole("menu")
    await waitFor(() => expect(document.activeElement).toBe(menu))
    expect(screen.getAllByRole("menuitem")).not.toContain(document.activeElement)
  })

  it("once the code is in, opens on the press itself", async () => {
    const { button } = await fresh()
    await waitFor(() => expect(button.getAttribute("data-state")).toBe("closed"))
    fireEvent.pointerDown(button, { button: 0, pointerType: "mouse" })
    expect(screen.getByRole("menu")).toBeTruthy()
  })
})
