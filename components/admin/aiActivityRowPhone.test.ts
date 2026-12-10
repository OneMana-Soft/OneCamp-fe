// @vitest-environment node
import { readFileSync } from "node:fs"
import postcss, { type AtRule } from "postcss"
import { describe, expect, it } from "vitest"

// UX-REVIEW 7 Dec A30: on a phone every AI activity row (admin Usage, My AI
// activity, the Activity AI feed, an agent's recent runs) hid its time, so a
// record of what the AI did said nowhere when. Under 640px the time moves to
// the right of the row's first line instead (app/styles/admin/ai.css).

const css = postcss.parse(readFileSync("app/styles/admin/ai.css", "utf8"))
const phone = (params: string) => /max-width:\s*6[0-9]{2}/.test(params)

describe("an AI activity row on a phone", () => {
  it("keeps its time: nothing hides .ai-row-time at a phone's width", () => {
    const hidden: string[] = []
    css.walkAtRules("media", (at: AtRule) => {
      if (!phone(at.params)) return
      at.walkRules((rule) => {
        if (rule.selectors.some((s) => s.includes(".ai-row-time")))
          rule.walkDecls((d) => void ((d.prop === "display" && d.value === "none") || (d.prop === "visibility" && d.value === "hidden") ? hidden.push(rule.selector) : 0))
      })
    })
    expect(hidden).toEqual([])
  })

  it("lays it out after the sentence, in a column of its own", () => {
    let columns = "", order = ""
    css.walkAtRules("media", (at: AtRule) => {
      if (!phone(at.params)) return
      at.walkRules(".ai-row", (r) => r.walkDecls("grid-template-columns", (d) => void (columns = d.value)))
      at.walkRules(".ai-row-time", (r) => r.walkDecls("order", (d) => void (order = d.value)))
    })
    expect(columns.split(/\s+(?![^(]*\))/)).toHaveLength(3)
    expect(Number(order)).toBeGreaterThan(0)
  })
})
