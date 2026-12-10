import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { carriesCode, lineOf, literalText, parseSource, specPath } from "@/lib/testing/importedCalls"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { chainOf, reach } from "../../scripts/fluidity/reach.mjs"

/**
 * THE APP'S ONE CHART COMES AS ONE CHUNK (V-1320, 19 Nov 2026).
 *
 * SvgChart and the spec it draws (lib/utils/chartSpec) were imported by seven files, each in a route's chunk or a lazy chunk
 * of its own, so the build copied the pair (15 KB) into sixteen chunks, and every byte a chart change added cost sixteen
 * times over (chart kinds m1: +22.9 KB gzip in the whole build for about 4 KB of its own). Their code now comes through one
 * loader, components/charts/svgChartPart, as one chunk: nothing else takes SvgChart's code or chartSpec's, and every file
 * that draws a chart draws it through the loader. An AI answer's chart block (components/ai/MarkdownMessage, V-1303) loads
 * the same module, so the same chunk, through its own part.
 */

const DIRS = ["app", "components", "hooks", "lib"]
const LOADER = "components/charts/svgChartPart"
/** The chart code's one fetch, all a page's first load carries for its charts (V-1320's second round). */
const CODE = "components/charts/svgChartCode"
const ROOM = "components/charts/chartRoom"
const CHART = "components/charts/SvgChart"
const SPEC = "lib/utils/chartSpec"
/** Each file that took SvgChart's code statically before V-1320: each draws its charts through the loader now. */
const DRAWERS = [
  "components/minimal-tiptap/extensions/chart-embed/chart-embed-view.tsx",
  "components/table/DataTableChart.tsx",
  "components/reports/ReportsView.tsx",
  "components/task/cycleBurndownDialog.tsx",
  "components/charts/BurndownPart.tsx",
  "components/ai/AgentQueryPlan.tsx",
  "components/dashboards/DashboardWidget.tsx",
]

/**
 * Each first-load file that asks for the chart's code beside a lazy view's: a table's chart view, a cycle's and a release's
 * burndown. Importing the loader to warm it put the loader and the chart's room in seventeen routes' first load
 * (+302..+1,875 B gzip each, V-1320's first round): they take the code's fetch, components/charts/svgChartCode, and nothing
 * more. The editor's chart block is no warmer: it is in the editor's core (EXTENSION below), so its view's own import()
 * brings the fetch, and the block hands the view over once the view's `ready` says the chart's code is in.
 */
const WARMERS = [
  "components/table/lazyParts.ts",
  "components/task/cyclesButton.tsx",
  "components/work/releases/ReleaseSheet.tsx",
]

/**
 * A file that makes a tiptap extension: Node, Mark or Extension .create, or an .extend of one from @tiptap. Each is in an
 * editor's schema, so it and all it imports statically ride in that editor's core: on every doc, comment, task, guest
 * and chat route, in the one shared chunk most of them hold (28 chunk lists).
 */
const EXTENSION = (src: string) => /\b(Node|Mark|Extension)\.create\s*[<(]/.test(src) || (/from ["']@tiptap\//.test(src) && /\.extend\s*[<(]/.test(src))
const CHART_BLOCK = "components/minimal-tiptap/extensions/chart-embed/chart-embed.ts"

const isImport = (n: ts.Node | undefined): n is ts.CallExpression => !!n && ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword

/** The import() of `import(...).then((m) => ...m.ready()...)`: a lazy view handed over once its own ready has run. */
function handedOnReady(n: ts.CallExpression): ts.CallExpression | null {
  const then = n.expression
  const fn = n.arguments[0]
  if (!ts.isPropertyAccessExpression(then) || then.name.text !== "then" || !isImport(then.expression)) return null
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) || !fn.parameters[0] || !ts.isIdentifier(fn.parameters[0].name)) return null
  const m = fn.parameters[0].name.text
  let calls = false
  const look = (k: ts.Node) => {
    const callee = ts.isCallExpression(k) ? k.expression : null
    if (callee && ts.isPropertyAccessExpression(callee) && callee.name.text === "ready" && ts.isIdentifier(callee.expression) && callee.expression.text === m) calls = true
    ts.forEachChild(k, look)
  }
  look(fn.body)
  return calls ? then.expression : null
}

/**
 * Each lazy view a chart comes in, as "<module> ready" when it exports `ready`, else "<module> no ready": one a
 * withSvgChart(import(...)) call loads beside the chart's code, and one whose own import() is handed over once its ready
 * has run (`import(...).then((m) => m.ready()...)`, the editor's chart block, which may not take the chart's fetch).
 */
function chartViews(sources: Record<string, string>): string[] {
  const views: string[] = []
  for (const [file, src] of Object.entries(sources)) {
    const sf = parseSource(file, src)
    const visit = (n: ts.Node) => {
      const beside = ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === "withSvgChart"
      const own = ts.isCallExpression(n) && !beside ? handedOnReady(n) : null
      if (ts.isCallExpression(n) && (beside || own)) {
        const load = own ?? n.arguments[0]
        const spec = isImport(load) ? literalText(load.arguments[0]) : null
        const view = spec === null ? null : [".ts", ".tsx"].map((end) => specPath(file, spec) + end).find((f) => f in sources)
        if (!view) views.push(`${file}: withSvgChart takes no import() of a repo file`)
        else views.push(`${view} ${/^export (const|function|async function) ready\b/m.test(sources[view]) ? "ready" : "no ready"}`)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  return [...new Set(views)].sort()
}

interface Taken {
  /** "importer -> module" for a static import that carries code. */
  statics: string[]
  /** "importer -> module" for an import(). */
  loads: string[]
}

/** Each import of `targets` in the files: static ones that carry code (an `import type` carries none), and import() calls. */
function takenFrom(sources: Record<string, string>, targets: string[]): Taken {
  const statics: string[] = []
  const loads: string[] = []
  for (const [file, src] of Object.entries(sources)) {
    const sf = parseSource(file, src)
    const of = (spec: string | null) => (spec === null ? null : targets.find((t) => specPath(file, spec) === t) ?? null)
    for (const s of sf.statements) {
      if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier || !carriesCode(s)) continue
      const target = of(literalText(s.moduleSpecifier))
      if (target) statics.push(`${file} -> ${target}`)
    }
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const target = of(literalText(n.arguments[0]))
        if (target) loads.push(`${lineOf(sf, n).replace(/:\d+$/, "")} -> ${target}`)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  return { statics: [...new Set(statics)].sort(), loads: [...new Set(loads)].sort() }
}

describe("the app's one chart", () => {
  const sources = Object.fromEntries(sourceFiles(DIRS, /\.tsx?$/).map((f) => [f, readFileSync(f, "utf8")]))
  const taken = takenFrom(sources, [CHART, SPEC, LOADER])

  it("has its code taken by no file but its loader: SvgChart takes chartSpec, and nothing else takes either", () => {
    expect(taken.statics.filter((t) => !t.endsWith(` -> ${LOADER}`))).toEqual([`${CHART}.tsx -> ${SPEC}`])
  })

  it("is loaded by its code's one fetch, and by an AI answer's chart block, which shares its chunk", () => {
    expect(taken.loads).toEqual([`components/ai/MarkdownMessage.tsx -> ${CHART}`, `${CODE}.ts -> ${CHART}`])
  })

  it("is warmed from a page's first load through its code's fetch alone: no warmer takes the loader or its room", () => {
    const heavy = takenFrom(sources, [LOADER, ROOM]).statics
    for (const file of WARMERS) expect(sources[file], `${file} is read`).toBeDefined()
    expect(WARMERS.flatMap((file) => heavy.filter((t) => t.startsWith(`${file} -> `)))).toEqual([])
    expect(WARMERS.filter((file) => !takenFrom({ [file]: sources[file] }, [CODE]).statics.length), "take withSvgChart from svgChartCode").toEqual([])
  })

  it("has each lazy view its warmers load tell its charts the code is in, so they draw at once", () => {
    expect(chartViews(sources)).toEqual(
      [
        "components/minimal-tiptap/extensions/chart-embed/chart-embed-view.tsx",
        "components/table/DataTableChart.tsx",
        "components/task/cycleBurndownDialog.tsx",
        "components/work/releases/ReleaseBurndown.tsx",
      ].map((view) => `${view} ready`),
    )
  })

  it("sees a view loaded with and without its ready", () => {
    const views = chartViews({
      "components/a.ts": `const A = lazyView(() => withSvgChart(import("./v")))\nconst B = lazyView(() => withSvgChart(import("./w")))`,
      "components/v.tsx": `export const ready = warmSvgChart`,
      "components/w.tsx": `export const View = () => null`,
    })
    expect(views).toEqual(["components/v.tsx ready", "components/w.tsx no ready"])
  })

  it("sees a view handed over after its own ready, and passes over one that isn't", () => {
    const views = chartViews({
      "components/a.ts": `const A = lazyNodeView(() => import("./v").then((m) => m.ready().then(() => m.View)))\nconst B = lazyView(() => import("./w").then((m) => m.View))`,
      "components/v.tsx": `export const ready = warmSvgChart`,
      "components/w.tsx": `export const View = () => null`,
    })
    expect(views).toEqual(["components/v.tsx ready"])
  })

  /*
   * THE EDITOR'S CORE TAKES NONE OF IT (V-1320's FAIL in wZ39z, 21 Nov 2026). The doc's chart block took the chart's fetch
   * (svgChartCode) statically, to ask for the chart beside its view: that put the fetch and SvgChart's loader in every
   * editor's core chunk, and the build re-paired the task panel's pool and split the query plan's chunk lists (+196 KB of
   * lazy chunks). An extension reaches the chart's code, its fetch, loader and room only through its view's import().
   */
  it("is in no editor's core: no tiptap extension reaches its code, its fetch, loader or room through static imports", () => {
    const extensions = Object.keys(sources).filter((f) => !/\.test\.tsx?$/.test(f) && EXTENSION(sources[f]))
    expect(extensions, "the chart block is a tiptap extension").toContain(CHART_BLOCK)
    const core = reach(extensions)
    const chart = [CHART, SPEC, LOADER, CODE, ROOM].flatMap((m) => [`${m}.ts`, `${m}.tsx`]).filter((f) => core.has(f))
    expect(chart.map((f) => chainOf(core, f))).toEqual([])
  })

  it("tells a tiptap extension from a file that isn't one", () => {
    expect(EXTENSION(`import { Node } from "@tiptap/core"\nexport const A = Node.create<O>({ name: "a" })`)).toBe(true)
    expect(EXTENSION(`import Image from "@tiptap/extension-image"\nexport const B = Image.extend({})`)).toBe(true)
    expect(EXTENSION(`export const c = { ...base, extend: 1 }\nconst d = z.object({}).extend({})`)).toBe(false)
  })

  it("is drawn through its loader by every file that draws one", () => {
    for (const file of DRAWERS) expect(sources[file], `${file} is read`).toBeDefined()
    expect(DRAWERS.filter((file) => !taken.statics.includes(`${file} -> ${LOADER}`)), "take SvgChartPart from the loader").toEqual([])
  })

  it("sees a static import and an export-from, and lets type-only imports be", () => {
    const seen = takenFrom(
      {
        "components/a.tsx": `import SvgChart from "@/components/charts/SvgChart"`,
        "components/b.ts": `export { normalizeChartSpec } from "@/lib/utils/chartSpec"`,
        "components/c.ts": `import type { NormalizedChart } from "@/lib/utils/chartSpec"\nimport { type ChartType } from "../lib/utils/chartSpec"`,
        "components/d.ts": `const load = () => import("@/components/charts/SvgChart")`,
      },
      [CHART, SPEC],
    )
    expect(seen).toEqual({ statics: [`components/a.tsx -> ${CHART}`, `components/b.ts -> ${SPEC}`], loads: [`components/d.ts -> ${CHART}`] })
  })
})
