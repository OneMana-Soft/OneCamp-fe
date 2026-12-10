import { existsSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { chainOf, dynamicImportRe, importRe, resolve, sourceOf, walk } from "../scripts/fluidity/reach.mjs"
import { sourceFiles } from "@/lib/testing/sourceFiles"

// General's read receipts card is a chunk of its own (app/app/admin/page.tsx
// dynamic()), and with it the join and leave lines switch (chat B28) and the
// policy switch hook it shares with the calendar permissions card. The card
// once imported the admin policies' path from services/workAccessService, a
// module the app shell loads: that edge moved the module into one more chunk
// group and re-cut 122 modules in 83 groups (slack11/h2f-regroupwhy2.txt).
// Handing the path and the save down from the admin page moved the edge to
// the page instead, which re-split the shared layout 26 -> 27 on 70 routes
// (slack11/READY-H2P.209.txt). So the path and the save live in a module of
// their own that only the lazy admin cards import, and the service keeps the
// shell's notices.
const CARD = "components/admin/ReadReceiptsPolicyCard.tsx"
const HOOK = "components/admin/usePolicySwitch.ts"
const SERVICE = "services/workAccessService.ts"
const POLICIES = "components/admin/adminPolicies.ts"
const PAGE = "app/app/admin/page.tsx"
const SHELL = "app/app/LayoutContent.tsx"
const ROOTS = ["app", "components", "context", "hooks", "lib", "services", "store", "types"]

const reach = (entries: string[], targets: string[]) => {
  const { files } = walk(entries) as { files: Map<string, string | null> }
  return targets.filter((p) => files.has(p)).map((p) => `${p}: ${chainOf(files, p)}`)
}

/** The source files whose code imports `target` (a type-only import ships nothing, so it isn't one). */
const importersOf = (target: string) =>
  sourceFiles(ROOTS, /\.(t|j)sx?$/).filter((f) =>
    [...sourceOf(f).matchAll(importRe), ...sourceOf(f).matchAll(dynamicImportRe)].some(([, spec]) => resolve(spec, f) === target),
  )

describe("the read receipts card", () => {
  it("imports nothing from the work access service, nor does its policy switch hook", () => {
    expect([CARD, HOOK, SERVICE, PAGE, SHELL].every((f) => existsSync(f))).toBe(true)
    expect(reach([CARD], [SERVICE])).toEqual([])
    expect(reach([HOOK], [SERVICE])).toEqual([])
  })

  it("leaves the admin page with no static edge into the service or the policies' module", () => {
    expect(reach([PAGE], [SERVICE, POLICIES])).toEqual([])
  })

  it("keeps the admin policies' path and save in one module only the lazy admin cards import", () => {
    expect(existsSync(POLICIES)).toBe(true)
    const importers = importersOf(POLICIES)
    expect(importers).toEqual(expect.arrayContaining([CARD, HOOK]))
    // docAdminService is the docs policies card's own service: only lazy admin cards import it.
    expect(importers.filter((f) => !f.startsWith("components/admin/"))).toEqual(["services/docAdminService.ts"])
    expect(importersOf("services/docAdminService.ts").filter((f) => !f.startsWith("components/admin/"))).toEqual([])
    // One copy: the path is written once, in that module.
    expect(sourceFiles(ROOTS, /\.(t|j)sx?$/).filter((f) => sourceOf(f).includes('"/admin/policies"'))).toEqual([POLICIES])
  })

  it("leaves the shell the service for its notices alone", () => {
    // The shell's admin banners (the members edit notice) load the service on every route.
    expect(reach([SHELL], [SERVICE])).toHaveLength(1)
    expect(reach([SHELL], [POLICIES])).toEqual([])
    expect(sourceOf(SERVICE)).not.toMatch(/\b(ADMIN_POLICIES_KEY|setWorkspacePolicy)\b/)
  })
})
