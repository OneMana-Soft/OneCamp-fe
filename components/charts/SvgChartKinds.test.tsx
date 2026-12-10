import { describe, expect, it } from "vitest"
import { render, waitFor } from "@testing-library/react"
import SvgChart from "@/components/charts/SvgChart"
import { normalizeChartSpec, type NormalizedChart } from "@/lib/utils/chartSpec"

// gsheets-views-03 item 2: the app's one chart renderer draws stacked bars, bars with a line on its own axis (combo),
// a scatter and a single number, so a table's chart, an AI answer's and a doc's draw them alike.
function chartFrom(spec: unknown): NormalizedChart {
  const c = normalizeChartSpec(spec)
  if (!c) throw new Error("spec did not normalize")
  return c
}
const tickValues = (root: HTMLElement) =>
  [...root.querySelectorAll("svg text.tabular-nums:not([data-axis])")].map((t) => Number((t.textContent ?? "").replace(/,/g, ""))).filter(Number.isFinite)

describe("SvgChart's kinds", () => {
  it("stacks bars: each band's series in one column, the axis reaching the tallest total", () => {
    const spec = { type: "bar", stacked: true, labels: ["A", "B"], series: [{ name: "x", values: [1, 2] }, { name: "y", values: [3, 4] }] }
    expect(chartFrom(spec).stacked).toBe(true)
    const { container } = render(<SvgChart chart={chartFrom(spec)} />)
    const band = container.querySelectorAll('[data-bar-group="1"] [data-bar]')
    expect(band).toHaveLength(2)
    expect(band[1].getAttribute("aria-label")).toBe("y · B: 4")
    expect(new Set([...band].map((b) => b.getAttribute("data-x"))).size).toBe(1)
    expect(Math.max(...tickValues(container))).toBeGreaterThanOrEqual(6)
    // Unstacked, the same series stand side by side.
    const side = render(<SvgChart chart={chartFrom({ ...spec, stacked: false })} />).container
    expect(new Set([...side.querySelectorAll('[data-bar-group="1"] [data-bar]')].map((b) => b.getAttribute("data-x"))).size).toBe(2)
  })

  // CR-496 F1: a Sum of a signed field stacks as Sheets and Vega draw it: positives up from 0, negatives down from 0.
  it("stacks a bar's negatives down from zero and its positives up, every segment inside the axis", () => {
    const cases = [
      { labels: ["Q3"], series: [{ name: "Ann", values: [5] }, { name: "Bo", values: [-3] }] },
      { labels: ["Q3"], series: [{ name: "Ann", values: [-2] }, { name: "Bo", values: [-4] }] },
      { labels: ["A", "B"], series: [{ name: "Ann", values: [4, -2] }, { name: "Bo", values: [-3, 5] }, { name: "Cy", values: [2, -1] }] },
    ]
    for (const c of cases) {
      const { container } = render(<SvgChart chart={chartFrom({ type: "bar", stacked: true, ...c })} />)
      const ticks = [...container.querySelectorAll("svg text.tabular-nums:not([data-axis])")]
        .map((t) => ({ v: Number(t.textContent), y: Number(t.getAttribute("y")) }))
        .filter((t) => Number.isFinite(t.v))
      const top = Math.min(...ticks.map((t) => t.y))
      const bottom = Math.max(...ticks.map((t) => t.y))
      const zeroY = ticks.find((t) => t.v === 0)?.y
      expect(zeroY).toBeDefined()
      c.labels.forEach((_, i) => {
        const col = c.series.map((s) => s.values[i])
        const pos = col.filter((v) => v > 0).reduce((a, b) => a + b, 0)
        const neg = col.filter((v) => v < 0).reduce((a, b) => a + b, 0)
        expect(Math.min(...ticks.map((t) => t.v))).toBeLessThanOrEqual(neg)
        expect(Math.max(...ticks.map((t) => t.v))).toBeGreaterThanOrEqual(pos)
        const spans = [...container.querySelectorAll(`[data-bar-group="${i}"] [data-bar]`)].map((b, si) => {
          const ys = [...(b.getAttribute("d") ?? "").matchAll(/,(-?[\d.]+)/g)].map((m) => Number(m[1]))
          return { v: col[si], lo: Math.min(...ys), hi: Math.max(...ys) }
        })
        expect(spans).toHaveLength(col.length)
        for (const s of spans) {
          expect(s.lo).toBeGreaterThanOrEqual(top - 0.01)
          expect(s.hi).toBeLessThanOrEqual(bottom + 0.01)
          if (s.v > 0) expect(s.hi).toBeLessThanOrEqual(zeroY! + 0.01)
          else expect(s.lo).toBeGreaterThanOrEqual(zeroY! - 0.01)
        }
        const sorted = [...spans].sort((a, b) => a.lo - b.lo)
        sorted.slice(1).forEach((s, k) => expect(s.lo).toBeGreaterThanOrEqual(sorted[k].hi - 0.01))
      })
    }
  })

  it("draws a line series over the bars, on its own axis at the right (combo)", () => {
    const spec = { type: "bar", labels: ["A", "B"], series: [{ name: "Amount", values: [100, 200] }, { name: "Deals", values: [1, 3], kind: "line", axis: "right" }] }
    const chart = chartFrom(spec)
    expect(chart.series[1]).toMatchObject({ kind: "line", axis: "right" })
    const { container } = render(<SvgChart chart={chart} />)
    expect(container.querySelectorAll("[data-bar]")).toHaveLength(2)
    expect(container.querySelector('[data-series-line="Deals"]')).toBeTruthy()
    const right = [...container.querySelectorAll('text[data-axis="right"]')].map((t) => t.textContent)
    expect(right.length).toBeGreaterThan(1)
    expect(right.at(-1)).toBe("3")
    expect(Math.max(...tickValues(container))).toBeGreaterThanOrEqual(200)
  })

  it("writes a single number large, with what it is", () => {
    const { container } = render(<SvgChart chart={chartFrom({ type: "number", title: "Sum of Amount", values: [1234567] })} />)
    expect(container.querySelector("[data-chart-number]")?.textContent).toBe("1,234,567")
    expect(container.textContent).toContain("Sum of Amount")
  })

  it("draws a scatter of points, each where its two numbers put it", async () => {
    const spec = { type: "scatter", title: "Cost by Amount", xLabel: "Amount", yLabel: "Cost", points: [{ x: 1, y: 2, label: "a" }, { x: 3, y: 4 }, { x: "bad", y: 1 }] }
    const chart = chartFrom(spec)
    expect(chart.points).toEqual([{ x: 1, y: 2, label: "a" }, { x: 3, y: 4, label: "" }])
    const { container } = render(<SvgChart chart={chart} />)
    await waitFor(() => expect(container.querySelectorAll("[data-scatter-point]")).toHaveLength(2))
    // A number below zero stays inside the plot, its axis reaching as far down.
    const below = render(<SvgChart chart={chartFrom({ type: "scatter", points: [{ x: 0.2, y: -5 }, { x: 0.4, y: 8 }] })} />).container
    await waitFor(() => expect(below.querySelectorAll("[data-scatter-point]")).toHaveLength(2))
    const ys = [...below.querySelectorAll("[data-scatter-point] circle:first-child")].map((c) => Number(c.getAttribute("cy")))
    expect(ys.every((y) => y >= 10 && y <= 210)).toBe(true)
    expect(new Set([...below.querySelectorAll("[data-scatter-point] circle:first-child")].map((c) => c.getAttribute("cx"))).size).toBe(2)
  })

  it("keeps an agent's spec to its caps: no scatter without a point, no stacking on a pie", () => {
    expect(normalizeChartSpec({ type: "scatter", points: [] })).toBeNull()
    expect(normalizeChartSpec({ type: "pie", stacked: true, values: [1, 2] })?.stacked).toBeUndefined()
    expect(normalizeChartSpec({ type: "scatter", points: Array.from({ length: 900 }, (_, i) => ({ x: i, y: i })) })?.points).toHaveLength(500)
  })
})
