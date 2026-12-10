import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { HueSwatches } from "./hueSwatches"

// A selection's colour sheet on a phone (docFiles/ColourSheet) passes no
// value for several things: none of the swatches is chosen, and None writes.
// It drew None as chosen, as if they had no colour (UX review 7 Dec, A24).
afterEach(cleanup)

describe("the swatches", () => {
  it("choose none for several things, and a pick of None still picks", () => {
    const onPick = vi.fn()
    render(<HueSwatches value={undefined} onPick={onPick} />)
    expect(screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true")).toEqual([])
    fireEvent.click(screen.getByRole("radio", { name: "No colour" }))
    expect(onPick).toHaveBeenCalledWith(null)
  })

  it("choose None for one thing with no colour", () => {
    render(<HueSwatches value={null} onPick={() => {}} />)
    expect(screen.getByRole("radio", { name: "No colour" }).getAttribute("aria-checked")).toBe("true")
  })
})
