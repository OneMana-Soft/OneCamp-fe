import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * AN ACT THAT TAKES SOMETHING AWAY, OR CHANGES WHAT OTHER PEOPLE MAY DO OR SEE, IS NEVER ONE TAP (UX review 7 Dec, A20).
 *
 * OpenCode's deep pass found these acts done by a single click or key, with no question first and no way back: a
 * team's admin crown, an AI provider's key cleared, a sidebar section deleted, a task moved a week with the tasks
 * waiting on it, a saved view deleted, a task unlinked from GitHub, the Inbox read at once. Each now either asks
 * (the app's confirm, through useConfirm or the UI slice's confirmAlert, its act in the confirm's onConfirm) or offers
 * Undo (services/restoreService offerUndo, or the app's toast with Undo, useUndoToast, held as offerUndo, in the
 * function that acts). This table names each act by the call that does it, in the file that calls it, and holds it there:
 *
 * - "confirm": every use of the act is inside an `onConfirm:`; a `safe` condition names the one path that is one tap
 *   on purpose (an `if (<safe>)` whose branch acts: WhoCanEdit gives edit at once, and asks only as it takes it).
 * - "undo": every use is inside a function that also calls offerUndo.
 * - "button": every use is in the onClick of the button with these words (AiScheduleDialog's two steps, MAIN CR 4909:
 *   a time is picked, then Send invitations sends it).
 *
 * A use is the act called, or handed on bare (onClick={act}); a declaration, a key, `x.act` and a hook's dependency
 * list are not. An entry with `calls` counts calls alone (RecordingsView reads `!!onDelete` to draw its bin), and
 * with `args` only calls whose arguments read so (TableMenus' onShare("private") asks; onShare("workspace") is one
 * tap). Every entry must find its act at least once, so a rename can't empty the table.
 */

type Act = {
  file: string
  act: string
  kind: "confirm" | "undo" | "button"
  /** Only calls count, and with `args` only those whose arguments, as written, are these (undefined: any). */
  calls?: boolean
  args?: (string | undefined)[]
  /** "confirm": the condition of the one path that acts at once. */
  safe?: string
  /** "button": the words of the button whose onClick acts. */
  button?: string
}

const ACTS: Act[] = [
  { file: "components/member/channelAITeammates.tsx", act: "save", kind: "confirm", safe: "!(opt.global && next)" },
  { file: "components/member/memberInfo.tsx", act: "handleMakeAdmin", kind: "confirm" },
  { file: "components/member/memberInfo.tsx", act: "handleRemoveAdmin", kind: "confirm" },
  { file: "components/table/WhoCanEdit.tsx", act: "commit", kind: "confirm", safe: "!narrows" },
  { file: "components/table/TableMenus.tsx", act: "onShare", kind: "confirm", args: ['"private"'] },
  { file: "components/admin/ai/ProviderEditor.tsx", act: "clearKey", kind: "confirm" },
  { file: "components/admin/ai/AuthorizedModelsSection.tsx", act: "handleRevoke", kind: "confirm" },
  { file: "components/project/ProjectRatesDialog.tsx", act: "stop", kind: "confirm" },
  { file: "components/ai/RescheduleDialog.tsx", act: "move", kind: "confirm" },
  { file: "components/ai/AiScheduleDialog.tsx", act: "create", kind: "button", button: "Send invitations" },
  { file: "components/navigationBar/sections/SectionMenus.tsx", act: "deleteSection", kind: "confirm" },
  { file: "components/project/ProjectsWorkload.tsx", act: "moveLater", kind: "confirm" },
  { file: "components/task/savedTaskViews.tsx", act: "remove", kind: "confirm" },
  { file: "components/task/viewActions.tsx", act: "remove", kind: "confirm" },
  { file: "components/task/taskGitHubSection.tsx", act: "onUnlink", kind: "confirm" },
  { file: "components/activity/activityListTabs.tsx", act: "readAllThreads", kind: "confirm" },
  { file: "components/ai/ComposerAIButton.tsx", act: "onResult", kind: "undo" },
  { file: "components/recording/RecordingsView.tsx", act: "onDelete", kind: "undo", calls: true },
  { file: "components/activity/activityListTabs.tsx", act: "mark", kind: "undo", args: [undefined, "true"] },
  { file: "components/entityLink/LinkedItemsSection.tsx", act: "onRemove", kind: "undo" },
]

const DEPS_HOOKS = new Set(["useCallback", "useMemo", "useEffect", "useLayoutEffect"])
const same = (a: string) => a.replace(/\s+/g, " ").trim()

/** Whether `id` is a name being declared or a key, not a use of the act. */
function declaresOrKeys(id: ts.Identifier): boolean {
  const p = id.parent
  return (
    ((ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p) || ts.isPropertySignature(p) || ts.isPropertyDeclaration(p)) && p.name === id) ||
    (ts.isBindingElement(p) && (p.name === id || p.propertyName === id)) ||
    (ts.isPropertyAssignment(p) && p.name === id) ||
    (ts.isPropertyAccessExpression(p) && p.name === id) ||
    (ts.isJsxAttribute(p) && p.name === id) ||
    ts.isImportSpecifier(p) ||
    ts.isImportClause(p)
  )
}

/** Whether `n` sits in a hook's dependency list (useCallback(fn, [act])). */
function inDeps(n: ts.Node): boolean {
  for (let c: ts.Node = n; c.parent; c = c.parent) {
    const p = c.parent
    if (ts.isArrayLiteralExpression(c) && ts.isCallExpression(p) && p.arguments[1] === c && DEPS_HOOKS.has(p.expression.getText())) return true
    if (ts.isBlock(c) || ts.isSourceFile(c)) return false
  }
  return false
}

const isFunction = (n: ts.Node): n is ts.FunctionLikeDeclaration =>
  ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)

function callsOfferUndo(fn: ts.Node): boolean {
  let found = false
  const walk = (n: ts.Node): void => {
    if (found) return
    if (ts.isCallExpression(n)) {
      const e = n.expression
      if ((ts.isIdentifier(e) && e.text === "offerUndo") || (ts.isPropertyAccessExpression(e) && e.name.text === "offerUndo")) found = true
    }
    n.forEachChild(walk)
  }
  walk(fn)
  return found
}

/** The words a JSX element shows, its text children joined. */
const jsxWords = (el: ts.JsxElement): string =>
  same(el.children.filter(ts.isJsxText).map((t) => t.text).join(" "))

/** A function no other function holds: the component or hook itself. */
const outermost = (f: ts.Node): boolean => {
  for (let p = f.parent; p; p = p.parent) if (isFunction(p)) return false
  return true
}
/** The function the use sits in, nearest first. */
const innermost = (n: ts.Node): ts.Node | undefined => {
  for (let c: ts.Node | undefined = n; c; c = c.parent) if (isFunction(c)) return c
  return undefined
}

/** Why one use of the act breaks its rule, or null. */
function breaks(use: ts.Node, entry: Act): string | null {
  for (let c: ts.Node = use; c.parent; c = c.parent) {
    const p = c.parent
    if (entry.kind === "confirm") {
      if (ts.isPropertyAssignment(p) && p.initializer === c && p.name.getText() === "onConfirm") return null
      if (entry.safe && ts.isIfStatement(p) && p.thenStatement === c && same(p.expression.getText()) === same(entry.safe)) return null
    }
    // An Undo is the act's own function's, or one that holds it, short of the
    // component: the component offering Undo elsewhere (another handler's) let
    // a one-tap act with none by (CODE-REVIEWER-893 M1, LinkedItemsSection).
    if (entry.kind === "undo" && isFunction(c) && c !== innermost(use) && outermost(c)) break
    if (entry.kind === "undo" && isFunction(c) && callsOfferUndo(c)) return null
    if (entry.kind === "button" && ts.isJsxAttribute(p) && p.name.getText() === "onClick") {
      const el = p.parent.parent.parent
      if (ts.isJsxElement(el) && jsxWords(el) === entry.button) return null
    }
  }
  return entry.kind === "confirm" ? "acts outside a confirm's onConfirm" : entry.kind === "undo" ? "acts in a function that offers no Undo" : `acts outside the "${entry.button}" button`
}

/** Each use of the entry's act in `source`, with what it breaks: { line, why } (why null: kept). */
function usesOf(source: string, entry: Act, name = entry.file): { line: number; why: string | null }[] {
  const sf = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: { line: number; why: string | null }[] = []
  const walk = (n: ts.Node): void => {
    if (ts.isIdentifier(n) && n.text === entry.act && !declaresOrKeys(n) && !inDeps(n)) {
      const call = ts.isCallExpression(n.parent) && n.parent.expression === n ? n.parent : null
      const counted = !(entry.calls || entry.args) || (call && (entry.args ?? []).every((a, i) => a === undefined || same(call.arguments[i]?.getText() ?? "") === a))
      if (counted) out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1, why: breaks(call ?? n, entry) })
    }
    n.forEachChild(walk)
  }
  walk(sf)
  return out
}

describe("one-tap acts", () => {
  it("each named act asks first, offers Undo, or waits for its button", () => {
    const offenders: string[] = []
    for (const entry of ACTS) {
      const uses = usesOf(readFileSync(entry.file, "utf8"), entry)
      if (uses.length === 0) offenders.push(`${entry.file}: ${entry.act} not found (renamed? move its line)`)
      for (const u of uses) if (u.why) offenders.push(`${entry.file}:${u.line} ${entry.act} ${u.why}`)
    }
    expect(offenders, offenders.join("\n")).toEqual([])
  })

  // The guard bites: each shape it must catch, and each it must let by.
  const confirmAct: Act = { file: "x.tsx", act: "drop", kind: "confirm", safe: "!narrows" }
  it.each([
    ["a direct call", `const f = () => drop(1)`, [2]],
    ["a bare handler", `const el = <Button onClick={drop}>Delete</Button>`, [2]],
    ["a call in onClick beside a confirm", `const f = () => { confirm({ title: "x", onConfirm: () => drop(1) }); drop(2) }`, [2]],
    ["a one-tap path under another condition", `const f = () => { if (!wide) return void drop(1) }`, [2]],
  ])("flags %s", (_, body, lines) => {
    const flagged = usesOf(`\n${body}\n`, confirmAct).filter((u) => u.why).map((u) => u.line)
    expect(flagged).toEqual(lines)
  })
  it.each([
    ["inside onConfirm", `const f = () => confirm({ title: "x", onConfirm: () => drop(1) })`],
    ["handed to onConfirm", `const f = () => confirm({ title: "x", onConfirm: drop })`],
    ["the safe path", `const f = () => { if (!narrows) return void drop(1) }`],
    ["its declaration and a dependency list", `const drop = useCallback(() => {}, []); const g = useCallback(() => confirm({ onConfirm: drop }), [drop])`],
    ["another object's key", `const o = { drop: 1 }; const v = o.drop`],
  ])("lets by %s", (_, body) => {
    expect(usesOf(`\n${body}\n`, confirmAct).filter((u) => u.why)).toEqual([])
  })
  it("holds an Undo act to a function that offers Undo, and a button act to its button", () => {
    const undoAct: Act = { file: "x.tsx", act: "mark", kind: "undo", args: [undefined, "true"] }
    const undo = `\nconst all = () => { mark(keys, true); void import("x").then((m) => m.offerUndo("Marked", async () => mark(keys, false))) }\nconst one = () => mark(keys, true)\nconst row = () => mark(keys, false)\n`
    expect(usesOf(undo, undoAct).map((u) => [u.line, !!u.why])).toEqual([[2, false], [3, true]])
    // A component's handler with no Undo, beside one that offers it, is flagged; the act in the
    // component's own body beside its Undo is not.
    const inComponent = `\nfunction List() {\n  const a = () => { mark(k, true); offerUndo("x", u) }\n  const b = () => mark(k, true)\n  mark(k, true); offerUndo("y", u)\n}\n`
    expect(usesOf(inComponent, undoAct).map((u) => [u.line, !!u.why])).toEqual([[3, false], [4, true], [5, false]])
    const buttonAct: Act = { file: "x.tsx", act: "create", kind: "button", button: "Send invitations" }
    const button = `\nconst a = <Button onClick={() => create(c)}>Send invitations</Button>\nconst b = <Button onClick={() => create(c)}>Pick</Button>\n`
    expect(usesOf(button, buttonAct).map((u) => [u.line, !!u.why])).toEqual([[2, false], [3, true]])
  })
})
