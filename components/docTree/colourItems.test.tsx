import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// Several rows have no one colour: the selection bar's Colour menu checks
// nothing, and every pick writes, None too. It showed None checked and
// ignored a pick of None, so clearing several rows' colour did nothing
// (UX review 7 Dec, A24).
const setColour = vi.hoisted(() => vi.fn())
vi.mock("@/components/docFiles/fileActions", async (real) => ({ ...(await real<object>()), setColour }))

const { ColourItems } = await import("./DocRowMenu")
const { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } = await import("@/components/ui/dropdown-menu")

const menu = (current?: "sky" | null) =>
  render(
    <DropdownMenu open>
      <DropdownMenuTrigger>Colour</DropdownMenuTrigger>
      <DropdownMenuContent>
        <ColourItems ids={["d1", "d2"]} current={current} />
      </DropdownMenuContent>
    </DropdownMenu>,
  )
const checked = () => screen.getAllByRole("menuitemradio").filter((i) => i.getAttribute("aria-checked") === "true")

afterEach(() => {
  cleanup()
  setColour.mockReset()
})

describe("the Colour menu", () => {
  it("checks nothing for several rows, and clears their colour when None is picked", () => {
    menu()
    expect(checked()).toEqual([])
    fireEvent.click(screen.getByRole("menuitemradio", { name: /No colour/ }))
    expect(setColour).toHaveBeenCalledWith(["d1", "d2"], null, undefined)
  })

  it("checks one row's own colour, None included, and a pick of it is no change", () => {
    menu(null)
    expect(checked().map((i) => i.textContent)).toEqual(["No colour"])
    fireEvent.click(screen.getByRole("menuitemradio", { name: /No colour/ }))
    expect(setColour).not.toHaveBeenCalled()
  })
})
