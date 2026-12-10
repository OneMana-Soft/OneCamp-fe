import { describe, expect, it } from "vitest"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// A dialog's fields are filled as it mounts, never in onOpenChange's open
// branch: Radix calls onOpenChange only for a change the person makes, never
// for a dialog that mounts already open, which is how the app's overlays
// (UnifiedUIManager) mount theirs. Create branch filled its suggested name
// there, and the field stood empty under "We've auto-generated a name"
// (UX review 7 Dec, A23).
const root = process.cwd()
const sources = ["components", "app"].flatMap((dir) =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
    .map((f) => join(dir, f)),
)

/**
 * A dialog's, drawer's or sheet's onOpenChange that does something when it
 * opens: `else …`, `if (o) …`, `o ? … :` or `o && …` (its own element's
 * prop: the tag's text runs to the handler, past the `=>`).
 */
const SEEDS_ON_OPEN = /<(?:Dialog|AlertDialog|Drawer|Sheet)\b[^<]*?onOpenChange=\{\(?\s*(\w+)\s*\)?\s*=>\s*(?:\{[^}]*\belse\b|\{?\s*if\s*\(\s*\1\s*\)|\1\s*\?|\1\s*&&)/

describe("a dialog's first values", () => {
  it("are set as it mounts, never when onOpenChange says it opened", () => {
    expect(sources.length).toBeGreaterThan(500)
    const offenders = sources.filter((f) => SEEDS_ON_OPEN.test(readFileSync(join(root, f), "utf8")))
    expect(offenders).toEqual([])
  })
})
