import { describe, expect, it } from "vitest"
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { relative, resolve } from "node:path"

/**
 * Every layer the app asks for by name, var(--z-…) in a stylesheet, a class
 * (z-[var(--z-…)]) or a style, is one that THE LAYERS in app/globals.css
 * define. A name nothing defines makes its declaration invalid where it is
 * used, so z-index falls back to auto and the layer drops under everything
 * positioned with a z of its own. On 23 Oct 2026 bfe9e9d65 folded
 * --z-modal-backdrop into --z-modal, and the page's scrim under a phone's
 * popover, menu or select sheet (app/overlay.css 8) kept asking for it: at
 * 390 the bars and a table's sticky header stayed bright over the scrim and
 * took the tap that should have closed the sheet (main, 26 Oct). A fallback,
 * as in var(--z-toast, 800), doesn't excuse a name: it hides the same slip.
 */
const root = resolve(__dirname, "..")
const DIRS = ["app", "components", "lib", "hooks"]

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(css|tsx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) out.push(full)
  }
  return out
}

/** A file's text without its comments: block comments anywhere, and whole-line // comments in a script. */
function code(file: string): string {
  const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "")
  return file.endsWith(".css") ? text : text.replace(/^\s*\/\/.*$/gm, "")
}

const files = DIRS.flatMap((dir) => walk(resolve(root, dir)))
const defined = new Set(
  files.filter((f) => f.endsWith(".css")).flatMap((f) => [...code(f).matchAll(/(--z-[a-z0-9-]+)\s*:/g)].map((m) => m[1])),
)
const asked = files.flatMap((f) => [...code(f).matchAll(/var\(\s*(--z-[a-z0-9-]+)/g)].map((m) => ({ file: relative(root, f), name: m[1] })))

describe("the layers (app/globals.css, THE LAYERS)", () => {
  it("are read from the stylesheets, and the names asked for from the app's code", () => {
    expect([...defined]).toEqual(expect.arrayContaining(["--z-base", "--z-sticky", "--z-fixed", "--z-corner", "--z-modal", "--z-popover", "--z-dropdown", "--z-tooltip", "--z-toast"]))
    expect(asked.length, "the layers asked for by name in app, components, lib and hooks").toBeGreaterThan(40)
  })

  it("define every layer asked for by name: one they lack falls to z-index: auto", () => {
    expect(asked.filter((a) => !defined.has(a.name)).map((a) => `${a.file}: ${a.name}`)).toEqual([])
  })
})

/**
 * A layer is asked for by name, never by number: a style's zIndex of 50 on a
 * bar portalled to the body (the link bar) put it under every dialog, drawer
 * and phone sheet, which THE LAYERS lift to 200 and more, so its form opened
 * under the scrim (UX review 7 Dec, § A 2). Only a tippyOptions object is left
 * its number: tippy draws inside the editor, in the editor's own stacking.
 * A component's zIndex prop is a style by another door (dnd-kit's DragOverlay
 * writes its zIndex={60} into the copy's style, portalled to the body), so the
 * rule reads zIndex={…} and zIndex="…" as it reads zIndex: in a style.
 */
function numericZ(file: string): string[] {
  // Comments blanked, their lines kept, so a line number is the file's own.
  const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, (c) => c.replace(/[^\n]/g, " "))
  // Each tippyOptions object, from its first brace to the one that closes it.
  const tippy: [number, number][] = []
  for (const t of text.matchAll(/tippyOptions\s*=\s*\{/g)) {
    let depth = 0
    for (let i = t.index + t[0].length - 1; i < text.length; i++) {
      depth += text[i] === "{" ? 1 : text[i] === "}" ? -1 : 0
      if (depth === 0) {
        tippy.push([t.index, i])
        break
      }
    }
  }
  // zIndex: in a style or an object, zIndex={…} or zIndex="…" on a component.
  return [...text.matchAll(/zIndex\s*(?::|=\s*\{?)\s*["']?(\d+)/g)]
    .filter((m) => Number(m[1]) !== 0 && !tippy.some(([a, b]) => m.index > a && m.index < b))
    .map((m) => `${relative(root, file)}:${text.slice(0, m.index).split("\n").length} ${m[0]}`)
}

describe("a layer in a style or a zIndex prop", () => {
  it("is a layer's name (var(--z-…)), never a number", () => {
    expect(files.filter((f) => !f.endsWith(".css")).flatMap(numericZ)).toEqual([])
  })

  it("finds a number in a style or a prop, and leaves a tippyOptions object's alone", () => {
    const at = (src: string) => {
      const dir = resolve(root, "node_modules/.cache/zLayers")
      mkdirSync(dir, { recursive: true })
      const f = resolve(dir, "probe.tsx")
      writeFileSync(f, src)
      return numericZ(f).length
    }
    expect(at(`<div style={{ ...place, zIndex: 50 }} />`)).toBe(1)
    expect(at(`<motion.div style={{ zIndex: "350" }} />`)).toBe(1)
    expect(at(`<Bubble tippyOptions={{ duration: 0, popperOptions: { modifiers: [] }, zIndex: 60 }} />`)).toBe(0)
    expect(at(`<Bubble tippyOptions={{ zIndex: 60 }} /><div style={{ zIndex: 9 }} />`)).toBe(1)
    expect(at(`<div style={{ zIndex: "var(--z-popover)" }} /><span style={{ zIndex: 0 }} />`)).toBe(0)
    expect(at(`<DragOverlay className={DRAG_OVERLAY} dropAnimation={null} zIndex={60}>`)).toBe(1)
    expect(at(`<Overlay zIndex="60" /><Overlay zIndex={ 70 } />`)).toBe(2)
    expect(at(`<DragOverlay style={{ zIndex: "var(--z-sticky)" }} /><Overlay zIndex={0} />`)).toBe(0)
    expect(at(`if (el.style.zIndex === "") return`)).toBe(0)
  })
})
