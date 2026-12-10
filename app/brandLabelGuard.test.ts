import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

/*
 * DESIGN-REVIEWER-7 N2 (HOUSE-1, 9 Dec 2026): "in dark, the white label on the
 * light orange fill has low contrast". The Button's primary was never it: its
 * label is --brand-foreground, white on the house orange in light (#CC4A0B,
 * 4.61:1) and near-black on the lifted orange in dark (#FF7A33, 7.53:1),
 * pinned per theme and mode by app/paletteContrast.test.ts and measured as
 * drawn by e2e/primaryLabel.spec.ts. What read white in dark were fills that
 * named their label's colour themselves, `bg-brand text-white`: 2.60:1 on the
 * dark accent (a file drop's pill, a call chat's Send, a tree row's check).
 *
 * So the label on a solid accent fill is the accent's own foreground, the one
 * token solved for it in every theme and mode: never a fixed white or black.
 *
 * Widened (CODE-REVIEWER-903 F2, HOUSE-2, 9 Dec 2026): the guard read only
 * `bg-brand` and a label in the SAME literal, so three realistic regressions
 * passed it: white on the primary's fill (--primary is --brand-text, lighter
 * still in dark), a label as an arbitrary value (text-[color:white]), and a
 * label split from its fill across one className's literals
 * (cn("bg-brand", "text-white")). The fill is now the accent's, the primary's
 * or the sidebar's primary; the label also an arbitrary value or an SVG fill;
 * and a literal naming a fixed label with no fill of its own takes the fill of
 * the literals beside it in its className={...}. A ternary's other branch with
 * its own fill (CallActivitiesPanel's count) is not an offender.
 */

const CLASS_STRING = /"[^"\n]*"|'[^'\n]*'|`[^`]*`/g
const SOLID_BRAND = /(^|[\s"'`:])bg-(brand|primary|sidebar-primary)(?=[\s"'`]|$)/
const FIXED_LABEL = /(^|[\s"'`:])(text|fill)-(white|black|\[(color:)?(white|black|#[0-9a-fA-F]+)\])(?=[\s"'`/]|$)/
const OWN_FILL = /(^|[\s"'`:])bg-/

/** Each className={...} expression's string literals, the braces counted to its close. */
function classExpressions(src: string): string[][] {
  const out: string[][] = []
  for (const m of src.matchAll(/className=\{/g)) {
    let i = m.index! + m[0].length
    const from = i
    let depth = 1
    while (i < src.length && depth > 0) {
      const ch = src[i++]
      if (ch === "{") depth++
      else if (ch === "}") depth--
    }
    out.push([...src.slice(from, i - 1).matchAll(CLASS_STRING)].map((l) => l[0]))
  }
  return out
}

describe("a label on the accent's fill is its foreground token", () => {
  it("never names a fixed white or black on a solid accent or primary fill, in one literal or across a className's", () => {
    const files = sourceFiles(["app", "components", "hooks", "lib"], /\.tsx?$/)
    expect(files.length).toBeGreaterThan(500)
    const offenders: string[] = []
    for (const f of files) {
      const src = readFileSync(f, "utf8")
      for (const m of src.matchAll(CLASS_STRING)) {
        if (SOLID_BRAND.test(m[0]) && FIXED_LABEL.test(m[0])) offenders.push(`${f}: ${m[0].slice(0, 90)}`)
      }
      for (const literals of classExpressions(src)) {
        if (!literals.some((l) => SOLID_BRAND.test(l))) continue
        for (const l of literals) if (FIXED_LABEL.test(l) && !OWN_FILL.test(l)) offenders.push(`${f}: ${literals.join(", ").slice(0, 120)}`)
      }
    }
    expect(offenders, "use text-brand-foreground (or text-primary-foreground) on the accent's fill: white reads 2.60:1 on the dark accent").toEqual([])
  })

  it("colours a stylesheet's accent or primary fill with its foreground", () => {
    const sheets = sourceFiles(["app", "components"], /\.css$/)
    expect(sheets.length).toBeGreaterThan(3)
    const offenders: string[] = []
    for (const f of sheets) {
      for (const [block] of readFileSync(f, "utf8").matchAll(/\{[^{}]*\}/g)) {
        if (!/background(-color)?:\s*var\(--(brand|primary|sidebar-primary)\)\s*[;}]/.test(block)) continue
        for (const [, colour] of block.matchAll(/(?:^|[\s;{])color:\s*([^;}]+)/g)) {
          if (!/--(brand|primary|sidebar-primary)-foreground\b/.test(colour)) offenders.push(`${f}: color: ${colour.trim()}`)
        }
      }
    }
    expect(offenders).toEqual([])
  })
})
