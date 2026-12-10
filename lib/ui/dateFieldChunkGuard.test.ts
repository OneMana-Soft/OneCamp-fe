import { describe, expect, it } from "vitest"
import { chainOf, sourceOf, walk } from "../../scripts/fluidity/reach.mjs"

// The shared date field (components/ui/date-field) sits in many forms, and what it reaches by static import joins
// the first load of every one of them. A new lazy group that holds the field re-cuts the buckets it shares with the
// others (MAIN's size ruling, 16:5x 23 Nov: REGROUP 56 through date-fns' parse and Radix's popover, both brought by
// the field). The field reads a day the app's own way (lib/utils/timeZone's dayDate) and draws its picker in the
// popover whose Radix code loads on its first hover, focus or open (components/ui/popoverOnDemand), so neither
// comes with the field. The popover's own parts load that way too, beside the pickers: a static import of them put
// a module of their own in every group that holds the field, and the task panel's lazy pool re-paired (MAIN's
// measure, 14:0x 30 Nov: REGROUP 24, the field itself 39 -> 61 copies).
const ENTRIES = ["components/ui/date-field.tsx"]
const ON_DEMAND = "components/ui/popoverOnDemand.tsx"
const parsesWithDateFns = (file: string) => /import\s*\{[^}]*\bparse\b[^}]*\}\s*from\s*["']date-fns["']/.test(sourceOf(file))

describe("what the shared date field brings to a first load", () => {
  for (const entry of ENTRIES) {
    const { files, packages } = walk([entry])
    it(`${entry} reaches no date-fns parse`, () => {
      expect([...files.keys()].filter(parsesWithDateFns)).toEqual([])
    })
    it(`${entry} reaches no Radix popover`, () => {
      expect(packages.filter(([spec]) => String(spec).startsWith("@radix-ui/react-popover")).map(([, file]) => file)).toEqual([])
    })
    it(`${entry} has the popover's parts through import(), never a static one`, () => {
      expect(files.has(ON_DEMAND) ? chainOf(files, ON_DEMAND) : "").toBe("")
      // Its picker still opens in them: the one popover, no copy of its own.
      expect(walk([entry], { dynamic: true }).files.has(ON_DEMAND)).toBe(true)
    })
  }
})
