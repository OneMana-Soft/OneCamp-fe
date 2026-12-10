// @vitest-environment node
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { classUses, designSystem } from "@/lib/testing/tailwindClasses"

// A CLASS DRAWS SOMETHING (UX-REVIEW 7 Dec A16). Tailwind v4 drops a class it
// can't build without a word: `aria-selected:bg-accent-soft` on the Triage
// queue's row named a colour the theme never had, so a picked row looked like
// every other one and Accept acted on rows nobody could see were picked;
// `text-danger` on a report's failure, a mind map's warning and four more drew
// them in plain ink; `text-ink-1` (the ink is `text-ink`) on fifteen lines of
// templates and milestones, `text-ui-xs`, `border-line-1`, `animate-fade-up`
// and five more, all nothing.
//
// It fails when a class written in a className (or a *ClassName prop, or cn,
// clsx and cva's arguments) is one Tailwind reads as a utility, by its own
// design system loaded from app/globals.css, but can't build, and no
// stylesheet in the tree defines it either. Fix it to the theme's token; never
// add a token or a class to pass. Its baseline is none.

const ROOTS = ["app", "components", "context", "hooks", "lib", "store"]

/** Every stylesheet's text, for a class one of them defines by hand (`.ring-drain`, `.row-page`). */
const STYLES = sourceFiles(ROOTS, /\.css$/).map((f) => readFileSync(f, "utf8")).join("\n")
const definedInCss = (name: string) => new RegExp(`\\.${name.replace(/[.*+?^${}()|[\]\\/:]/g, "\\$&")}(?![\\w-])`).test(STYLES)

describe("every Tailwind class the app writes draws something", () => {
  it("is built by Tailwind or defined by a stylesheet", async () => {
    const ds = await designSystem()
    const verdict = new Map<string, boolean>()
    const offenders: string[] = []
    for (const file of sourceFiles(ROOTS, /\.tsx?$/)) {
      if (file.endsWith(".d.ts")) continue
      for (const use of classUses(file)) {
        // A name built at run time (`hue-${x}`) or a JSX expression's leftovers aren't classes.
        if (/[{}$<>()=,'"`]/.test(use.token)) continue
        let ok = verdict.get(use.token)
        if (ok === undefined) {
          const name = use.token.replace(/^.*:/, "").replace(/^!|!$/g, "")
          ok = ds.parseCandidate(use.token).length === 0 || ds.candidatesToCss([use.token])[0] !== null || definedInCss(name)
          verdict.set(use.token, ok)
        }
        if (!ok) offenders.push(`${use.file}:${use.line} ${use.token}`)
      }
    }
    expect(offenders).toEqual([])
  }, 60_000)

  it("knows a class that draws nothing when it meets one", async () => {
    const ds = await designSystem()
    // The rule's own check: these were in the tree, and Tailwind built nothing for them.
    for (const token of ["aria-selected:bg-accent-soft", "text-danger", "text-ink-1"]) {
      expect(ds.parseCandidate(token).length, token).toBeGreaterThan(0)
      expect(ds.candidatesToCss([token])[0], token).toBeNull()
    }
    for (const token of ["aria-selected:bg-sel", "text-danger-ink", "text-ink"]) expect(ds.candidatesToCss([token])[0], token).not.toBeNull()
    expect(classUses("x.tsx", `const a = <div className={cn("p-2 bg-sel", on && "text-ink", look === "row" && "gap-1")} />`).map((u) => u.token)).toEqual(["p-2", "bg-sel", "text-ink", "gap-1"])
    // A part's own class props (contentClassName, triggerClassName) and a cva's variants are classes too.
    expect(classUses("x.tsx", `const a = <Sheet contentClassName="text-ink-1 p-2" />`).map((u) => u.token)).toEqual(["text-ink-1", "p-2"])
    expect(classUses("x.tsx", `const v = cva("p-2", { variants: { tone: { soft: "bg-sel text-ink" } } })`).map((u) => u.token)).toEqual(["p-2", "bg-sel", "text-ink"])
  })
})
