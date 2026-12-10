import { readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

// A button a form draws says its type (BUTTONTYPE-1, 9 Dec).
//
// A <button> with no type is its form's submit button, and the house Button
// (components/ui/button) sets none, so it is one too: a press runs the form's
// onSubmit. Twice on 9 Dec a press did what the form does, not what the button
// says: the shared Try again in New task's status menu sent the new task's form,
// and a saved view's bin in the phone's filter sheet applied the ticks not yet
// applied and closed the sheet under the ask it had opened. So every <button>
// and house <Button> that a <form> can draw states its type: type="button" for
// a press that does its own thing, type="submit" for the one that sends.
//
// What a form can draw is read from the code, not listed: a <form>'s children,
// and from there whatever they render, followed to any depth, through other
// files' exports (re-exports and next/dynamic's import() too), and through the
// values, local functions and elements a render reads (renderTabContent(),
// {footer}, tryAgain(...)): a component by what it returns. A form drawn around
// its component's own children or props reaches what each of that component's
// callers passes in. An on* handler draws nothing in place and is not read; a
// portal is not a cut, for a portal is one prop away (New task's menus are
// drawn in place, portalled={false}), and the type costs bytes, not behaviour.
// A Button asChild draws its child, which is read as itself; a Radix trigger's
// type, given through asChild, is not seen where the button is written, so the
// button says its own. A house piece (components/ui) can be drawn by any form,
// today's or the next: every button it draws itself says its type. No file is
// excused: the list of buttons with no type a form can draw is empty.
//
// The same press has a second door: a form drawn, in React's tree, inside
// another. React carries a submit up that tree, through a portal too, so a
// dialog's own form sent the form that drew the dialog as well (CODE-REVIEWER-894,
// 9 Dec): Add widget in the phone's filter sheet applied the filters and closed
// it, Custom repeat's Done made New event's event with the rule from before. The
// house DialogContent and DrawerContent stop a submit at their edge, so a form a
// form's walk reaches is drawn inside an element that stops a submit (one of
// those, or a piece that draws its children in one), or stops its own (a saved
// view's name, drawn in the filter sheet's form itself). The list of the others
// is empty too.

const ROOT = join(__dirname, "..")
const DIRS = ["app", "components", "hooks", "lib", "context"]
const HOUSE_BUTTON = "components/ui/button.tsx"
const HOUSE_DIR = "components/ui/"

type Read = (file: string) => string | undefined
type Mod = { file: string; sf: ts.SourceFile }
type Found = { kind: "node"; node: ts.Node; file: string } | { kind: "import"; file: string; module: string; name: string } | { kind: "param"; fn: ts.Node; param: ts.ParameterDeclaration; file: string }

function bindsName(name: ts.BindingName, text: string): boolean {
  if (ts.isIdentifier(name)) return name.text === text
  return name.elements.some((e) => !ts.isOmittedExpression(e) && bindsName(e.name, text))
}

const isFn = (n: ts.Node): n is ts.FunctionLikeDeclaration & ts.Node =>
  ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n) || ts.isMethodDeclaration(n) || ts.isGetAccessorDeclaration(n) || ts.isConstructorDeclaration(n)

/**
 * What a form can draw that sends it: the buttons with no type, and the forms
 * drawn in it whose submit reaches it. "file:line" -> what draws it ("the form
 * at file:line", or a house piece).
 */
function readForms(files: string[], read: Read): { buttons: Map<string, string>; forms: Map<string, string> } {
  const mods = new Map<string, Mod | null>()
  // Walked once outside a submit's edge, and once inside one (a form there is stopped): the first walk wins neither.
  const walked = new Set<ts.Node>()
  const walkedIn = new Set<ts.Node>()
  const exported = new Set<string>()
  const exportedIn = new Set<string>()
  const found = new Map<string, string>()
  const forms = new Map<string, string>()
  let inEdge = false
  const houseButtons = new Map<string, Set<string>>()
  let origin = ""
  let anchorFns = new Set<ts.Node>()
  const reverse: { fn: ts.Node; prop: string; file: string; origin: string; inEdge: boolean }[] = []
  /** Walked already: outside an edge, or inside one while this walk is inside one too. */
  const was = <T>(n: T, out: Set<T>, inside: Set<T>) => out.has(n) || (inEdge && inside.has(n))
  const mark = <T>(n: T, out: Set<T>, inside: Set<T>) => void (inEdge ? inside : out).add(n)

  const mod = (file: string): Mod | undefined => {
    if (!mods.has(file)) {
      const src = read(file)
      mods.set(file, src === undefined ? null : { file, sf: ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS) })
    }
    return mods.get(file) ?? undefined
  }
  const resolve = (from: string, spec: string): string | undefined => {
    const base = spec.startsWith("@/") ? spec.slice(2) : spec.startsWith(".") ? join(dirname(from), spec) : undefined
    if (base === undefined) return undefined
    return [`${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`, base].find((c) => /\.tsx?$/.test(c) && read(c) !== undefined)
  }
  const lineOf = (file: string, n: ts.Node) => `${file}:${mod(file)!.sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`

  /** A name declared among these statements: a function, class, variable or import. */
  const declaredIn = (stmts: readonly ts.Statement[], text: string, file: string): Found | undefined => {
    for (const s of stmts) {
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name?.text === text) return { kind: "node", node: s, file }
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (bindsName(d.name, text)) return { kind: "node", node: d, file }
      if (ts.isImportDeclaration(s) && s.importClause && !s.importClause.isTypeOnly && ts.isStringLiteral(s.moduleSpecifier)) {
        const c = s.importClause
        const from = s.moduleSpecifier.text
        if (c.name?.text === text) return { kind: "import", file, module: from, name: "default" }
        const nb = c.namedBindings
        if (nb && ts.isNamespaceImport(nb) && nb.name.text === text) return { kind: "import", file, module: from, name: "*" }
        if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) if (!el.isTypeOnly && el.name.text === text) return { kind: "import", file, module: from, name: (el.propertyName ?? el.name).text }
      }
    }
    return undefined
  }

  /** Where a name a render reads is declared, by its scopes outwards. */
  const lookup = (id: ts.Identifier, file: string): Found | undefined => {
    const text = id.text
    for (let n: ts.Node | undefined = id.parent; n; n = n.parent) {
      if (ts.isBlock(n) || ts.isSourceFile(n) || ts.isModuleBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n)) {
        const hit = declaredIn(n.statements, text, file)
        if (hit) return hit
      }
      if (isFn(n)) {
        if (ts.isFunctionExpression(n) && n.name?.text === text) return { kind: "node", node: n, file }
        const param = n.parameters.find((p) => bindsName(p.name, text))
        if (param) return { kind: "param", fn: n, param, file }
      }
      if ((ts.isForOfStatement(n) || ts.isForInStatement(n) || ts.isForStatement(n)) && n.initializer && ts.isVariableDeclarationList(n.initializer) && n.initializer.declarations.some((d) => bindsName(d.name, text))) return undefined
      if (ts.isCatchClause(n) && n.variableDeclaration && bindsName(n.variableDeclaration.name, text)) return undefined
    }
    return undefined
  }

  /** An identifier that reads a value (not a property's, a declaration's or an attribute's name). */
  const isRef = (id: ts.Identifier): boolean => {
    const p = id.parent as ts.Node & { name?: ts.Node; propertyName?: ts.Node; tagName?: ts.Node }
    if (ts.isJsxOpeningElement(p) || ts.isJsxSelfClosingElement(p)) return p.tagName !== id || /^[A-Z_$]/.test(id.text)
    if (ts.isJsxClosingElement(p) || ts.isJsxAttribute(p)) return false
    if (ts.isShorthandPropertyAssignment(p)) return true
    return p.name !== id && p.propertyName !== id
  }

  const houseButton = (file: string): Set<string> => {
    let names = houseButtons.get(file)
    if (!names) {
      names = new Set()
      for (const s of mod(file)!.sf.statements) {
        if (!ts.isImportDeclaration(s) || !ts.isStringLiteral(s.moduleSpecifier) || resolve(file, s.moduleSpecifier.text) !== HOUSE_BUTTON) continue
        const nb = s.importClause?.namedBindings
        if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) if ((el.propertyName ?? el.name).text === "Button") names.add(el.name.text)
      }
      houseButtons.set(file, names)
    }
    return names
  }

  /** A tag's value that can be "button". */
  const says = (e: ts.Expression | undefined): boolean =>
    !!e && ((ts.isStringLiteral(e) && e.text === "button") || (ts.isConditionalExpression(e) && (says(e.whenTrue) || says(e.whenFalse))) || (ts.isParenthesizedExpression(e) && says(e.expression)))
  /** A local tag's value: const Comp = asChild ? Slot : "button". */
  const tagValue = (tag: ts.Identifier, file: string): ts.Expression | undefined => {
    const d = lookup(tag, file)
    let init = d?.kind === "node" && ts.isVariableDeclaration(d.node) ? d.node.initializer : undefined
    while (init && ts.isParenthesizedExpression(init)) init = init.expression
    return init
  }
  /** A local tag that can be "button": const Comp = asChild ? Slot : "button". */
  const buttonTag = (tag: ts.Identifier, file: string): boolean => {
    if (tag.text === "button" || houseButton(file).has(tag.text)) return true
    return /^[A-Z]/.test(tag.text) && says(tagValue(tag, file))
  }
  /**
   * A type that is, or can be, undefined says none: the submit's. And over a
   * Slot an undefined type is not nothing: Slot keeps the key, over its
   * child's own type="button" (the tooltip's trigger around a Radix one's,
   * CODE-REVIEWER-894).
   */
  const canBeUndefined = (e: ts.Expression | undefined): boolean =>
    !!e && ((ts.isIdentifier(e) && e.text === "undefined") || ts.isVoidExpression(e) || (ts.isConditionalExpression(e) && (canBeUndefined(e.whenTrue) || canBeUndefined(e.whenFalse))) || (ts.isParenthesizedExpression(e) && canBeUndefined(e.expression)))
  /**
   * A spread that sets the type: {...{ type: "button", … }}, or a local object
   * that does. Beside a tag that is a button on one side of a condition
   * (asChild ? Slot : "button"), a spread on the same condition may say none
   * where the tag is the Slot, the child saying its own:
   * {...(asChild ? {} : { type: "button" })}.
   */
  const spreadsType = (a: ts.JsxAttributeLike, file: string, tag: ts.Expression | undefined): boolean => {
    if (!ts.isJsxSpreadAttribute(a)) return false
    const same = tag && ts.isConditionalExpression(tag) ? tag : undefined
    const hasType = (e: ts.Expression | undefined): boolean => {
      if (!e) return false
      if (ts.isParenthesizedExpression(e)) return hasType(e.expression)
      if (ts.isObjectLiteralExpression(e)) return e.properties.some((p) => p.name?.getText() === "type" && !(ts.isPropertyAssignment(p) && canBeUndefined(p.initializer)))
      if (!ts.isConditionalExpression(e)) return false
      const t = same && same.condition.getText() === e.condition.getText() ? same : undefined
      return (hasType(e.whenTrue) || (!!t && !says(t.whenTrue))) && (hasType(e.whenFalse) || (!!t && !says(t.whenFalse)))
    }
    if (hasType(a.expression)) return true
    const d = ts.isIdentifier(a.expression) ? lookup(a.expression, file) : undefined
    return d?.kind === "node" && ts.isVariableDeclaration(d.node) && hasType(d.node.initializer)
  }

  const callsStop = (n: ts.Node): boolean =>
    (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "stopPropagation") || !!n.forEachChild(callsStop)
  /** An element whose onSubmit stops the submit: in place, or by the local function it names (savedTaskViews' onSave). */
  const stopsSubmit = (n: ts.JsxOpeningLikeElement, file: string): boolean => {
    const a = n.attributes.properties.find((p): p is ts.JsxAttribute => ts.isJsxAttribute(p) && p.name.getText() === "onSubmit")
    const e = a?.initializer && ts.isJsxExpression(a.initializer) ? a.initializer.expression : undefined
    if (!e) return false
    const d = ts.isIdentifier(e) ? lookup(e, file) : undefined
    return callsStop(e) || (d?.kind === "node" && callsStop(d.node))
  }
  /**
   * A component that draws its children inside an element that stops a
   * submit: the house dialog's and sheet's content, and a piece that draws its
   * children in one (a responsive dialog in the house dialog's content).
   */
  const edgeOf = new Map<ts.Node, boolean>()
  const edges = (tag: ts.JsxTagNameExpression, file: string): boolean => {
    if (!ts.isIdentifier(tag) || !/^[A-Z]/.test(tag.text)) return false
    const d = lookup(tag, file)
    const t = d?.kind === "import" && d.name !== "*" ? resolve(file, d.module) : undefined
    const decls = d?.kind === "node" ? [d] : d?.kind === "import" && t ? exportsOf(t, d.name) : []
    return decls.some((x) => {
      if (x.kind !== "node") return false
      if (!edgeOf.has(x.node)) {
        edgeOf.set(x.node, false)
        const around = (n: ts.Node): boolean =>
          (ts.isJsxElement(n) && stopsAround(n.openingElement, x.file) && readsChildren(n)) || (ts.isJsxSelfClosingElement(n) && stopsAround(n, x.file) && readsChildren(n)) || !!n.forEachChild(around)
        edgeOf.set(x.node, around(x.node))
      }
      return edgeOf.get(x.node)!
    })
  }
  const readsChildren = (n: ts.Node): boolean => (ts.isIdentifier(n) && n.text === "children") || ts.isJsxSpreadAttribute(n) || !!n.forEachChild(readsChildren)
  const stopsAround = (n: ts.JsxOpeningLikeElement, file: string) => stopsSubmit(n, file) || edges(n.tagName, file)

  /** A button drawn with no type, unless it is asChild (it draws its child, read as itself). */
  const element = (n: ts.JsxOpeningElement | ts.JsxSelfClosingElement, file: string) => {
    // The house Button is read where it is drawn: each draw says its type (its own default stays the submit's).
    if (file === HOUSE_BUTTON || !ts.isIdentifier(n.tagName) || !buttonTag(n.tagName, file)) return
    const attr = (name: string) => n.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === name)
    const type = attr("type")?.initializer
    const tag = n.tagName.text === "button" ? undefined : tagValue(n.tagName, file)
    if ((type && !(ts.isJsxExpression(type) && canBeUndefined(type.expression))) || n.attributes.properties.some((a) => spreadsType(a, file, tag))) return
    const asChild = attr("asChild")
    if (asChild && (!asChild.initializer || asChild.initializer.getText() !== "{false}")) return
    const at = lineOf(file, n)
    if (!found.has(at)) found.set(at, origin)
  }

  /** The declarations a module exports under a name: "default" for its default. */
  const exportsOf = (target: string, name: string, out: Found[] = [], seen = new Set<string>()): Found[] => {
    const key = `${target}#${name}`
    const m = mod(target)
    if (!m || seen.has(key)) return out
    seen.add(key)
    for (const s of m.sf.statements) {
      const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) ?? [] : []
      const isExport = mods.some((x) => x.kind === ts.SyntaxKind.ExportKeyword)
      const isDefault = mods.some((x) => x.kind === ts.SyntaxKind.DefaultKeyword)
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && isExport && (isDefault ? name === "default" : s.name?.text === name)) out.push({ kind: "node", node: s, file: target })
      if (ts.isVariableStatement(s) && isExport) for (const d of s.declarationList.declarations) if (bindsName(d.name, name)) out.push({ kind: "node", node: d, file: target })
      if (ts.isExportAssignment(s) && !s.isExportEquals && name === "default") out.push({ kind: "node", node: s.expression, file: target })
      if (ts.isExportDeclaration(s) && !s.isTypeOnly) {
        const from = s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) ? resolve(target, s.moduleSpecifier.text) : undefined
        if (!s.exportClause) {
          if (from) exportsOf(from, name, out, seen)
        } else if (ts.isNamedExports(s.exportClause)) {
          for (const el of s.exportClause.elements) {
            if (el.isTypeOnly || el.name.text !== name) continue
            const local = (el.propertyName ?? el.name).text
            if (s.moduleSpecifier) {
              if (from) exportsOf(from, local, out, seen)
            } else {
              const hit = declaredIn(m.sf.statements, local, target)
              if (hit?.kind === "import") {
                const t = resolve(target, hit.module)
                if (t && hit.name !== "*") exportsOf(t, hit.name, out, seen)
              } else if (hit) out.push(hit)
            }
          }
        }
      }
    }
    return out
  }

  /** Every name a module exports: what a lazy import that names none can take (lazyView's (m) => <m.X />, parts().then((m) => m.X)). */
  const exportNamesOf = (from: string, spec: string): string[] => {
    const t = resolve(from, spec)
    const m = t ? mod(t) : undefined
    const out = new Set<string>(["default"])
    if (!m) return [...out]
    for (const s of m.sf.statements) {
      if (ts.isExportDeclaration(s) && !s.isTypeOnly && s.exportClause && ts.isNamedExports(s.exportClause)) for (const el of s.exportClause.elements) out.add(el.name.text)
      const mods = ts.canHaveModifiers(s) ? ts.getModifiers(s) ?? [] : []
      if (!mods.some((x) => x.kind === ts.SyntaxKind.ExportKeyword)) continue
      if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name) out.add(s.name.text)
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) out.add(d.name.text)
    }
    return [...out]
  }

  const followExport = (from: string, spec: string, name: string) => {
    const target = resolve(from, spec)
    if (!target || was(`${target}#${name}`, exported, exportedIn)) return
    mark(`${target}#${name}`, exported, exportedIn)
    for (const d of exportsOf(target, name)) if (d.kind === "node") walkDecl(d.node, d.file)
  }

  const follow = (id: ts.Identifier, file: string) => {
    const d = lookup(id, file)
    if (!d) return
    if (d.kind === "node") return walkDecl(d.node, file)
    if (d.kind === "import") {
      if (d.name !== "*") return followExport(file, d.module, d.name)
      const p = id.parent
      if (ts.isPropertyAccessExpression(p) && p.expression === id) followExport(file, d.module, p.name.text)
      return
    }
    // A prop of the component that draws the form: what each of its callers passes in.
    if (!anchorFns.has(d.fn)) return
    let prop: string | undefined
    if (ts.isIdentifier(d.param.name)) {
      const p = id.parent
      prop = ts.isPropertyAccessExpression(p) && p.expression === id ? p.name.text : undefined
    } else if (ts.isObjectBindingPattern(d.param.name)) {
      const el = d.param.name.elements.find((e) => ts.isIdentifier(e.name) && e.name.text === id.text)
      if (el) prop = (el.propertyName ?? el.name).getText()
    }
    if (prop) reverse.push({ fn: d.fn, prop, file, origin, inEdge })
  }

  /** What a function draws: what it returns. */
  const walkFn = (fn: ts.FunctionLikeDeclaration, file: string) => {
    if (was(fn, walked, walkedIn)) return
    mark(fn, walked, walkedIn)
    const body = fn.body
    if (!body) return
    if (!ts.isBlock(body)) return walkRender(body, file)
    const returns: ts.Expression[] = []
    const collect = (n: ts.Node) => {
      if (isFn(n) || ts.isClassLike(n)) return
      if (ts.isReturnStatement(n) && n.expression) returns.push(n.expression)
      n.forEachChild(collect)
    }
    body.forEachChild(collect)
    for (const r of returns) walkRender(r, file)
  }

  const walkDecl = (node: ts.Node, file: string) => {
    if (isFn(node)) return walkFn(node, file)
    if (was(node, walked, walkedIn)) return
    mark(node, walked, walkedIn)
    if (ts.isClassDeclaration(node)) {
      for (const m of node.members) if (ts.isMethodDeclaration(m) && m.name.getText() === "render") walkFn(m, file)
      return
    }
    if (ts.isVariableDeclaration(node)) {
      if (node.initializer) walkRender(node.initializer, file)
      // let body; if (…) body = <A /> else body = <B />
      if (ts.isIdentifier(node.name) && !(node.parent.flags & ts.NodeFlags.Const)) {
        const text = node.name.text
        const scope = node.parent.parent.parent
        const assigns = (n: ts.Node) => {
          if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isIdentifier(n.left) && n.left.text === text) walkRender(n.right, file)
          n.forEachChild(assigns)
        }
        if (scope) scope.forEachChild(assigns)
      }
      return
    }
    walkRender(node, file)
  }

  /** Every element, value and render a piece of JSX (or an expression it reads) draws. */
  const walkRender = (node: ts.Node, file: string) => {
    const visit = (n: ts.Node): void => {
      if (ts.isTypeNode(n) && !ts.isExpressionWithTypeArguments(n)) return
      if (ts.isJsxAttribute(n) && /^on[A-Z]/.test(n.name.getText())) return
      if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) return walkFn(n, file)
      if (ts.isJsxClosingElement(n)) return
      // Inside an element that stops a submit, a form's submit reaches no form outside it.
      if (ts.isJsxElement(n) && !inEdge && stopsAround(n.openingElement, file)) {
        visit(n.openingElement)
        inEdge = true
        n.children.forEach(visit)
        inEdge = false
        return
      }
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
        element(n, file)
        if (!inEdge && ts.isIdentifier(n.tagName) && n.tagName.text === "form" && !stopsSubmit(n, file) && !forms.has(lineOf(file, n))) forms.set(lineOf(file, n), origin)
      }
      if (ts.isIdentifier(n)) {
        if (isRef(n)) follow(n, file)
        return
      }
      // import("./x").then((m) => m.Y), as next/dynamic and lazy load a component
      if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword && n.arguments[0] && ts.isStringLiteral(n.arguments[0])) {
        const spec = n.arguments[0].text
        const then = n.parent && ts.isPropertyAccessExpression(n.parent) && n.parent.name.text === "then" && ts.isCallExpression(n.parent.parent) ? n.parent.parent : undefined
        const names = new Set<string>()
        const cb = then?.arguments[0]
        if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && cb.parameters[0] && ts.isIdentifier(cb.parameters[0].name)) {
          const m = cb.parameters[0].name.text
          const names_ = (x: ts.Node) => {
            if (ts.isPropertyAccessExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === m) names.add(x.name.text)
            x.forEachChild(names_)
          }
          names_(cb.body)
        }
        // No .then naming what it takes (lazyChunk's and lazyView's (m) => <m.X />, a lazyPart's parts().then((m) => m.X), the .then on parts()): every export (CODE-REVIEWER-894).
        for (const name of names.size ? names : exportNamesOf(file, spec)) followExport(file, spec, name)
        return
      }
      n.forEachChild(visit)
    }
    visit(node)
  }

  const fnsAround = (n: ts.Node) => {
    const fns = new Set<ts.Node>()
    for (let p: ts.Node | undefined = n.parent; p; p = p.parent) if (isFn(p)) fns.add(p)
    return fns
  }
  const region = (el: ts.JsxElement, file: string, from: string) => {
    origin = `the form at ${from}`
    inEdge = false
    anchorFns = fnsAround(el)
    for (const c of el.children) walkRender(c, file)
  }

  for (const file of files) {
    const m = mod(file)
    if (!m || !/<form[\s>]/.test(m.sf.text)) continue
    const visit = (n: ts.Node) => {
      if (ts.isJsxElement(n) && ts.isIdentifier(n.openingElement.tagName) && n.openingElement.tagName.text === "form") region(n, file, lineOf(file, n))
      n.forEachChild(visit)
    }
    visit(m.sf)
  }

  // A house piece (components/ui) is drawn wherever a screen puts it, a form
  // included, whether or not a form draws it today (the shared Try again was
  // in none until New task's status menu drew it): every button it draws
  // itself. What it renders of the app's own is read where a form draws it:
  // followed from every piece, the palette and the dialogs' outlet draw the
  // whole app, which no form does.
  for (const file of files) {
    if (!file.startsWith(HOUSE_DIR) || !file.endsWith(".tsx")) continue
    origin = "a house piece, drawn wherever a screen puts it"
    const visit = (n: ts.Node) => {
      if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) element(n, file)
      n.forEachChild(visit)
    }
    visit(mod(file)!.sf)
  }

  // A form drawn around its component's children or props: each caller's.
  const done = new Set<string>()
  let usages: Map<ts.Node, { el: ts.JsxOpeningElement | ts.JsxSelfClosingElement; file: string }[]> | undefined
  const declOf = (fn: ts.Node): ts.Node | undefined => {
    if (ts.isFunctionDeclaration(fn)) return fn
    let p = fn.parent
    while (p && ts.isCallExpression(p)) p = p.parent
    return p && ts.isVariableDeclaration(p) ? p : undefined
  }
  while (reverse.length) {
    const r = reverse.shift()!
    const decl = declOf(r.fn)
    if (!decl || done.has(`${r.file}:${decl.pos}:${r.prop}:${r.inEdge}`)) continue
    done.add(`${r.file}:${decl.pos}:${r.prop}:${r.inEdge}`)
    if (!usages) {
      usages = new Map()
      for (const file of files) {
        const m = mod(file)
        if (!m || !file.endsWith(".tsx")) continue
        const visit = (n: ts.Node) => {
          if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName) && /^[A-Z]/.test(n.tagName.text)) {
            const d = lookup(n.tagName, file)
            const targets = d?.kind === "node" ? [d] : d?.kind === "import" && d.name !== "*" ? (() => { const t = resolve(file, d.module); return t ? exportsOf(t, d.name) : [] })() : []
            for (const t of targets) if (t.kind === "node") usages!.set(t.node, [...(usages!.get(t.node) ?? []), { el: n, file }])
          }
          n.forEachChild(visit)
        }
        visit(m.sf)
      }
    }
    for (const u of usages.get(decl) ?? []) {
      origin = `${r.origin} via ${lineOf(u.file, u.el)}`
      anchorFns = fnsAround(u.el)
      inEdge = r.inEdge
      const attr = u.el.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText() === r.prop)
      if (attr?.initializer) walkRender(attr.initializer, u.file)
      if (r.prop === "children" && ts.isJsxOpeningElement(u.el)) for (const c of (u.el.parent as ts.JsxElement).children) walkRender(c, u.file)
    }
  }
  return { buttons: found, forms }
}

function sources(dir: string): string[] {
  const out: string[] = []
  let entries: import("node:fs").Dirent[]
  try {
    entries = readdirSync(join(ROOT, dir), { withFileTypes: true })
  } catch {
    return out
  }
  for (const e of entries) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const path = `${dir}/${e.name}`
    if (e.isDirectory()) out.push(...sources(path))
    else if (/\.tsx?$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(path)
  }
  return out
}

const fromDisk: Read = (file) => {
  try {
    return statSync(join(ROOT, file)).isFile() ? readFileSync(join(ROOT, file), "utf8") : undefined
  } catch {
    return undefined
  }
}

let head: ReturnType<typeof readForms> | undefined
const atHead = () => (head ??= readForms(DIRS.flatMap(sources), fromDisk))
const listed = (found: Map<string, string>) => [...found].map(([at, by]) => `${at}  (${by})`).sort()

describe("a button a form draws", () => {
  it("says its type: a press never sends the form by default", () => {
    expect(listed(atHead().buttons), 'give each button type="button" (its own press) or type="submit" (the one that sends)').toEqual([])
  }, 120_000)

  it("is no form of its own whose submit reaches the form that draws it", () => {
    expect(listed(atHead().forms), "draw it in the house DialogContent or DrawerContent, which stop a submit at their edge, or stop its own submit").toEqual([])
  }, 120_000)
})

describe("the rule's reading", () => {
  const run = (files: Record<string, string>) => [...readForms(Object.keys(files), (f) => files[f]).buttons.keys()].sort()
  const runForms = (files: Record<string, string>) => [...readForms(Object.keys(files), (f) => files[f]).forms.keys()].sort()

  it("finds a button with no type inside a form, and not one that says its type", () => {
    expect(run({ "a.tsx": `export const A = () => (\n<form>\n<button>Go</button>\n<button type="button">Ok</button>\n<Button>Save</Button>\n</form>)` })).toEqual(["a.tsx:3"])
    expect(run({ "a.tsx": `import { Button } from "@/components/ui/button"\nexport const A = () => (\n<form>\n<Button>Go</Button>\n<Button type="submit">Ok</Button>\n<Button asChild><a href="/">x</a></Button>\n</form>)`, "components/ui/button.tsx": "export const Button = () => null" })).toEqual(["a.tsx:4"])
  })

  it("follows what a form draws: another file's component, a local render, a value, a lazy one", () => {
    const files = {
      "components/ui/button.tsx": "export const Button = () => null",
      "components/shared/error-state.tsx": `import { Button } from "@/components/ui/button"\nexport const tryAgain = (r) => r && (\n<Button onClick={r}>Try again</Button>)\nexport function ErrorState({ onRetry }) { return <div>{tryAgain(onRetry)}</div> }`,
      "components/panel.tsx": `import { Button } from "@/components/ui/button"\nexport function Panel() {\nconst bin = <Button size="icon">Bin</Button>\nreturn <ul>{bin}</ul> }`,
      "components/far.tsx": `export default function Far() {\nreturn <button>Far</button> }`,
      "components/never.tsx": `export function Never() {\nreturn <button>Never</button> }`,
      "a.tsx": `import { ErrorState } from "@/components/shared/error-state"\nimport { Panel } from "./components/panel"\nimport { Never } from "./components/never"\nimport dynamic from "next/dynamic"\nconst Far = dynamic(() => import("./components/far"))\nexport function A() {\nconst renderTab = () => <Panel />\nreturn <><form onSubmit={() => <Never />}>{renderTab()}<ErrorState /><Far /></form><Never /></> }`,
    }
    expect(run(files)).toEqual(["components/far.tsx:2", "components/panel.tsx:3", "components/shared/error-state.tsx:3"])
  })

  it("follows what a lazy module's named exports draw, when its import() names none", () => {
    const files = {
      "components/parts.tsx": `export function Asks() {\nreturn <button>Add a field</button> }\nexport const Unused = 1`,
      "components/search.tsx": `export const Search = () => (\n<button>Link</button>)`,
      "a.tsx": `const parts = () => import("./components/parts")\nconst Asks = lazyPart(() => parts().then((m) => m.Asks)).Part\nconst V = lazyView(() => import("./components/search"))\nexport const A = () => <form><Asks /><V.View render={(m) => <m.Search />} /></form>`,
    }
    expect(run(files)).toEqual(["components/parts.tsx:2", "components/search.tsx:2"])
  })

  it("reads a form drawn around its children by what its callers pass in", () => {
    const files = {
      "components/wrap.tsx": `export function Wrap({ children, footer }) {\nreturn <form>{children}<div>{footer}</div></form> }`,
      "a.tsx": `import { Wrap } from "./components/wrap"\nexport const A = () => <Wrap footer={<button>Foot</button>}>\n<button>Child</button>\n</Wrap>\nexport const B = () => <div><button>Outside</button></div>`,
    }
    expect(run(files)).toEqual(["a.tsx:2", "a.tsx:3"])
  })

  it("reads a house piece's own buttons with no form, a tag that can be a button, a type a spread sets, and an element set later", () => {
    const files = {
      "components/ui/button.tsx": `export const Button = ({ asChild }) => {\nconst Comp = asChild ? Slot : "button"\nreturn <Comp /> }`,
      "components/ui/tip.tsx": `export const Tip = ({ asChild, ...props }) => {\nconst Comp = asChild ? Slot : "button"\nreturn <><Comp {...props} />\n<Comp type="button" />\n<button {...{ type: "button" }} /></> }`,
      "components/rows.tsx": `export function Rows({ on }) {\nconst row = on ? { type: "button" as const } : { type: undefined }\nlet body\nif (on) body = <button>Set later</button>\nreturn <div><button {...row} />{body}</div> }`,
      "a.tsx": `import { Rows } from "./components/rows"\nexport const A = () => <form><Rows /></form>`,
    }
    // { type: undefined } says no type: the row's spread is its form's submit (rows.tsx:5).
    expect(run(files)).toEqual(["components/rows.tsx:4", "components/rows.tsx:5", "components/ui/tip.tsx:3"])
  })

  it("lets a Slot's side of a tag say no type, and never reads an undefined type as one", () => {
    const files = {
      "components/ui/tip.tsx": `export const Tip = ({ asChild, ...props }) => {\nconst Comp = asChild ? Slot : "button"\nreturn <><Comp {...(asChild ? {} : { type: "button" as const })} />\n<Comp type={asChild ? undefined : "button"} />\n<Comp {...(asChild ? { type: "button" } : {})} />\n<Comp {...(open ? {} : { type: "button" })} />\n<button type={undefined} /></> }`,
    }
    expect(run(files)).toEqual(["components/ui/tip.tsx:4", "components/ui/tip.tsx:5", "components/ui/tip.tsx:6", "components/ui/tip.tsx:7"])
  })

  it("finds a form drawn in a form whose submit reaches it, and not one behind a submit's edge", () => {
    const files = {
      "components/ui/dialog.tsx": `export const DialogContent = ({ children, ...props }) => (\n<Primitive.Content {...props} onSubmit={(e) => { e.stopPropagation(); props.onSubmit?.(e) }}>{children}</Primitive.Content>)`,
      "components/sheet.tsx": `import { DialogContent } from "@/components/ui/dialog"\nexport const Sheet = ({ children }) => <DialogContent>{children}</DialogContent>`,
      "components/ask.tsx": `export function Ask() {\nreturn <Dialog><Content>\n<form onSubmit={(e) => e.preventDefault()}><button type="submit">Go</button></form>\n</Content></Dialog> }`,
      "components/fine.tsx": `import { DialogContent } from "@/components/ui/dialog"\nimport { Sheet } from "./sheet"\nexport function Fine() {\nconst save = (e) => { e.preventDefault(); e.stopPropagation() }\nreturn <><DialogContent><form>In the dialog</form></DialogContent>\n<Sheet><form>In a piece's dialog</form></Sheet>\n<form onSubmit={save}>Stops its own</form></> }`,
      "a.tsx": `import { Ask } from "./components/ask"\nimport { Fine } from "./components/fine"\nexport const A = () => <form><Ask /><Fine />\n<form>In place</form>\n</form>`,
    }
    expect(runForms(files)).toEqual(["a.tsx:4", "components/ask.tsx:3"])
  })

  it("does not cut a portal: what a form's dialog draws is read too", () => {
    const files = {
      "a.tsx": `export const A = () => <form>\n<Dialog><DialogContent>\n<button>In the dialog</button>\n</DialogContent></Dialog>\n</form>`,
    }
    expect(run(files)).toEqual(["a.tsx:3"])
  })
})
