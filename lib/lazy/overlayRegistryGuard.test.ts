import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

/**
 * NO PLAIN next/dynamic OVERLAY IN AN OVERLAY REGISTRY (UX review 7 Dec, A33).
 *
 * The app-wide overlays (components/ui/UnifiedUIManager: New task, the
 * profile, Forward, every long-press sheet) were 61 bare next/dynamic imports.
 * next/dynamic throws a chunk that can't come (offline, or a deploy that took
 * the old build's file away) to the nearest error boundary, the shell's: one
 * tap on "New task" after a deploy took the whole app to its crash screen.
 * lib/lazy's lazyDialog fetches the same chunk on first open, says "Couldn't
 * open …" in a toast when it can't come, closes the overlay and tries again
 * on the next open.
 *
 * An overlay registry is a file that opens the ui slice's overlays (it closes
 * them through closeUI) or one that loads three or more overlays on demand (a
 * Dialog, Sheet or Drawer, by the name it's declared as or the export it
 * loads). In one, nothing is loaded through a plain next/dynamic or React's
 * lazy, whatever its name: the shell's Forward and the project's Triage
 * settings are overlays with none of those words in their names (CR-887). An
 * overlay comes through lazyDialog, a part through lazyPart. The baseline is
 * none, and stays so.
 */

const DIRS = ["app", "components", "hooks", "lib"]
const OVERLAY = /(Dialog|Sheet|Drawer|Lightbox)$/
const LOADED = /\.then\(\s*\(?\s*\w+\s*\)?\s*=>\s*\w+\.(\w+)\s*\)/

/** Whether a lazy load names an overlay: by the const it's declared as, the export it takes, or its module's file name. */
function namesOverlay(declared: string, loader: string): boolean {
  if (OVERLAY.test(declared)) return true
  const taken = LOADED.exec(loader)?.[1]
  if (taken && taken !== "default") return OVERLAY.test(taken)
  const file = /import\(\s*["'`]([^"'`]+)["'`]\s*\)/.exec(loader)?.[1]?.split("/").pop() ?? ""
  return OVERLAY.test(file.replace(/\.\w+$/, ""))
}

interface Found {
  /** "file:line" of each plain next/dynamic or React lazy load, whatever it loads. */
  plain: string[]
  /** How many overlays the file loads on demand, plain or through lazyDialog. */
  overlays: number
  /** Whether it closes the ui slice's overlays. */
  closesUI: boolean
}

function read(file: string, text: string): Found {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const dynamicNames = new Set<string>()
  const lazyNames = new Set<string>()
  // React's lazy, imported by name (any alias) or reached as React.lazy through its default or namespace import.
  const reactLazyNames = new Set<string>()
  const reactNames = new Set<string>()
  let closesUI = false
  for (const s of sf.statements) {
    if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier)) continue
    const from = s.moduleSpecifier.text
    const clause = s.importClause
    if (from === "next/dynamic" && clause?.name) dynamicNames.add(clause.name.text)
    const bindings = clause?.namedBindings
    if (from === "react" && clause?.name) reactNames.add(clause.name.text)
    if (from === "react" && bindings && ts.isNamespaceImport(bindings)) reactNames.add(bindings.name.text)
    if (bindings && ts.isNamedImports(bindings))
      for (const e of bindings.elements) {
        const name = (e.propertyName ?? e.name).text
        if (name === "lazyDialog") lazyNames.add(e.name.text)
        if (name === "lazy" && from === "react") reactLazyNames.add(e.name.text)
        if (name === "closeUI" && /store\/slice\/uiSlice$/.test(from)) closesUI = true
      }
  }
  const plain: string[] = []
  let overlays = 0
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.arguments.length > 0) {
      const callee = n.expression
      const isPlain = ts.isIdentifier(callee)
        ? dynamicNames.has(callee.text) || reactLazyNames.has(callee.text)
        : ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && reactNames.has(callee.expression.text) && callee.name.text === "lazy"
      if (isPlain || (ts.isIdentifier(callee) && lazyNames.has(callee.text))) {
        const declared = ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) ? n.parent.name.text : ""
        if (namesOverlay(declared, n.arguments[0].getText(sf))) overlays++
        if (isPlain) plain.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return { plain, overlays, closesUI }
}

/** The plain next/dynamic and React lazy loads of a file that is an overlay registry. */
function offenders(file: string, text: string): string[] {
  const f = read(file, text)
  return f.closesUI || f.overlays >= 3 ? f.plain : []
}

describe("overlay registries fetch their overlays through lazyDialog", () => {
  it("has no plain next/dynamic or React lazy load in a file that opens the ui slice's overlays or loads three or more", () => {
    const found = sourceFiles(DIRS, /\.tsx?$/)
      .filter((f) => !/\.test\.tsx?$/.test(f))
      .flatMap((f) => offenders(f, readFileSync(f, "utf8")))
    expect(found, "next/dynamic throws a chunk that can't come to the shell's error boundary: use lib/lazy's lazyDialog").toEqual([])
  })

  it("covers the app's two registries, which hold their overlays through lazyDialog", () => {
    const manager = read("components/ui/UnifiedUIManager.tsx", readFileSync("components/ui/UnifiedUIManager.tsx", "utf8"))
    expect(manager.closesUI).toBe(true)
    expect(manager.overlays).toBeGreaterThanOrEqual(60)
    const tools = read("components/project/ProjectToolButtons.tsx", readFileSync("components/project/ProjectToolButtons.tsx", "utf8"))
    expect(tools.overlays).toBeGreaterThanOrEqual(10)
  })

  it("finds a plain overlay by its const, its export or its file, under any name next/dynamic is imported as", () => {
    const head = `import dynamic from "next/dynamic"\nimport { closeUI } from "@/store/slice/uiSlice"\n`
    const count = (body: string, h = head) => offenders("x.tsx", h + body).length
    expect(count(`const CreateTaskDialog = dynamic(() => import("@/components/dialog/createTaskDialog"), { ssr: false })`)).toBe(1)
    expect(count(`const Opts = dynamic(() => import("@/components/drawers/x").then((m) => m.ChatOptionsDrawer), { ssr: false })`)).toBe(1)
    expect(count(`const Details = dynamic(() => import("@/components/channel/details/channelDetailsSheet"), { ssr: false })`)).toBe(1)
    expect(count("", `import later from "next/dynamic"\nimport { closeUI } from "@/store/slice/uiSlice"\nconst Later = later(() => import("./LaterDialog"))\n`)).toBe(1)
    // Already through lazyDialog: nothing.
    expect(count(`import { lazyDialog } from "@/lib/lazy/lazyDialog"\nconst CreateTaskDialog = lazyDialog(() => import("./createTaskDialog").then((m) => m.default), "the new task form")`)).toBe(0)
  })

  it("finds any plain load in a registry, whatever it's named: Forward, Triage settings, a part, React's lazy (CR-887)", () => {
    const head = `import dynamic from "next/dynamic"\nimport { closeUI } from "@/store/slice/uiSlice"\n`
    const count = (body: string, h = head) => offenders("x.tsx", h + body).length
    expect(count(`const ForwardMessage = dynamic(() => import("@/components/dialog/forwardMessage").then(mod => mod.ForwardMessage), { ssr: false })`)).toBe(1)
    expect(count(`const Hint = dynamic(() => import("@/components/ai/TaskNameSuggestion").then((m) => m.TaskNameSuggestion))`)).toBe(1)
    expect(count("", `import { lazy as later } from "react"\nimport { closeUI } from "@/store/slice/uiSlice"\nconst Forward = later(() => import("./forwardMessage"))\n`)).toBe(1)
    expect(count("", `import * as React from "react"\nimport { closeUI } from "@/store/slice/uiSlice"\nconst Forward = React.lazy(() => import("./forwardMessage"))\n`)).toBe(1)
    // A registry by its three overlays (ProjectToolButtons): its Triage settings, plain, is found by line.
    const tools = `import dynamic from "next/dynamic"\nimport { lazyDialog } from "@/lib/lazy/lazyDialog"\n` +
      ["A", "B", "C"].map((x) => `const ${x}Dialog = lazyDialog(() => import("./${x}Dialog").then((m) => m.default), "${x}")\n`).join("") +
      `const TriageSettings = dynamic(() => import("./TriageSettings").then((m) => m.TriageSettings), { ssr: false })\n`
    expect(offenders("t.tsx", tools)).toEqual(["t.tsx:6"])
  })

  it("leaves a file with one or two overlays alone unless it opens the ui slice's, and counts lazyDialog ones toward three", () => {
    const plainTwo = `import dynamic from "next/dynamic"\nconst ADialog = dynamic(() => import("./ADialog"))\nconst BSheet = dynamic(() => import("./BSheet"))\n`
    expect(offenders("x.tsx", plainTwo)).toEqual([])
    const third = `import { lazyDialog } from "@/lib/lazy/lazyDialog"\nconst CDrawer = lazyDialog(() => import("./CDrawer").then((m) => m.default), "c")\n`
    expect(offenders("x.tsx", plainTwo + third)).toEqual(["x.tsx:2", "x.tsx:3"])
  })
})
