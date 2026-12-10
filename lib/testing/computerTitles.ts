import ts from "typescript"

/**
 * THE COMPUTER TITLES (BH1-P390), read for lib/testing/computerOnlyGuard.test.ts. A release gate runs every
 * spec again in a phone project (390 px, touch), and each context opened there inherits its touch. A test or
 * describe whose title says "computer" has to say how it gets a computer, or skip where the project is a
 * phone. Any one of these passes:
 *   1. it is marked: computerOnly() (e2e/devices.ts) runs in its body, or in a describe around it, for
 *      example from test.beforeEach;
 *   2. a test.use() in it, around it or at the file's top sets touch: screenUse(screen, …) or a `hasTouch`
 *      key, and in a `phone ? … : …` both branches set it;
 *   3. it opens its own context that sets touch, by the same test as 2: a newContext() given a screenUse(…)
 *      or a `hasTouch` key (one sized only by a `viewport` inherits the phone project's touch);
 *   4. it sits inside a describe whose title says "phone": a phone flow that names a computer;
 *   5. a loop over SCREENS passes its screen to screenUse() (2, 3) or its device to computerOnly(device) (1).
 * A title is read with its template holes filled from the loops around it, over arrays written in the file
 * or imported from a spec helper (e2e/screens.ts's SCREENS). A hole it can't fill stays "…". A hole read
 * through a choice (`phone ? "on a phone" : "on a computer"`) isn't filled.
 *
 * The sites that passed none of the rules when the guard came in, and passed at 390 by the flow's luck, are
 * on its frozen list by key (the file and its title path, never a line). The list only shrinks.
 */
export interface ComputerSite {
  /** "path:line" of the test( or test.describe( call. */
  place: string
  /** The first of its titles that says "computer". */
  title: string
  /** The file and its title path as written (holes kept as `${…}`), which a line's edits elsewhere don't move. */
  key: string
}

/** The source of the module that `from` names from `file`, or null when it isn't a file of the repo. */
export type ModuleText = (file: string, from: string) => string | null

const CALL = /^test(\.describe)?(\.(only|serial|parallel|fixme|skip|fail|slow))*$/
const COMPUTER = /computer/i

const unwrap = (n: ts.Node | undefined): ts.Node | undefined => {
  while (n && (ts.isAsExpression(n) || ts.isParenthesizedExpression(n) || ts.isSatisfiesExpression(n) || ts.isTypeAssertionExpression(n))) n = n.expression
  return n
}
const literal = (n: ts.Node | undefined): string | null => {
  n = unwrap(n)
  return n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isNumericLiteral(n)) ? n.text : null
}
const isFn = (n: ts.Node): n is ts.ArrowFunction | ts.FunctionExpression => ts.isArrowFunction(n) || ts.isFunctionExpression(n)

/** The const arrays a file writes at its top, by name. */
function topConsts(sf: ts.SourceFile): Map<string, ts.Node> {
  const out = new Map<string, ts.Node>()
  for (const s of sf.statements)
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer) out.set(d.name.text, d.initializer)
  return out
}

/** Every test or describe in the spec whose title says "computer" and that passes none of the rules above. */
export function unmarkedComputerSites(file: string, text: string, moduleText: ModuleText): ComputerSite[] {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const consts = topConsts(sf)
  const imports = new Map<string, { from: string; name: string }>()
  for (const s of sf.statements)
    if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && s.importClause?.namedBindings && ts.isNamedImports(s.importClause.namedBindings))
      for (const el of s.importClause.namedBindings.elements) imports.set(el.name.text, { from: s.moduleSpecifier.text, name: (el.propertyName ?? el.name).text })

  /** The elements of an array written here, or exported by a spec helper this file imports. */
  const arrayOf = (e: ts.Node | undefined): ts.Node[] | null => {
    e = unwrap(e)
    if (e && ts.isIdentifier(e)) {
      if (consts.has(e.text)) e = unwrap(consts.get(e.text))
      else if (imports.has(e.text)) {
        const { from, name } = imports.get(e.text)!
        const source = from.startsWith(".") ? moduleText(file, from) : null
        e = source === null ? undefined : unwrap(topConsts(ts.createSourceFile(from, source, ts.ScriptTarget.Latest, true)).get(name))
      }
    }
    return e && ts.isArrayLiteralExpression(e) ? e.elements.map((x) => unwrap(x)!) : null
  }
  /** What a name bound by `binding` takes from each element: the element, its [i] slot, or its { key } field. */
  const bound = (name: string, binding: ts.BindingName, elements: ts.Node[]): (ts.Node | undefined)[] | null => {
    if (ts.isIdentifier(binding)) return binding.text === name ? elements : null
    if (ts.isArrayBindingPattern(binding)) {
      const i = binding.elements.findIndex((b) => ts.isBindingElement(b) && ts.isIdentifier(b.name) && b.name.text === name)
      return i < 0 ? null : elements.map((x) => (ts.isArrayLiteralExpression(x) ? unwrap(x.elements[i]) : undefined))
    }
    const b = binding.elements.find((b) => ts.isIdentifier(b.name) && b.name.text === name)
    if (!b) return null
    const key = b.propertyName && ts.isIdentifier(b.propertyName) ? b.propertyName.text : name
    return elements.map((x) => field(x, key))
  }
  const field = (x: ts.Node | undefined, key: string): ts.Node | undefined => {
    if (!x || !ts.isObjectLiteralExpression(x)) return undefined
    // The element may sit in another file (an imported array): its name is read from its own text.
    const p = x.properties.find((p) => ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name) ? p.name.text : p.name.getText()) === key)
    return p && ts.isPropertyAssignment(p) ? unwrap(p.initializer) : undefined
  }
  /** The values a name takes from the loops around `at` (for…of, or .forEach/.map/.flatMap over an array), or null. */
  const loopValues = (at: ts.Node, name: string): (ts.Node | undefined)[] | null => {
    for (let n = at.parent; n; n = n.parent) {
      if (ts.isForOfStatement(n) && ts.isVariableDeclarationList(n.initializer)) {
        const els = arrayOf(n.expression)
        const v = els && bound(name, n.initializer.declarations[0].name, els)
        if (v) return v
      }
      if (isFn(n) && n.parameters[0] && ts.isCallExpression(n.parent) && ts.isPropertyAccessExpression(n.parent.expression) && /^(forEach|map|flatMap)$/.test(n.parent.expression.name.text)) {
        const els = arrayOf(n.parent.expression.expression)
        const v = els && bound(name, n.parameters[0].name, els)
        if (v) return v
      }
    }
    return null
  }
  /** What a template hole can read: a literal, a loop's name, or a field of one. */
  const holeNodes = (e: ts.Node | undefined): (ts.Node | undefined)[] => {
    e = unwrap(e)
    if (!e) return [undefined]
    if (literal(e) !== null) return [e]
    if (ts.isIdentifier(e)) return loopValues(e, e.text) ?? [undefined]
    if (ts.isPropertyAccessExpression(e)) return holeNodes(e.expression).map((x) => field(x, e.name.text))
    return [undefined]
  }
  const titles = (a: ts.Node | undefined): string[] | null => {
    a = unwrap(a)
    if (!a) return null
    if (literal(a) !== null) return [literal(a)!]
    if (!ts.isTemplateExpression(a)) return null
    let out = [a.head.text]
    for (const span of a.templateSpans) {
      const values = holeNodes(span.expression).map((x) => literal(x) ?? "…")
      out = out.flatMap((t) => values.map((v) => t + v + span.literal.text))
    }
    return [...new Set(out)]
  }

  const calleeOf = (n: ts.Node) => (ts.isCallExpression(n) ? n.expression.getText(sf) : "")
  const isSite = (n: ts.Node): n is ts.CallExpression => ts.isCallExpression(n) && CALL.test(calleeOf(n)) && n.arguments.some(isFn)
  const bodyOf = (n: ts.CallExpression) => [...n.arguments].reverse().find(isFn)!
  /** Each node in `root`, not going into another test's or describe's body. */
  const own = (root: ts.Node, visit: (n: ts.Node) => void) => {
    const go = (n: ts.Node) => {
      visit(n)
      if (n !== root && isSite(n)) return
      ts.forEachChild(n, go)
    }
    ts.forEachChild(root, go)
  }
  const calls = (root: ts.Node, deep: boolean, test: (c: ts.CallExpression) => boolean) => {
    let hit = false
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n) && test(n)) hit = true
    }
    if (deep) {
      const go = (n: ts.Node) => {
        visit(n)
        ts.forEachChild(n, go)
      }
      ts.forEachChild(root, go)
    } else own(root, visit)
    return hit
  }
  const isCall = (c: ts.CallExpression, name: string) => ts.isIdentifier(c.expression) && c.expression.text === name
  const setsTouch = (a: ts.Node | undefined): boolean => {
    a = unwrap(a)
    if (!a) return false
    if (ts.isCallExpression(a)) return isCall(a, "screenUse")
    if (ts.isConditionalExpression(a)) return setsTouch(a.whenTrue) && setsTouch(a.whenFalse)
    return ts.isObjectLiteralExpression(a) && a.properties.some((p) => (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) && p.name.getText(sf) === "hasTouch")
  }
  const usesTouch = (scope: ts.Node) => calls(scope, false, (c) => calleeOf(c) === "test.use" && setsTouch(c.arguments[0]))
  // A context sized only by a viewport inherits the phone project's touch, so it counts only when it sets touch.
  const opensContext = (c: ts.CallExpression) =>
    ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === "newContext" && setsTouch(c.arguments[0])

  const out: ComputerSite[] = []
  const go = (n: ts.Node) => {
    if (isSite(n)) {
      const said = (titles(n.arguments[0]) ?? []).filter((t) => COMPUTER.test(t))
      if (said.length && !passes(n)) out.push({ place: `${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`, title: said[0], key: keyOf(n) })
    }
    ts.forEachChild(n, go)
  }
  const passes = (site: ts.CallExpression): boolean => {
    const body = bodyOf(site)
    // 1. marked, here or in a describe around it; 2. a test.use here sets touch.
    if (calls(body, false, (c) => isCall(c, "computerOnly"))) return true
    if (usesTouch(body)) return true
    // 3. its own context, sized.
    if (calls(body, true, opensContext)) return true
    for (let n = site.parent; n; n = n.parent) {
      if (ts.isSourceFile(n)) return usesTouch(n)
      if (!isSite(n) || !calleeOf(n).startsWith("test.describe")) continue
      // 4. a phone flow; 1 and 2 from a describe around it.
      if (/phone/i.test(n.arguments[0].getText(sf))) return true
      if (calls(bodyOf(n), false, (c) => isCall(c, "computerOnly")) || usesTouch(bodyOf(n))) return true
    }
    return false
  }
  const written = (a: ts.Node) => {
    const t = unwrap(a)!
    return literal(t) ?? t.getText(sf).slice(1, -1)
  }
  const keyOf = (site: ts.CallExpression) => {
    const path = [written(site.arguments[0])]
    for (let n = site.parent; n; n = n.parent) if (isSite(n) && calleeOf(n).startsWith("test.describe")) path.unshift(written(n.arguments[0]))
    return [file, ...path].join(" › ")
  }
  go(sf)
  return out
}

/**
 * The sites against the frozen list of those let through, as multisets of keys: a site the list doesn't hold
 * (unlisted), and a key no site has any more (stale, to be taken off the list).
 */
export function againstKnown<S extends Pick<ComputerSite, "key">>(sites: S[], known: readonly string[]): { unlisted: S[]; stale: string[] } {
  const left = new Map<string, number>()
  for (const k of known) left.set(k, (left.get(k) ?? 0) + 1)
  const unlisted: S[] = []
  for (const site of sites) {
    const n = left.get(site.key) ?? 0
    if (n > 0) left.set(site.key, n - 1)
    else unlisted.push(site)
  }
  const stale = [...left].flatMap(([k, n]) => Array<string>(n).fill(k))
  return { unlisted, stale }
}
