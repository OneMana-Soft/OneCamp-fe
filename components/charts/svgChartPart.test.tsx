import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, waitFor } from "@testing-library/react"

// V-1320: the app's one chart is drawn through its loader. While its code comes, its room keeps the chart's place; if it
// can't come, the room says so and Try again asks again; once it's in, every chart draws at once, with no room first; a
// spec is read in the chart's chunk. The chart's import fails while load.fail says so.
const load = vi.hoisted(() => ({ fail: true, asked: 0 }))
vi.mock("@/components/charts/SvgChart", async (real) => {
  load.asked++
  if (load.fail) throw new TypeError("Failed to fetch dynamically imported module")
  return real()
})

import { SvgChartPart, warmSvgChart } from "@/components/charts/svgChartPart"
import { normalizeChartSpec } from "@/lib/utils/chartSpec"

const spec = { type: "bar", title: "Tasks done", labels: ["Mon", "Tue"], series: [{ name: "Done", values: [2, 5] }] }
const chart = normalizeChartSpec(spec)!

describe("SvgChartPart", () => {
  it("keeps the chart's room while its code comes, says there that it couldn't come, and Try again draws the chart", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    const { container } = render(<SvgChartPart chart={chart} className="my-0" />)
    expect(container.querySelector("[data-chart-room]")?.className).toContain("my-0")
    const again = await screen.findByRole("button", { name: "Try again" })
    expect(container.querySelector("[data-chart-failed]")?.textContent).toContain("Couldn't load this chart")
    expect(container.querySelector("[data-svg-chart]")).toBeNull()
    const asked = load.asked
    load.fail = false
    fireEvent.click(again)
    await waitFor(() => expect(container.querySelector("figure[data-svg-chart]")).not.toBeNull())
    expect(load.asked).toBe(asked + 1)
    expect(container.querySelector("[data-chart-failed], [data-chart-room]")).toBeNull()
    warn.mockRestore()
  })

  it("draws a chart at once once its code is in, with no room first, and asks for it no more", async () => {
    const asked = load.asked
    await expect(warmSvgChart()).resolves.toBe(true)
    const { container } = render(<SvgChartPart chart={chart} variant="card" />)
    expect(container.querySelector("[data-chart-room]")).toBeNull()
    expect(container.querySelector("figure[data-svg-chart]")?.textContent).toContain("Tasks done")
    expect(load.asked).toBe(asked)
  })

  it("reads a spec in the chart's chunk: a chart draws, and a spec that's no chart draws its fallback", () => {
    const { container } = render(
      <>
        <SvgChartPart spec={JSON.stringify(spec)} />
        <SvgChartPart spec="not a chart" fallback={<pre data-fallback="">not a chart</pre>} />
        <SvgChartPart spec="" />
      </>,
    )
    expect(container.querySelectorAll("figure[data-svg-chart]")).toHaveLength(1)
    expect(container.querySelector("[data-fallback]")?.textContent).toBe("not a chart")
    expect(container.querySelector("[data-chart-room], [data-chart-failed]")).toBeNull()
  })
})
