import { readdirSync, readFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { describe, expect, it } from "vitest"

// A custom property that reads itself is a cycle: CSS makes it invalid at
// computed-value time, and whatever uses it falls back as if it were never
// set. app/globals.css declared --font-mono: var(--font-mono), ui-monospace,
// monospace, so every code block in the app drew in Inter for months
// (DESIGN-REVIEWER-11, 9 Dec 2026). No stylesheet of ours declares one.

const root = resolve(__dirname, "..")
const SKIP = new Set(["node_modules", ".next", "public", "vendor", "testdata", ".git"])

function cssFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue
    const path = join(dir, e.name)
    if (e.isDirectory()) out.push(...cssFiles(path))
    else if (e.name.endsWith(".css")) out.push(path)
  }
  return out
}

/** Each `--name: value` whose value reads var(--name), in a stylesheet's text (comments gone). */
export function selfReferences(css: string): string[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "")
  const found: string[] = []
  for (const [, name, value] of text.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;{}]*)/g)) {
    if (new RegExp(`var\\(\\s*${name}\\s*[,)]`).test(value)) found.push(name)
  }
  return found
}

describe("no custom property reads itself", () => {
  it("finds one the way --font-mono read itself, and none in a property that reads another", () => {
    expect(selfReferences("@theme inline { --font-mono: var(--font-mono), ui-monospace, monospace; }")).toEqual(["--font-mono"])
    expect(selfReferences(":root { --font-sans: var(--font-inter), sans-serif; --a: var(--a-b); }")).toEqual([])
  })

  it("holds in every stylesheet of ours", () => {
    const files = cssFiles(root)
    expect(files.length).toBeGreaterThan(20)
    const offenders = files.flatMap((f) => selfReferences(readFileSync(f, "utf8")).map((name) => `${relative(root, f)} ${name}`))
    expect(offenders).toEqual([])
  })

  it("draws code in a mono stack", () => {
    const globals = readFileSync(resolve(root, "app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
    const mono = globals.match(/--font-mono:\s*([^;]+);/)?.[1] ?? ""
    expect(mono.split(",").at(-1)?.trim()).toBe("monospace")
    expect(mono).not.toMatch(/var\(/)
  })
})
