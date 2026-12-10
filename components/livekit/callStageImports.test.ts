import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

import { literalText, parseSource } from "@/lib/testing/importedCalls"

/**
 * CallStage stays out of the overlay buckets (zoom-05 C2, 18 Nov 2026).
 *
 * Sixteen groups read CallStage eagerly: the recording page, a guest's and a
 * room link's pages, every meet page and the call's own lazies. A module's
 * place in the chunks follows the set of groups that reach it, across the
 * whole build, so a static import here that those groups lacked moves that
 * module in every group that holds it. next/dynamic and the overlay mode did
 * exactly that: overlayMode left the overlay primitives' bucket in 106
 * places, and Radix Popper and the popover gained eight copies each. The
 * phone's captions sheet comes from callCaptions.tsx, which only the call's
 * own chunk reads, and VideoConference reaches both modules already.
 */
const STAGE = resolve(__dirname, "CallStage.tsx")

function staticImports(file: string): string[] {
  const sf = parseSource(file, readFileSync(file, "utf8"))
  return sf.statements
    .filter((s): s is ts.ImportDeclaration => ts.isImportDeclaration(s) && !s.importClause?.isTypeOnly)
    .map((s) => (s.moduleSpecifier as ts.StringLiteral).text)
}

/** Every module a file loads: its value imports and its import() calls. */
function loads(file: string): string[] {
  const sf = parseSource(file, readFileSync(file, "utf8"))
  const out = staticImports(file)
  const walk = (n: ts.Node) => {
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const spec = literalText(n.arguments[0])
      if (spec) out.push(spec)
    }
    ts.forEachChild(n, walk)
  }
  walk(sf)
  return out
}

describe("CallStage's imports", () => {
  it("leaves next/dynamic to the call's own chunk", () => {
    expect(staticImports(STAGE)).not.toContain("next/dynamic")
  })

  it("leaves the overlay mode to the call's own chunk", () => {
    expect(staticImports(STAGE)).not.toContain("@/components/ui/overlayMode")
  })
})

/*
 * No module gains a copy for C2 but the three MAIN accepted (zoom-05 C2, F-H, 18 Nov 2026). The call
 * reaches no sheet: a phone's captions details are the popover's bottom sheet (app/overlay.css 8), so
 * next/dynamic's loader, the sheet and Radix Dialog stay out of the call's chunks. The recording's
 * transcript panel reaches no publicApi: Export in a language reads a 429's Retry-After in the AI
 * edition's lazy poller (components/ai/transcriptTranslator), from the answer it already holds.
 */
describe("C2 adds no module to a context that never loaded it", () => {
  it("callCaptions.tsx imports neither next/dynamic nor components/ui/responsive-sheet", () => {
    const captions = loads(resolve(__dirname, "callCaptions.tsx"))
    expect(captions).not.toContain("next/dynamic")
    expect(captions).not.toContain("@/components/ui/responsive-sheet")
  })

  it("lib/calls/transcriptCorrect.ts imports neither services/publicApi nor lib/utils/apiError", () => {
    const correct = loads(resolve(__dirname, "../../lib/calls/transcriptCorrect.ts"))
    expect(correct).not.toContain("@/services/publicApi")
    expect(correct).not.toContain("@/lib/utils/apiError")
  })
})
