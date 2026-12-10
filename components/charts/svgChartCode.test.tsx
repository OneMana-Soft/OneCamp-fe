import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// V-1320, second round: a page's first load carries only the chart code's fetch (components/charts/svgChartCode). A lazy
// view that draws charts comes with the chart's code fetched beside it, and is handed over once its charts are told the
// code is in (its `ready`), so they draw at once, with no room first. If the chart's code can't come, the view still
// comes, and each chart's room says so, with Try again: never a room that waits for ever. The chart's import fails while
// load.fail says so (a failed import is asked again; one that came stays in, for fresh modules too).
const load = vi.hoisted(() => ({ fail: false, asked: 0 }))
vi.mock("@/components/charts/SvgChart", async (real) => {
  load.asked++
  if (load.fail) throw new TypeError("Failed to fetch dynamically imported module")
  return real()
})

import { svgChartCode, withSvgChart } from "@/components/charts/svgChartCode"
import { SvgChartPart, warmSvgChart } from "@/components/charts/svgChartPart"

const chart = { type: "bar" as const, title: "Tasks done", labels: ["Mon", "Tue"], series: [{ name: "Done", values: [2, 5] }] }
type View = { ready: () => Promise<boolean> }

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  load.fail = false
})

describe("a lazy view that draws charts", () => {
  it("asks for the chart's code beside its own; when that can't come, still comes, and each chart's room says so, with Try again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    load.fail = true
    const asked = load.asked
    let give!: (m: View) => void
    let handed = false
    const coming = withSvgChart(new Promise<View>((resolve) => (give = resolve))).then((m) => ((handed = true), m))
    // Asked for while the view's own code is still on its way.
    await waitFor(() => expect(load.asked).toBe(asked + 1))
    expect(handed).toBe(false)
    const ready = vi.fn(warmSvgChart)
    give({ ready })
    expect((await coming).ready).toBe(ready)
    expect(ready).not.toHaveBeenCalled()
    // The code's fetch forgets a failure: the next ask fetches again.
    await expect(svgChartCode()).rejects.toThrow()
    expect(load.asked).toBe(asked + 2)
    const { container } = render(<SvgChartPart chart={chart} />)
    expect(container.querySelector("[data-chart-room]")).not.toBeNull()
    const again = await screen.findByRole("button", { name: "Try again" })
    expect(container.querySelector("[data-chart-failed]")?.textContent).toContain("Couldn't load this chart")
    load.fail = false
    fireEvent.click(again)
    await waitFor(() => expect(container.querySelector("figure[data-svg-chart]")).not.toBeNull())
    expect(container.querySelector("[data-chart-failed], [data-chart-room]")).toBeNull()
  })

  it("is handed over once its charts are told the code is in: they draw at once, with no room", async () => {
    // Fresh loaders, so the chart's part isn't in yet; only the view's `ready` puts it in.
    vi.resetModules()
    const fresh = { ...(await import("@/components/charts/svgChartCode")), ...(await import("@/components/charts/svgChartPart")) }
    expect(fresh.withSvgChart).not.toBe(withSvgChart)
    const ready = vi.fn(fresh.warmSvgChart)
    expect((await fresh.withSvgChart(Promise.resolve({ ready }))).ready).toBe(ready)
    expect(ready).toHaveBeenCalledTimes(1)
    const { container } = render(<fresh.SvgChartPart chart={chart} variant="card" />)
    expect(container.querySelector("[data-chart-room]")).toBeNull()
    expect(container.querySelector("figure[data-svg-chart]")?.textContent).toContain("Tasks done")
  })
})

// A doc's chart block (minimal-tiptap's chart-embed.ts) is in every editor's core, so it never asks for the chart's code
// itself: its view's own `ready` asks once the view is in (V-1320's FAIL fix). That branch, drawn here: when the chart's
// code can't come, the block still comes, and its chart's room says so, with Try again. The chart's import above came in
// the first case and stays in, so here the chart's fetch (svgChartCode) is what fails. It fails till Try again, as it would
// offline: a chart drawn after a failure asks once more before it draws (lib/lazy/lazyPart), so a fetch that failed only
// once would draw the chart with no failure to see.
describe("a doc's chart block", () => {
  it("comes when the chart's code can't, says so with Try again, and Try again draws its chart", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    const code = { offline: true, asked: 0 }
    // Fresh loaders, so the chart's code isn't in yet; @tiptap/react is inlined (vitest.config), so it comes fresh too.
    vi.resetModules()
    vi.doMock("@/components/charts/svgChartCode", async (real) => {
      const m = await real<typeof import("@/components/charts/svgChartCode")>()
      const svgChartCode = () => {
        code.asked++
        return code.offline ? Promise.reject(new TypeError("Failed to fetch dynamically imported module")) : m.svgChartCode()
      }
      return { ...m, svgChartCode }
    })
    const { Editor, EditorContent } = await import("@tiptap/react")
    const { default: StarterKit } = await import("@tiptap/starter-kit")
    const { ChartEmbed } = await import("@/components/minimal-tiptap/extensions/chart-embed/chart-embed")
    const editor = new Editor({ extensions: [StarterKit, ChartEmbed], editable: false, content: `<div data-type="chart" data-spec='${JSON.stringify(chart)}'></div>` })
    try {
      const { container } = render(<EditorContent editor={editor} />)
      const again = await screen.findByRole("button", { name: "Try again" }, { timeout: 10_000 })
      expect(code.asked).toBeGreaterThan(0)
      const block = container.querySelector(".chart-embed")
      expect(block?.querySelector("[data-chart-failed]")?.textContent).toContain("Couldn't load this chart")
      // The block's own view came: not lazyNodeView's "this block" failure, and the doc still holds the chart.
      expect(container.querySelector("[data-node-unavailable]")).toBeNull()
      expect(editor.getHTML()).toContain('data-type="chart"')
      code.offline = false
      fireEvent.click(again)
      await waitFor(() => expect(block?.querySelector("figure[data-svg-chart]")).not.toBeNull())
      expect(block?.querySelector("figure[data-svg-chart]")?.textContent).toContain("Tasks done")
      expect(container.querySelector("[data-chart-failed], [data-chart-room]")).toBeNull()
    } finally {
      editor.destroy()
      vi.doUnmock("@/components/charts/svgChartCode")
    }
  }, 20_000)
})
