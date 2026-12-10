import { describe, expect, it } from "vitest"
import { importRe, dynamicImportRe, resolve, sourceOf, reach, chainOf } from "../../scripts/fluidity/reach.mjs"
import { sourceFiles } from "@/lib/testing/sourceFiles"

// V-1515 (MAIN's condition on V-1461's size grant): every share dialog is a lazy chunk of its own, and Turbopack
// copies each module a chunk imports statically into that chunk. The invite input (components/dialog/shareParts.tsx)
// serves nine of them, so what its Invite row needs (the capability check, the invitation call, the address test,
// the invitation's words) shipped nine times over: ~16 KB gz of copies. The row is one lazy part
// (components/dialog/shareInviteRow.tsx), loaded only when a typed address finds no one, so those modules ship once.
// The invite input, and every file it reaches statically (the one walker the guards share), must not import them back.
const INPUT = "components/dialog/shareParts.tsx"
const ROW = "components/dialog/shareInviteRow.tsx"
const ROW_ONLY = [
  "hooks/useCapabilities.ts",
  "services/capabilityService.ts",
  "services/invitationService.ts",
  "lib/auth/inviteChips.ts",
  "components/invite/invitationWords.ts",
]

const staticImports = (file: string) =>
  [...sourceOf(file).matchAll(importRe)].map((m) => resolve(m[1], file)).filter((f): f is string => f !== null)

describe("the share dialogs' Invite row ships once", () => {
  it("the invite input and every file it reaches statically leave the row's modules to the row", () => {
    const files = reach([INPUT])
    expect(files.size).toBeGreaterThan(1)
    expect(ROW_ONLY.filter((f) => files.has(f)).map((f) => `${f}: ${chainOf(files, f)}`)).toEqual([])
  })

  it("the row is reached only by import(), from the invite input", () => {
    const files = sourceFiles(["app", "components", "hooks", "lib"], /\.tsx?$/)
    expect(files.filter((file) => staticImports(file).includes(ROW))).toEqual([])
    const lazily = [...sourceOf(INPUT).matchAll(dynamicImportRe)].map((m) => resolve(m[1], INPUT))
    expect(lazily).toContain(ROW)
  })

  it("the row doesn't import the invite input back", () => {
    expect(sourceFiles(["components"], /\.tsx?$/)).toContain(ROW)
    expect(staticImports(ROW)).not.toContain(INPUT)
  })
})
