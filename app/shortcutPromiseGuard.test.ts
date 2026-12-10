// @vitest-environment node
import { existsSync, readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

// A SHORTCUT A CONTROL PROMISES IS A KEY THAT WORKS (UX-REVIEW 7 Dec A30).
// Later's tools said "Mark done (E)" and "Remove (⌫)" in their tips, and no key
// did anything: the page listened to none. A keyboard user was told a
// shortcut that did nothing.
//
// It fails when a control promises a key (shortcut="E" on a HubToolButton or
// any control that takes one) and no code near it handles that key: the file
// itself, the modules it imports, the files that import it, and theirs (a
// list's keys live in its list's hook: Activity's U and H in useInboxListKeys,
// the Inbox's S in inboxParts). Handled means compared to the key (`k === "e"`,
// `case "s":`, `e.key === "Backspace"`). Its baseline is none.

const ROOTS = ["app", "components", "context", "hooks", "lib", "store"]
/** The key a promise names, as a keydown says it. */
const KEY_NAMES: Record<string, string[]> = { "⌫": ["Backspace", "Delete"], "↵": ["Enter"], Esc: ["Escape"], "⌦": ["Delete"] }
const keysOf = (promise: string) => KEY_NAMES[promise] ?? (/^[A-Za-z0-9/?]$/.test(promise) ? [promise.toLowerCase(), promise.toUpperCase()] : [promise])
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")
const handles = (text: string, key: string) =>
  // Either case: a handler may lower the key first (`const k = e.key.toLowerCase()`).
  new RegExp(`(===?\\s*["']${escape(key)}["'])|(["']${escape(key)}["']\\s*===?)|(case\\s+["']${escape(key)}["']\\s*:)`, "i").test(text)

/** A module an import names, as a repo path, or null for a package's. */
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? new URL(spec, `file:///${from}`).pathname.slice(1) : null
  if (base === null) return null
  for (const ext of ["", ".ts", ".tsx", "/index.ts", "/index.tsx"]) if (existsSync(base + ext) && /\.tsx?$/.test(base + ext)) return base + ext
  return null
}

describe("every shortcut a control promises works", () => {
  it("is a key handled by its file or a module next to it", () => {
    const files = sourceFiles(ROOTS, /\.tsx?$/)
    const text = new Map(files.map((f) => [f, readFileSync(f, "utf8")] as const))
    const imports = new Map<string, string[]>()
    for (const [file, src] of text)
      imports.set(file, [...src.matchAll(/(?:from|import\()\s*["']([^"']+)["']/g)].map((m) => resolveImport(file, m[1])).filter((p): p is string => !!p))
    const importers = new Map<string, string[]>()
    for (const [file, deps] of imports) for (const dep of deps) importers.set(dep, [...(importers.get(dep) ?? []), file])

    const offenders: string[] = []
    for (const file of files.filter((f) => f.endsWith(".tsx") && text.get(f)!.includes("shortcut="))) {
      const sf = ts.createSourceFile(file, text.get(file)!, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const near = new Set([file, ...(imports.get(file) ?? [])])
      for (const up of importers.get(file) ?? []) [up, ...(imports.get(up) ?? [])].forEach((f) => near.add(f))
      const visit = (node: ts.Node) => {
        if (ts.isJsxAttribute(node) && node.name.getText(sf) === "shortcut" && node.initializer && ts.isStringLiteral(node.initializer)) {
          const promise = node.initializer.text
          const ok = keysOf(promise).some((key) => [...near].some((f) => handles(text.get(f) ?? (existsSync(f) ? readFileSync(f, "utf8") : ""), key)))
          if (!ok) offenders.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} promises ${promise}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(offenders).toEqual([])
  })
})
