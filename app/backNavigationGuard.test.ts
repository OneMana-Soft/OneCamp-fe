// @vitest-environment node
import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"

// BACK NEVER TRAPS AND NEVER LEAVES (UX-REVIEW 7 Dec A25).
//
// /app pushed Home from the browser, an effect in a page that drew nothing:
// the history read /app, /app/home, so Back from Home came to /app and was
// pushed on to Home again. And a call's Leave asked window.history.length,
// which counts pages outside the app: opened from a notification in the
// installed app there was nothing behind it, window.close() is ignored for a
// window no script opened, and Leave did nothing; opened from an email in the
// same tab, Back left OneCamp. lib/navigation/back counts the app's own
// history and goes up a level when there is none (goBack).
//
// It fails when:
//   1. a page draws nothing and sends the visitor elsewhere from an effect
//      (router.push or replace in a useEffect of a page.tsx that returns
//      null): a page that only redirects calls next/navigation's redirect()
//      on the server;
//   2. anything outside lib/navigation/back reads the browser's history
//      length to decide where Back or Leave goes;
//   3. anything outside lib/navigation/back calls the router's back():
//      opened from a link there is nothing behind the page in the app, and
//      back() leaves it or does nothing. goBack goes back while the app has
//      somewhere to go and up to the page's parent when it hasn't.
// Its baseline is none. Rule 3 knows two calls, in files other lanes are
// changing (MAIN 18:5x 8 Dec): the forward page (uxa1-fe) and the search page
// (uxa3-fe, int-fe-wZ40x). The list only shrinks: a new call fails it, and so
// does a known one that is gone.

const ROOTS = ["app", "components", "context", "hooks", "lib", "store"]

/** Rule 3's known calls, file and call. Fix one and take its line out; never add one. */
const KNOWN_BACK_CALLS = ["app/app/search/page.tsx router.back()"]

describe("Back and Leave", () => {
  it("1. no page sends the visitor elsewhere from an effect", () => {
    const offenders: string[] = []
    for (const file of sourceFiles(["app"], /\/page\.tsx$/)) {
      const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      // The page itself: its default export. A page that draws something and moves on after a check of its
      // own (signed in, a callback's answer) isn't this; one that draws nothing and only moves on is.
      const page = sf.statements.find(
        (st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && !!st.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword),
      )
      if (!page?.body) continue
      const returns: ts.ReturnStatement[] = []
      const own = (node: ts.Node): void => {
        if (ts.isReturnStatement(node)) returns.push(node)
        if (!ts.isFunctionLike(node)) ts.forEachChild(node, own)
      }
      ts.forEachChild(page.body, own)
      if (!returns.every((r) => !r.expression || r.expression.kind === ts.SyntaxKind.NullKeyword)) continue
      const visit = (node: ts.Node, inEffect: boolean) => {
        const call = ts.isCallExpression(node) ? node.expression.getText(sf) : ""
        if (inEffect && /^router\.(push|replace)$/.test(call)) offenders.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${call} in an effect`)
        ts.forEachChild(node, (child) => visit(child, inEffect || /^(React\.)?use(Layout)?Effect$/.test(call)))
      }
      visit(page.body, false)
    }
    expect(offenders).toEqual([])
  })

  it("2. nothing but lib/navigation/back reads the history's length to go back", () => {
    const offenders: string[] = []
    for (const file of sourceFiles(ROOTS, /\.tsx?$/)) {
      if (file === "lib/navigation/back.ts") continue
      const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      // A file's own `history` (a list of changes) isn't the browser's.
      let ownHistory = false
      const declared = (node: ts.Node): void => {
        if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isIdentifier(node.name) && node.name.text === "history") ownHistory = true
        ts.forEachChild(node, declared)
      }
      declared(sf)
      const visit = (node: ts.Node) => {
        if (ts.isPropertyAccessExpression(node) && node.name.text === "length") {
          const of = node.expression.getText(sf)
          if (/^(window|globalThis|self)\.history$/.test(of) || (of === "history" && !ownHistory))
            offenders.push(`${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${node.getText(sf)}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(offenders).toEqual([])
  })

  it("3. nothing but lib/navigation/back calls the router's back()", () => {
    const calls: string[] = []
    for (const file of sourceFiles(ROOTS, /\.tsx?$/)) {
      if (file === "lib/navigation/back.ts") continue
      const text = readFileSync(file, "utf8")
      if (!text.includes(".back(")) continue
      const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
      const visit = (node: ts.Node) => {
        // A router by its name (router, appRouter, this.router): useRouter's and useAppRouter's back().
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "back") {
          const of = node.expression.expression
          const name = ts.isPropertyAccessExpression(of) ? of.name.text : ts.isIdentifier(of) ? of.text : ""
          if (/router$/i.test(name)) calls.push(`${file} ${node.getText(sf)}`)
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(calls.sort()).toEqual([...KNOWN_BACK_CALLS].sort())
  })
})
