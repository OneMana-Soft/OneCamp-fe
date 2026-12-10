import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

import { lineOf, parseSource } from "@/lib/testing/importedCalls"

/**
 * A call control whose name says what a press does says no pressed state
 * (UX review A26c, 8 Dec 2026). Mute/Unmute, Turn camera on/off, Share
 * screen/Stop sharing, Raise/Lower your hand: each name flips with the state,
 * and each passed aria-pressed too, so a screen reader heard "Mute, pressed"
 * while the microphone was live, the opposite of the truth. A control that
 * names the thing it opens (Chat, People, Polls and Q&A) keeps its pressed
 * state; one whose name is chosen by the state passes none.
 *
 * The scan: in every .tsx of the call's code, an element whose label= or
 * aria-label= is a choice between two (cond ? a : b) passes no pressed= or
 * aria-pressed=. It starts at none and lists none.
 */
const ROOT = join(__dirname, "..", "..")
const DIRS = ["components/livekit", "components/call"]

function tsxFiles(dir: string): string[] {
  const out: string[] = []
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) out.push(...tsxFiles(rel))
    else if (e.name.endsWith(".tsx") && !/\.test\.tsx$/.test(e.name)) out.push(rel)
  }
  return out
}

const NAMES = new Set(["label", "aria-label"])
const PRESSED = new Set(["pressed", "aria-pressed"])

function unwrap(e: ts.Expression): ts.Expression {
  return ts.isParenthesizedExpression(e) ? unwrap(e.expression) : e
}

/** "file:line" of each element with a name chosen by a condition and a pressed state. */
function flippedNamesWithPressed(file: string, text: string): string[] {
  const sf = parseSource(file, text)
  const found: string[] = []
  const visit = (n: ts.Node) => {
    if (ts.isJsxAttributes(n)) {
      const attrs = n.properties.filter(ts.isJsxAttribute)
      const nameOf = (a: ts.JsxAttribute) => a.name.getText(sf)
      const flips = attrs.some((a) => NAMES.has(nameOf(a)) && a.initializer && ts.isJsxExpression(a.initializer) && a.initializer.expression && ts.isConditionalExpression(unwrap(a.initializer.expression)))
      if (flips && attrs.some((a) => PRESSED.has(nameOf(a)))) found.push(lineOf(sf, n.parent))
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

describe("a call control whose name says what a press does", () => {
  it("passes no pressed state", () => {
    const offenders = DIRS.flatMap(tsxFiles).flatMap((f) => flippedNamesWithPressed(relative(ROOT, join(ROOT, f)), readFileSync(join(ROOT, f), "utf8")))
    expect(offenders).toEqual([])
  })

  it("is found by the scan, whichever of the two names it uses", () => {
    const planted = `export const A = ({ on }: { on: boolean }) => (
  <>
    <DockButton label={on ? "Mute" : "Unmute"} pressed={on} />
    <button aria-label={(on ? "Unpin" : "Pin")} aria-pressed={on} />
    <DockButton label="Chat" pressed={on} />
    <DockButton label={\`Polls\${on ? ", something new" : ""}\`} pressed={on} />
  </>
)`
    expect(flippedNamesWithPressed("planted.tsx", planted)).toEqual(["planted.tsx:3", "planted.tsx:4"])
  })
})
