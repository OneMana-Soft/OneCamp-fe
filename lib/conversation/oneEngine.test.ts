import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, normalize, relative } from "node:path"
import { describe, expect, it } from "vitest"

// slack-23 W1 (PLAN.txt line 84): one conversation engine. A DM and a group show
// through ConversationView's adapters (components/conversation), so the old
// per-kind views are gone and nothing under app/, components/, lib/, store/ or
// hooks/ reaches them: not by path (static, dynamic or require), and not
// through a module that re-exports them.

const ROOT = join(__dirname, "..", "..")
const DIRS = ["app", "components", "lib", "store", "hooks"]
const SELF = relative(ROOT, __filename)
const GONE = ["components/views/ChatView", "components/views/GroupChatView"]

function walk(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|jsx|mjs)$/.test(name)) out.push(relative(ROOT, p))
  }
  return out
}

/** A specifier as the repo path it names, without its extension (or /index). Null for a package. */
function resolve(from: string, spec: string): string | null {
  let p: string
  if (spec.startsWith("@/")) p = spec.slice(2)
  else if (spec.startsWith(".")) p = normalize(join(dirname(from), spec))
  else return null
  return p.replace(/\.(ts|tsx|js|jsx|mjs)$/, "").replace(/\/index$/, "")
}

interface Edge { from: string; to: string; reexport: boolean }

function edgesOf(file: string): Edge[] {
  const src = readFileSync(join(ROOT, file), "utf8")
  const edges: Edge[] = []
  const add = (spec: string, reexport: boolean) => {
    const to = resolve(file, spec)
    if (to) edges.push({ from: file, to, reexport })
  }
  for (const m of src.matchAll(/\bimport\s+(?:type\s+)?[^"'();]*?\bfrom\s*["']([^"']+)["']/g)) add(m[1], false)
  for (const m of src.matchAll(/\bimport\s*["']([^"']+)["']/g)) add(m[1], false)
  for (const m of src.matchAll(/\bexport\s+(?:type\s+)?(?:\*|\*\s+as\s+\w+|\{[^}]*\})\s*from\s*["']([^"']+)["']/g)) add(m[1], true)
  for (const m of src.matchAll(/\b(?:import|require)\s*\(\s*["']([^"']+)["']\s*\)/g)) add(m[1], false)
  return edges
}

const FILES = DIRS.filter((d) => existsSync(join(ROOT, d))).flatMap((d) => walk(join(ROOT, d), [])).filter((f) => f !== SELF)
const EDGES = FILES.flatMap(edgesOf)
const stem = (f: string) => f.replace(/\.(ts|tsx|js|jsx|mjs)$/, "").replace(/\/index$/, "")

/** The old views, and every module that re-exports one of them (to a fixed point). */
function forbidden(): Set<string> {
  const out = new Set(GONE)
  for (let grew = true; grew; ) {
    grew = false
    for (const e of EDGES) {
      if (e.reexport && out.has(e.to) && !out.has(stem(e.from))) {
        out.add(stem(e.from))
        grew = true
      }
    }
  }
  return out
}

describe("one conversation engine", () => {
  it("scans the trees it guards", () => {
    expect(FILES.length).toBeGreaterThan(500)
    expect(FILES).toContain("components/conversation/ConversationView.tsx")
  })

  it("no file imports views/ChatView or views/GroupChatView, by path or through a re-export", () => {
    const bad = forbidden()
    const hits = EDGES.filter((e) => bad.has(e.to) && !GONE.includes(stem(e.from))).map((e) => `${e.from} -> ${e.to}${e.reexport ? " (re-export)" : ""}`)
    expect(hits).toEqual([])
  })

  it("the two per-kind views are deleted", () => {
    expect(GONE.filter((f) => ["", ".ts", ".tsx"].some((x) => existsSync(join(ROOT, f + x))))).toEqual([])
  })
})
