import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

// CR-496 LOW-2: a scatter whose code couldn't come says so in its room (ScatterFailed), and its Try again asks for
// the code again: the dots draw once it comes. The scatter's import fails while load.fail says so.
const load = vi.hoisted(() => ({ fail: true, asked: 0 }))
vi.mock("@/components/charts/ScatterChart", async (real) => {
  load.asked++
  if (load.fail) throw new TypeError("Failed to fetch dynamically imported module")
  return real()
})

import { ScatterPart } from "@/components/charts/scatterPart"

const points = [
  { id: "a", x: 1, y: 2, label: "A", detail: "1, 2" },
  { id: "b", x: 3, y: 4, label: "B", detail: "3, 4" },
]

describe("ScatterPart", () => {
  it("says in its room that the scatter couldn't come, and Try again asks for it again and draws the dots", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { container } = render(
      <ScatterPart title="Spend" points={points} xDomain={[0, 4]} xTicks={[{ at: 0, label: "0" }, { at: 4, label: "4" }]} yFormat={String} summary="2 points" empty="Nothing" />,
    )
    const again = await screen.findByRole("button", { name: "Try again" })
    expect(container.querySelector("[data-chart-failed]")).not.toBeNull()
    expect(container.querySelector("[data-scatter-point]")).toBeNull()
    const asked = load.asked
    load.fail = false
    fireEvent.click(again)
    await waitFor(() => expect(container.querySelectorAll("[data-scatter-point]")).toHaveLength(2))
    expect(load.asked).toBe(asked + 1)
    expect(container.querySelector("[data-chart-failed]")).toBeNull()
    warn.mockRestore()
  })
})
