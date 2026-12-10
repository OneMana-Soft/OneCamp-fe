import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join, normalize } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { carriesCode, literalText } from "@/lib/testing/importedCalls"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { isPageFile, ROUTE_SEGMENTS, SHELL_FOLDERS } from "../../scripts/fluidity/reach.mjs"

/**
 * A LAZY MODULE HAS ONE WAY IN (FLUIDITY-16, 6 Nov 2026; every loader, BH1-C17, 26 Nov 2026).
 *
 * A module loaded lazily gets a chunk of its own. A static import of it
 * anywhere else puts its code in that importer's chunk too, so a page that
 * meets both downloads it twice. The tooltip's Radix side
 * (components/ui/tooltipBridge, 3.7 KB gzip) is fetched on idle for every
 * page, and components/ui/disabledTip imported it statically: each of
 * disabledTip's two chunks (6.8 and 7.0 KB) carried it again, and a reader who
 * met a disabled reason and a tooltip fetched it twice. A type-only import
 * carries no code, so it passes; anything else takes the module the way its
 * loader does (disabledTip takes the chip through the tooltip's own chunk).
 *
 * A lazy load is known by its shape, not by a list of loaders: a function
 * whose body is, or returns, import("...") (lazyChunk, lazyPiece, lazyView,
 * lazyPart, lazyDialog, lazyPanel's loader table, lazyNodeView, once, a const
 * loader, next/dynamic, wherever the arrow sits). A list of two names let 245 of
 * beta's pairs through (lazyView 59, lazyPart 62, dynamic 64, ...).
 *
 * A MODULE A LAZY CHUNK SHARES WITH CORE (V-1571's shape). Core is the shell:
 * the layouts and boundaries under app/ and app/app/ (reach.mjs SHELL_FOLDERS
 * and ROUTE_SEGMENTS), closed over static imports; it ships with every
 * signed-in first screen. A module core takes that a lazily loaded module
 * reaches too (directly or through its own static imports, before core) sits in
 * both groups, and a new one can re-cut the chunks: C6's
 * lib/utils/date/dayFromParts.ts was copied into 101 chunks and grew 72 routes
 * by up to 1 KB gzip. Each such module is a line of its own, matched by its
 * path alone.
 * KNOWN LIMIT (main, 26 Nov): a helper shared by a route and a lazy chunk is
 * caught by the gate's REGROUP check (the size measure's modcopies), not by
 * this guard. dayFromParts is such a helper: C6 merged with this guard passes
 * under the shell core. CORE below is the one switch: "routes" takes every
 * page, layout and boundary under app/ as core, and then dayFromParts is one
 * new line (beta grew 14 such modules and lost 7 in the week to 034a28040,
 * against 1 and 1 under the shell). Swapping it means regenerating the
 * "shared" lines for that core.
 *
 * THE BASELINE (lazyStaticGuard.baseline.txt, next to this file) is what beta
 * had when each check came: 28 pairs at 654410293 and 2bf8fbacf (wL37), the rest
 * and the shared modules at 034a28040. A line is a kind and a key; after "#"
 * come words the guard never compares (where, which loader, why), so a moved
 * import line costs nothing. A new pair fails; a new shared module fails until
 * the lazy chunk is kept off it or its line comes, with a reason, in the same
 * commit. A line whose pair or module has gone fails until it is removed.
 * V-656 tracks emptying the pairs.
 */

/** Every folder of shipped source a static import can reach. */
export const DIRS = ["app", "components", "context", "hooks", "lib", "services", "store", "types"]

/** Where core comes from: the shell's layouts and boundaries, or every route's (see KNOWN LIMIT). The one switch. */
const CORE = "shell" as "shell" | "routes"

/** Core's entries, as reach.mjs names a route's files: the shell's (SHELL_FOLDERS), or every page's and segment's under app/. */
export const CORE_ENTRIES: string[] =
  CORE === "shell"
    ? SHELL_FOLDERS.flatMap((dir: string) => ROUTE_SEGMENTS.flatMap((seg: string) => [".tsx", ".ts"].map((ext) => join("app", dir, `${seg}${ext}`)))).filter((f: string) => existsSync(f))
    : sourceFiles(["app"], /\.tsx?$/).filter((f) => isPageFile(f) || ROUTE_SEGMENTS.includes(basename(f).replace(/\.tsx?$/, "")))

const BASELINE_FILE = "lib/lazy/lazyStaticGuard.baseline.txt"
const baselineLines = (): string[] => readFileSync(BASELINE_FILE, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#"))
/** The baseline's keys of one kind: "static" pairs ("importer -> lazy module") or "shared" modules. */
const baseline = (kind: "static" | "shared"): Set<string> =>
  new Set(baselineLines().map((l) => l.replace(/#.*/, "").trim()).filter((l) => l.startsWith(`${kind} `)).map((l) => l.slice(kind.length + 1)))

/** A specifier as a repo file among `known`: "@/x" from the root, "./x" from the importer, with the usual endings. */
function resolve(known: Set<string>, from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null
  if (base === null) return null
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((f) => known.has(f)) ?? null
}

const isImportCall = (n: ts.Node): n is ts.CallExpression =>
  ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && literalText(n.arguments[0]) !== null

/**
 * The import("...")s a loader is: a function whose body is, or returns, an import, through .then/.catch and
 * property reads, `await`, parentheses, `as`, a helper's arguments (withSvgChart(import(...))) and an array
 * (Promise.all([...])). Its place doesn't matter (lazyView's argument, a loader table's entry, a const,
 * next/dynamic's argument); a callback inside it is a function of its own, and an import a handler starts and
 * forgets isn't a loader's shape.
 */
function loadsOf(fn: ts.Node): ts.CallExpression[] {
  if (!ts.isArrowFunction(fn) && !ts.isFunctionExpression(fn)) return []
  const body = ts.isBlock(fn.body) ? (fn.body.statements.length === 1 && ts.isReturnStatement(fn.body.statements[0]) ? fn.body.statements[0].expression : undefined) : fn.body
  const out: ts.CallExpression[] = []
  const take = (e: ts.Node | undefined): void => {
    if (!e) return
    if (isImportCall(e)) out.push(e)
    else if (ts.isParenthesizedExpression(e) || ts.isAwaitExpression(e) || ts.isAsExpression(e) || ts.isPropertyAccessExpression(e)) take(e.expression)
    else if (ts.isCallExpression(e)) [e.expression, ...e.arguments].forEach(take)
    else if (ts.isArrayLiteralExpression(e)) e.elements.forEach(take)
  }
  take(body)
  return out
}

/** Who holds a loader, for the reader: the call it is an argument of, else a loader table or a const. */
function holderOf(fn: ts.Node, sf: ts.SourceFile): string {
  const p = fn.parent
  if (ts.isCallExpression(p) && p.arguments.includes(fn as ts.Expression)) return p.expression.getText(sf).replace(/\s+/g, "")
  return ts.isPropertyAssignment(p) ? "(loader table)" : ts.isVariableDeclaration(p) ? "(const loader)" : "(loader)"
}

type Scan = {
  /** Each lazily loaded module, with its first loader's place and holder. */
  lazy: Map<string, { at: string; by: string }>
  /** Each file's static imports that carry code, of repo files. */
  imports: Map<string, Array<{ line: number; target: string }>>
}
const scans = new WeakMap<Record<string, string>, Scan>()

/** One parse of `sources`: the modules loaded lazily (by a loader's shape, not a list of names) and the static imports. */
function scan(sources: Record<string, string>): Scan {
  const kept = scans.get(sources)
  if (kept) return kept
  const known = new Set(Object.keys(sources))
  const out: Scan = { lazy: new Map(), imports: new Map() }
  for (const [file, src] of Object.entries(sources)) {
    const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    const lineOf = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
    const visit = (n: ts.Node) => {
      for (const load of loadsOf(n)) {
        const target = resolve(known, file, literalText(load.arguments[0])!)
        if (target && !out.lazy.has(target)) out.lazy.set(target, { at: `${file}:${lineOf(load)}`, by: holderOf(n, sf) })
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    const imports: Array<{ line: number; target: string }> = []
    for (const s of sf.statements) {
      if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier || !ts.isStringLiteral(s.moduleSpecifier) || !carriesCode(s)) continue
      const target = resolve(known, file, s.moduleSpecifier.text)
      if (target) imports.push({ line: lineOf(s), target })
    }
    out.imports.set(file, imports)
  }
  scans.set(sources, out)
  return out
}

/** Each static import of a module a loader loads, as "importer -> module", with where both are and the loader's holder. */
export function lazyTakenStatically(sources: Record<string, string>): Array<{ pair: string; at: string; lazyAt: string; by: string }> {
  const { lazy, imports } = scan(sources)
  return [...imports].flatMap(([file, list]) =>
    list.flatMap(({ line, target }) => {
      const site = lazy.get(target)
      return site ? [{ pair: `${file} -> ${target}`, at: `${file}:${line}`, lazyAt: site.at, by: site.by }] : []
    }),
  )
}

/** The shipped source, read once for both checks. */
let tree: Record<string, string> | undefined
const shippedSource = () => (tree ??= Object.fromEntries(sourceFiles(DIRS, /\.tsx?$/).map((f) => [f, readFileSync(f, "utf8")])))

describe("the baseline", () => {
  it("gives every line a reason after its #", () => {
    expect(baselineLines().filter((l) => !/^(static|shared) \S.*#\s*\S/.test(l))).toEqual([])
  })
})

describe("a module loaded lazily", () => {
  const found = lazyTakenStatically(shippedSource())

  it("is never imported statically too, which would ship its code twice", () => {
    const kept = baseline("static")
    const fresh = found.filter((f) => !kept.has(f.pair)).map((f) => `${f.at} imports what ${f.lazyAt} loads lazily (${f.by})`)
    expect(fresh, "take it through its loader (or import its types only)").toEqual([])
  })

  it("keeps a baseline that only shrinks: a pair that has gone leaves the file", () => {
    const now = new Set(found.map((f) => f.pair))
    expect([...baseline("static")].filter((pair) => !now.has(pair)), `delete these "static" lines from ${BASELINE_FILE}`).toEqual([])
  })

  it("sees a static import and an export-from, lets type-only imports be, and takes next/dynamic as a loader too", () => {
    const pairs = lazyTakenStatically({
      "lib/heavy.ts": "export const heavy = 1\nexport type Heavy = number",
      "lib/other.ts": "export const other = 1",
      "lib/loader.ts": 'const a = lazyChunk(() => import("./heavy"))\nconst b = lazyPiece(() => import("@/lib/other").then((m) => ({ default: m.other })))',
      "components/plain.tsx": 'import { heavy } from "@/lib/heavy"',
      "components/again.ts": 'export { heavy } from "../lib/heavy"',
      "components/bare.ts": 'import "@/lib/other"',
      "components/mixed.ts": 'import { type Heavy, heavy } from "@/lib/heavy"',
      "components/types.ts": 'import type { Heavy } from "@/lib/heavy"\nimport { type Heavy as H } from "@/lib/heavy"\nexport type { Heavy } from "@/lib/heavy"',
      "components/dynamic.ts": 'const x = dynamic(() => import("@/lib/plain"))',
      "lib/plain.ts": "export const plain = 1",
      "components/usesPlain.ts": 'import { plain } from "@/lib/plain"',
    }).map((f) => f.pair)
    expect(pairs.sort()).toEqual([
      "components/again.ts -> lib/heavy.ts",
      "components/bare.ts -> lib/other.ts",
      "components/mixed.ts -> lib/heavy.ts",
      "components/plain.tsx -> lib/heavy.ts",
      "components/usesPlain.ts -> lib/plain.ts",
    ])
  })

  it("sees a load by its shape: each lib/lazy loader, a loader table, a const loader, an arrow in any place, a returned import, an import a helper wraps", () => {
    const pairs = lazyTakenStatically({
      ...Object.fromEntries(["v", "p", "d", "panel", "kept", "node", "read", "effect", "chart", "a", "b"].map((m) => [`components/${m}.tsx`, `export const ${m} = 1`])),
      "components/loads.tsx": [
        'const V = lazyView(() => import("@/components/v"))',
        'const P = lazyPart(() => import("./p").then((m) => ({ default: m.p })))',
        'const D = lazyDialog(() => import("./d").then((m) => m.d), "the d")',
        'const CODE = { panel: () => import("./panel").then((m) => m.panel) }',
        'const Q = lazyPanel(CODE.panel, "the panel")',
        'const load = () => import("./kept")',
        'const N = lazyNodeView(async () => { return import("./node").then((m) => m.node) }, 40)',
        'const R = useKeptRead("/read", () => import("./read"))',
        'const go = () => { void import("./effect").then((m) => m.effect) }',
        'const C = lazyView(() => withSvgChart(import("./chart")))',
        'const AB = once(() => Promise.all([import("./a"), import("./b").then((m) => m.b)]))',
      ].join("\n"),
      "components/static.tsx": ["v", "p", "d", "panel", "kept", "node", "read", "effect", "chart", "a", "b"].map((m) => `import { ${m} } from "./${m}"`).join("\n"),
    }).map((f) => f.pair)
    // The last one is an import a handler starts and forgets: no loader's shape (its body neither is nor returns the import).
    expect(pairs.sort()).toEqual(["a", "b", "chart", "d", "kept", "node", "p", "panel", "read", "v"].map((m) => `components/static.tsx -> components/${m}.tsx`))
  })

  it("knows every loader lib/lazy and lib/loadChunk.ts export: a static import of what each one loads is reported", () => {
    const loaders = exportedLoaders(["lib/loadChunk.ts", ...sourceFiles(["lib/lazy"], /\.tsx?$/)])
    expect(loaders.map((l) => l.name)).toEqual(expect.arrayContaining(["lazyChunk", "lazyPiece", "lazyView", "lazyPart", "lazyDialog", "lazyPanel"]))
    const unseen = loaders.filter(({ name, slot }) => {
      const args = [...Array<string>(slot).fill("undefined"), '() => import("@/lib/heavy")'].join(", ")
      const found = lazyTakenStatically({ "lib/heavy.ts": "export const heavy = 1", "lib/loads.ts": `const x = ${name}(${args})`, "lib/takes.ts": 'import { heavy } from "./heavy"' })
      return found.length !== 1
    })
    expect(unseen.map((l) => `${l.at} ${l.name}`), "a loader the guard doesn't see lets its module be imported statically too").toEqual([])
  })
})

/** Each function lib/lazy or lib/loadChunk.ts exports that takes a load (a parameter typed `() => Promise<...>`), with that parameter's place. */
function exportedLoaders(files: string[]): Array<{ name: string; slot: number; at: string }> {
  const out: Array<{ name: string; slot: number; at: string }> = []
  for (const file of files) {
    const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    for (const s of sf.statements) {
      if (!ts.isFunctionDeclaration(s) || !s.name || !s.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue
      const slot = s.parameters.findIndex((p) => !!p.type && ts.isFunctionTypeNode(p.type) && ts.isTypeReferenceNode(p.type.type) && p.type.type.typeName.getText(sf) === "Promise")
      if (slot >= 0) out.push({ name: s.name.text, slot, at: `${file}:${sf.getLineAndCharacterOfPosition(s.getStart(sf)).line + 1}` })
    }
  }
  return out
}

/**
 * V-1571: each module core takes that a lazily loaded module reaches, where the lazy side first meets it. Core is
 * what `shell` reaches by static import. The walk from a lazy module follows its static imports and stops at core,
 * so a module core takes only through core is core's own business; a lazy module core takes is the pairs' above.
 */
export function lazySharesCore(sources: Record<string, string>, shell: string[]): Array<{ shared: string; entry: string; at: string }> {
  const { lazy, imports } = scan(sources)
  const core = new Set(shell.filter((f) => imports.has(f)))
  const queue = [...core]
  while (queue.length) {
    for (const { target } of imports.get(queue.shift()!) ?? []) {
      if (core.has(target)) continue
      core.add(target)
      queue.push(target)
    }
  }
  const out: Array<{ shared: string; entry: string; at: string }> = []
  for (const entry of [...lazy.keys()].filter((f) => !core.has(f))) {
    const seen = new Set([entry])
    const walk = [entry]
    while (walk.length) {
      const file = walk.shift()!
      for (const { line, target } of imports.get(file) ?? []) {
        if (seen.has(target)) continue
        seen.add(target)
        if (core.has(target)) out.push({ shared: target, entry, at: `${file}:${line}` })
        else walk.push(target)
      }
    }
  }
  return out
}

describe("a module a lazy chunk shares with core (V-1571)", () => {
  /** Each shared module once, with the first lazy entry (and where it meets core) for the words. */
  const shared = new Map<string, { entry: string; at: string }>()
  for (const f of lazySharesCore(shippedSource(), CORE_ENTRIES).sort((a, b) => a.entry.localeCompare(b.entry) || a.at.localeCompare(b.at)))
    if (!shared.has(f.shared)) shared.set(f.shared, f)

  it("reads core from the layouts", () => {
    expect(CORE_ENTRIES).toEqual(expect.arrayContaining(["app/layout.tsx", "app/app/layout.tsx"]))
  })

  it("is never a new one: a module core takes that a lazy chunk now reaches too re-cuts the chunks", () => {
    const kept = baseline("shared")
    const fresh = [...shared]
      .filter(([m]) => !kept.has(m))
      .map(([m, f]) => `${m} is now shared between core (${CORE}) and lazy chunk ${f.entry} (<- ${f.at}). Either keep the lazy chunk off it, or add one baseline line with the reason in the same commit (V-1571).`)
    expect(fresh, "a module both core and a lazy chunk take can be copied into lazy chunks and re-cut the shared ones (V-1571: dayFromParts in 101 chunks)").toEqual([])
  })

  it("keeps a baseline that only shrinks: a module no longer shared leaves the file", () => {
    const gone = [...baseline("shared")].filter((m) => !shared.has(m)).map((m) => `${m} is no longer shared between core (${CORE}) and a lazy chunk: remove its line from ${BASELINE_FILE}.`)
    expect(gone).toEqual([])
  })

  it("is found where the lazy side reaches core: directly or through its own imports, never inside core, never by a type", () => {
    const found = lazySharesCore(
      {
        "app/layout.tsx": 'import { Shell } from "@/components/shell"',
        "components/shell.tsx": 'import { day } from "@/lib/day"\nimport { cn } from "@/lib/cn"\nexport const Shell = 1',
        "lib/day.ts": 'import { deep } from "./deep"\nexport const day = deep',
        "lib/deep.ts": "export const deep = 1",
        "lib/cn.ts": "export const cn = 1\nexport type Cn = number",
        "lib/own.ts": "export const own = 1",
        "components/heavy.tsx": 'import { day } from "@/lib/day"\nimport { own } from "@/lib/own"\nimport { via } from "./via"\nimport type { Cn } from "@/lib/cn"',
        "components/via.ts": 'import { cn } from "@/lib/cn"\nexport const via = 1',
        "components/page.tsx": 'const Heavy = lazyView(() => import("./heavy"))',
      },
      ["app/layout.tsx"],
    )
    expect(found.map((f) => `${f.entry} -> ${f.shared} (${f.at})`).sort()).toEqual([
      "components/heavy.tsx -> lib/cn.ts (components/via.ts:1)",
      "components/heavy.tsx -> lib/day.ts (components/heavy.tsx:1)",
    ])
  })
})
