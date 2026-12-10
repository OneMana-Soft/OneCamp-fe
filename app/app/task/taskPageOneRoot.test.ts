import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// The task page and the task panel's lazy group share one client root (FLUID-POOL-1, 1 Dec 2026;
// release-1011/logs/fluid-pool/PLAN.md and TRACE.md).
//
// Turbopack merges a chunk group's small parts once per chunk group. When app/app/task/[task-id]/page.tsx was a
// client file that imported TaskInfoPanel, the page's group held every module of the panel's lazy group
// (rightPanel's and SplitPane's import of components/rightPanel/taskInfoPanel) plus page.tsx itself, so the same
// pool was merged twice, and its 24 merged chunks were one file only while the two merges came out the same. Any
// small new module or icon that reached the pool could part them: about 58 modules gained a copy and the whole
// static grew by 28 to 40 KB gz (C5W, the boards write-up, miro-35, V-1688, slack-11 H1F3).
//
// Now the page is a server file that renders TaskRoute, a client export of the panel's own module. The page's
// client root IS the lazy group's root: one item list, one merge, the same chunks by construction. Giving the page
// "use client" back, or importing anything else into it, gives the page a client root of its own and brings the
// double merge back.
const PAGE = "app/app/task/[task-id]/page.tsx"
const PANEL = "components/rightPanel/taskInfoPanel.tsx"
const ROUTE = "components/task/taskRoute.tsx"
const WHY =
  "the task page and the task panel's lazy group must share one client root, or Turbopack merges the panel's " +
  "pool twice and the two merges part (about 58 modules gain a copy; FLUID-POOL-1, release-1011/logs/fluid-pool/PLAN.md)"
// The panel's lazy loaders: each must load the module the page renders, or its group's root parts from the page's.
const LOADERS = ["components/rightPanel/rightPanel.tsx", "components/split/SplitPane.tsx"]

const read = (path: string) => readFileSync(path, "utf8")
// Import specifiers, leaving out type-only imports (erased before bundling) and comments.
const imports = (src: string) =>
  [...src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").matchAll(/^\s*(import|export)\s+(?!type\s)[^;]*?\bfrom\s+["']([^"']+)["']|^\s*import\s+["']([^"']+)["']/gm)].map(
    (m) => m[2] ?? m[3],
  )
const directive = (src: string) => /^\s*(?:\/\/.*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src)

describe("the task page's client root is the task panel's module", () => {
  it("the page is a server file", () => {
    expect(directive(read(PAGE)), `${PAGE} has "use client": ${WHY}`).toBe(false)
  })

  it("the page imports nothing but the panel's module", () => {
    const others = imports(read(PAGE)).filter((s) => s !== "@/components/rightPanel/taskInfoPanel")
    expect(others, `${PAGE} imports ${others.join(", ")}: ${WHY}`).toEqual([])
  })

  it("the panel's module is the client root and exports the page's route", () => {
    const panel = read(PANEL)
    expect(directive(panel), `${PANEL} lost "use client": ${WHY}`).toBe(true)
    expect(panel, `${PANEL} does not export TaskRoute: ${WHY}`).toMatch(/^export function TaskRoute\b/m)
  })

  it("the panel's lazy loaders load the module the page renders", () => {
    for (const loader of LOADERS) {
      const loads = 'import("@/components/rightPanel/taskInfoPanel")'
      expect(read(loader), `${loader} no longer loads ${PANEL} by import(): ${WHY}`).toContain(loads)
    }
  })

  it("the route takes the panel as a prop, so the panel and the route import no cycle", () => {
    const route = imports(read(ROUTE))
    expect(route, `${ROUTE} imports the panel's module: it must be handed the panel instead (no cycle)`).not.toContain(
      "@/components/rightPanel/taskInfoPanel",
    )
  })
})
