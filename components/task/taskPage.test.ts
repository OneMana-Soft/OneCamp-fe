import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// The full task page (design v3, work.md W37). Desktop used to open the
// right panel and replace the URL, so the panel's "Open the full page" led
// back into the panel.
describe("the full task page", () => {
  // The page's code is components/task/taskRoute.tsx, which the panel's module renders with its own panel
  // (FLUID-POOL-1: the page is a server file whose client root is the panel's module, taskPageOneRoot.test).
  const page = readFileSync("components/task/taskRoute.tsx", "utf8")
  const panel = readFileSync("components/rightPanel/taskInfoPanel.tsx", "utf8")

  it("is a page on every screen, not a bounce into the panel", () => {
    expect(page).toMatch(/<Panel[^>]*\bonPage\b/)
    expect(panel).toMatch(/<PanelRoute Panel=\{TaskInfoPanel\} \/>/)
    expect(page).not.toMatch(/openRightPanel|router\.replace/)
  })

  it("lays out two columns with the properties as a sticky 340px rail", () => {
    // 340, not 280: at 280 the rail wrapped "9 Oct" onto two lines and stacked Time's controls.
    expect(panel).toContain("lg:grid-cols-[minmax(0,1fr)_340px]")
    expect(panel).toMatch(/data-task-properties[\s\S]{0,200}lg:sticky/)
  })

  it("has no close or open-full-page in its header", () => {
    const header = readFileSync("components/rightPanel/RightPanelTaskHeader.tsx", "utf8")
    expect(header).toMatch(/isDesktop && !onPage && \(\s*<Button asChild/)
    expect(header).toMatch(/isDesktop && !onPage && \(\s*<Button variant="ghost" size="icon" className=\{iconButton\} onClick=\{\(\) => dispatch\(closeRightPanel\(\)\)\}/)
  })
})
