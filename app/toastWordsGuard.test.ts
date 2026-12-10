import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles, testFiles } from "@/lib/testing/sourceFiles"

// A toast's words are read where the toast is drawn (BH1-P-C14). While a toast opens, Radix's announcer repeats its
// title and description for about a second in a visually hidden role=status span ("Notification <words>"), outside
// the toast list. A page-wide getByText of a toast's words then finds two elements: a strict read (toBeVisible,
// toHaveText, click) fails whenever it lands in that second, and toHaveCount(1) reads 2. Flaky by load: seven specs
// read toast words page-wide when V-1455 was reviewed (CR-VERDICT-589, lens 6), and more than that literal count.
// e2e/toasts.ts is the one way in: toast(page, words) reads a toast's words inside the toast list ("Notifications
// (Alt+T)"), exactly, and toastRegion(page) is the list for counts. This holds that no e2e file reads a toast's words
// page-wide, and that none writes its own toast locator. The baseline is none. A read's words may be a literal, a
// regex, a template (its holes left open) or a const in the same spec that holds one. One page-wide read is let
// through: a count of none, expect(page.getByText(words)).toHaveCount(0). The announcer only adds matches, so it
// can't fool that read, and page-wide it also sees the words drawn outside the toast list: "no toast" is read that way.
//
// Toast copy is collected from the app's source, through every way the app raises a toast:
// - a toast call: toast({...}), and a toast handed on as a value (deps.toast(...), ctx.toast(...));
// - a toast's handle: note.update({...}) where note = toast(...), or a parameter a caller hands note to;
// - copy kept apart from the call: an object or function the call spreads or names (errorToastCopy's words by
//   status, putBackCopy, fillEnded, EXPORT_FAILED), a const its title names, a function its title calls;
// - a wrapper: a function whose parameter becomes a toast's title, description or copy (tellWriteFailure,
//   useRefusal's refuse, OverlayUnavailable's title): its callers' words are toast copy too, through hooks that
//   hand a wrapper back (useCallback) and components that take one as a prop;
// - an options parameter's own key: usePost's makeRequest toasts options.failureTitle, so its callers' failureTitle is
//   copy, through the hook's handle (post = usePost(): useMemo(() => ({ makeRequest }))) and a module handle
//   (import * as api, or const api = await import(...)).
//
// KNOWN GAP: the server's words. A toast that shows what an answer says (its msg: "Project not found" as the
// description of "Couldn't download the report") holds no literal in the app, so no collector here sees those words,
// and a page-wide read of them passes this guard. Specs read them with toast(page, words) by hand
// (e2e/projectTimeDownload.spec.ts, e2e/tables/exportAll.spec.ts).

const ROOT = join(__dirname, "..")
const APP = ["app", "components", "context", "hooks", "lib", "services", "store"]
const E2E = join(ROOT, "e2e")
const ONE_WAY_IN = join(E2E, "toasts.ts")
/** A toast's words: the keys of the object a toast is raised with. */
const WORDS = new Set(["title", "description"])
/** Words this short say too little to be a toast's own (an "Undo", a "Saved" shown elsewhere too). */
const SPECIFIC = 12

const isFile = (p: string) => existsSync(p) && statSync(p).isFile()

const parsed = new Map<string, ts.SourceFile>()
function parse(file: string): ts.SourceFile {
  let sf = parsed.get(file)
  if (!sf) {
    sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
    parsed.set(file, sf)
  }
  return sf
}

function resolveModule(from: string, spec: string): string | undefined {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2)) : spec.startsWith(".") ? join(dirname(from), spec) : undefined
  if (!base) return undefined
  return ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((x) => base + x).find(isFile)
}

const strip = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isAwaitExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)
    ? strip(e.expression)
    : e

type Fn = ts.SignatureDeclaration
type Decl =
  | { kind: "value"; node: ts.Expression }
  | { kind: "fn"; node: Fn }
  | { kind: "param"; fn: Fn; index: number; key?: string }
  | { kind: "binding"; key: string }
  | { kind: "module"; file: string }

/** A name declared in a list of statements (an import is followed to its module's export). */
function declaredIn(statements: ts.NodeArray<ts.Statement>, name: string, file: string, depth: number): Decl | undefined {
  for (const s of statements) {
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) {
          // const api = await import("@/lib/calendar/eventsApi"): a module, as an import * as api would be.
          const init = ts.isAwaitExpression(d.initializer) ? d.initializer.expression : d.initializer
          const spec = ts.isCallExpression(init) && init.expression.kind === ts.SyntaxKind.ImportKeyword && init.arguments[0]
          const mod = spec && ts.isStringLiteral(spec) ? resolveModule(file, spec.text) : undefined
          return mod ? { kind: "module", file: mod } : { kind: "value", node: d.initializer }
        }
        // const { toast: say } = useToast()
        if (ts.isObjectBindingPattern(d.name))
          for (const el of d.name.elements) if (ts.isIdentifier(el.name) && el.name.text === name) return { kind: "binding", key: (el.propertyName ?? el.name).getText() }
      }
    } else if (ts.isFunctionDeclaration(s) && s.name?.text === name) return { kind: "fn", node: s }
    else if (ts.isImportDeclaration(s) && ts.isStringLiteral(s.moduleSpecifier) && depth < 4) {
      const named = s.importClause?.namedBindings
      // import * as api from "...": api.createApiEventRequest is that module's export.
      if (named && ts.isNamespaceImport(named) && named.name.text === name) {
        const mod = resolveModule(file, s.moduleSpecifier.text)
        if (mod) return { kind: "module", file: mod }
      }
      if (!named || !ts.isNamedImports(named)) continue
      const el = named.elements.find((e) => e.name.text === name)
      const mod = el && resolveModule(file, s.moduleSpecifier.text)
      if (el && mod) return exported(mod, (el.propertyName ?? el.name).text, depth + 1)
    } else if (ts.isExportDeclaration(s) && s.moduleSpecifier && ts.isStringLiteral(s.moduleSpecifier) && s.exportClause && ts.isNamedExports(s.exportClause) && depth < 4) {
      const el = s.exportClause.elements.find((e) => e.name.text === name)
      const mod = el && resolveModule(file, s.moduleSpecifier.text)
      if (el && mod) return exported(mod, (el.propertyName ?? el.name).text, depth + 1)
    }
  }
  return undefined
}

const exports = new Map<string, Decl | undefined>()
function exported(file: string, name: string, depth: number): Decl | undefined {
  const key = `${file}#${name}`
  if (!exports.has(key)) exports.set(key, declaredIn(parse(file).statements, name, file, depth))
  return exports.get(key)
}

const looked = new Map<ts.Node, Decl | undefined>()
/** What a name means where it is used: the nearest parameter, const, function or import of that name. */
function lookup(name: string, from: ts.Node): Decl | undefined {
  if (!looked.has(from)) looked.set(from, lookup1(name, from))
  return looked.get(from)
}

function lookup1(name: string, from: ts.Node): Decl | undefined {
  const file = from.getSourceFile().fileName
  for (let n: ts.Node | undefined = from; n; n = n.parent) {
    if (ts.isFunctionLike(n)) {
      for (const [index, p] of n.parameters.entries()) {
        if (ts.isIdentifier(p.name) && p.name.text === name) return { kind: "param", fn: n, index }
        if (ts.isObjectBindingPattern(p.name))
          for (const el of p.name.elements) if (ts.isIdentifier(el.name) && el.name.text === name) return { kind: "param", fn: n, index, key: (el.propertyName ?? el.name).getText() }
      }
    }
    if (ts.isSourceFile(n) || ts.isBlock(n) || ts.isModuleBlock(n) || ts.isCaseClause(n) || ts.isDefaultClause(n)) {
      const d = declaredIn(n.statements, name, file, 0)
      if (d) return d
    }
  }
  return undefined
}

/** A component's prop that is handed a wrapper: <AIFillWatch onEnded={fillEnded} /> makes AIFillWatch's onEnded one. */
const props = new Map<Fn, Map<string, Set<Fn>>>()
/** Counts resolutions through a prop, so those (and only those) are worked out again once a prop is known. */
let throughProps = 0
/** Components by name, for a lazy chunk's tag (<m.AIFillWatch />: m is the loaded module). */
const components = new Map<string, Fn[]>()

/** The functions an expression may be: a function, a name for one, a hook's useCallback, a call's returned one. */
function functionsOf(e: ts.Expression, depth = 0): Fn[] {
  e = strip(e)
  if (depth > 6) return []
  if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return [e]
  if (ts.isIdentifier(e)) {
    const d = lookup(e.text, e)
    if (d?.kind === "param" && d.key) return (throughProps++, [...(props.get(d.fn)?.get(d.key) ?? [])])
    return d?.kind === "fn" ? [d.node] : d?.kind === "value" ? functionsOf(d.node, depth + 1) : []
  }
  if (ts.isCallExpression(e)) {
    const callee = strip(e.expression)
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ""
    if ((name === "useCallback" || name === "useStableCallback") && e.arguments[0]) return functionsOf(e.arguments[0], depth + 1)
    return functionsOf(callee, depth + 1).flatMap((f) => returns(f).flatMap((r) => functionsOf(r, depth + 1)))
  }
  if (ts.isPropertyAccessExpression(e)) {
    const base = strip(e.expression)
    const m = ts.isIdentifier(base) ? lookup(base.text, base) : undefined
    if (m?.kind === "module") {
      const d = exported(m.file, e.name.text, 1)
      return d?.kind === "fn" ? [d.node] : d?.kind === "value" ? functionsOf(d.node, depth + 1) : []
    }
    const obj = objectOf(e.expression, depth + 1)
    const p = obj && member(obj, e.name.text)
    return p ? (ts.isMethodDeclaration(p) ? [p] : functionsOf(p, depth + 1)) : []
  }
  return []
}

function objectOf(e: ts.Expression, depth = 0): ts.ObjectLiteralExpression | undefined {
  e = strip(e)
  if (ts.isObjectLiteralExpression(e)) return e
  if (ts.isIdentifier(e) && depth < 4) {
    const d = lookup(e.text, e)
    return d?.kind === "value" ? objectOf(d.node, depth + 1) : undefined
  }
  // A hook's handle: usePost() gives back useMemo(() => ({ makeRequest })), so post.makeRequest is that function.
  if (ts.isCallExpression(e) && depth < 4) {
    const callee = strip(e.expression)
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : ""
    const fns = name === "useMemo" && e.arguments[0] ? functionsOf(e.arguments[0], depth + 1) : functionsOf(callee, depth + 1)
    for (const f of fns) for (const r of returns(f)) {
      const o = objectOf(r, depth + 1)
      if (o) return o
    }
  }
  return undefined
}

function member(obj: ts.ObjectLiteralExpression, key: string): ts.Expression | ts.MethodDeclaration | undefined {
  for (const p of obj.properties) {
    if (!p.name || p.name.getText() !== key) continue
    if (ts.isPropertyAssignment(p)) return p.initializer
    if (ts.isMethodDeclaration(p)) return p
    if (ts.isShorthandPropertyAssignment(p)) return p.name // { makeRequest }: the name it holds
  }
  return undefined
}

/** The expressions a function gives back (its arrow body, its own return statements). */
function returns(f: Fn): ts.Expression[] {
  const body = (f as ts.FunctionLikeDeclaration).body
  if (!body) return []
  if (!ts.isBlock(body)) return [body]
  const out: ts.Expression[] = []
  const visit = (n: ts.Node) => {
    if (ts.isFunctionLike(n)) return
    if (ts.isReturnStatement(n) && n.expression) out.push(n.expression)
    n.forEachChild(visit)
  }
  body.forEachChild(visit)
  return out
}

const where = (n: ts.Node) => {
  const sf = n.getSourceFile()
  return `${relative(ROOT, sf.fileName)}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`
}

/** A wrapper's slot: the parameter that becomes a toast's words ("words"), its copy ("copy"), or one key of it. */
type Slot = { index: number; as: "words" | "copy" } | { index: number; as: "key"; key: string }

type ToastCopy = {
  /** Each toast's words, plain ("Doc restored") or with a template's holes (["Moved “", "”"]), and where it is said. */
  words: Map<string, { parts: string[]; at: string; via: string }>
  /** Words the app draws outside a toast, plain or with holes (a JSX line's {expressions}, a template's). */
  elsewhere: string[][]
  /** Every wrapper found, by name and where it is. */
  wrappers: Map<string, string>
}

/** The app's source files: every .ts/.tsx under APP but tests and declarations. */
// The repo's one walk (lib/testing/sourceFiles: tests and specs passed over), as absolute paths.
const appSources = () => sourceFiles(APP, /\.tsx?$/).filter((f) => !f.endsWith(".d.ts")).map((f) => join(ROOT, f))

/** The app's toast copy (see the header). */
function collectToastCopy(sources = appSources()): ToastCopy {
  const words: ToastCopy["words"] = new Map()
  const wrappers = new Map<Fn, Slot[]>()
  const seen = new Set<ts.Node>()
  let via = "toast"

  const said = new Set<ts.Node>()
  const add = (parts: string[], at: ts.Node) => {
    said.add(at)
    const key = parts.join("\u0000")
    if (parts.join("").trim().length < 2 || words.has(key)) return
    words.set(key, { parts, at: where(at), via })
  }
  const wrap = (fn: Fn, slot: Slot) => {
    const slots = wrappers.get(fn) ?? []
    if (slots.some((s) => s.index === slot.index && s.as === slot.as && (s as { key?: string }).key === (slot as { key?: string }).key)) return
    slots.push(slot)
    wrappers.set(fn, slots)
  }

  /** Words an expression may say. */
  const text = (raw: ts.Expression, depth: number): void => {
    const e = strip(raw)
    if (depth > 8) return
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return add([e.text], e)
    if (ts.isTemplateExpression(e)) return renderings(e).forEach((parts) => add(parts, e))
    if (ts.isConditionalExpression(e)) return (text(e.whenTrue, depth + 1), text(e.whenFalse, depth + 1))
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind))
      return (text(e.left, depth + 1), text(e.right, depth + 1))
    if (ts.isIdentifier(e)) {
      const d = lookup(e.text, e)
      if (d?.kind === "value" && !seen.has(d.node)) return (seen.add(d.node), text(d.node, depth + 1))
      if (d?.kind === "param") return wrap(d.fn, d.key && WORDS.has(d.key) ? { index: d.index, as: "key", key: d.key } : { index: d.index, as: "words" })
      return
    }
    if (ts.isPropertyAccessExpression(e) && WORDS.has(e.name.text)) return words_of(e.expression, e.name.text, depth + 1)
    // An options parameter's own key: usePost's makeRequest says `options.failureTitle`, so what its callers pass under
    // failureTitle is a toast's words (the shared write-failure toast's title).
    if (ts.isPropertyAccessExpression(e) && ts.isIdentifier(strip(e.expression))) {
      const d = lookup((strip(e.expression) as ts.Identifier).text, e)
      if (d?.kind === "param" && d.key === undefined) return wrap(d.fn, { index: d.index, as: "key", key: e.name.text })
      return
    }
    if (ts.isCallExpression(e))
      for (const f of functionsOf(e.expression)) {
        if (seen.has(f)) continue
        seen.add(f)
        returns(f).forEach((r) => text(r, depth + 1))
      }
  }

  /** The words under one key of a copy object an expression may be. */
  const words_of = (raw: ts.Expression, key: string, depth: number): void => {
    const e = strip(raw)
    if (depth > 8) return
    if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        if (ts.isPropertyAssignment(p) && p.name.getText() === key) text(p.initializer, depth + 1)
        else if (ts.isShorthandPropertyAssignment(p) && p.name.text === key) text(p.name, depth + 1)
        else if (ts.isSpreadAssignment(p)) words_of(p.expression, key, depth + 1)
      }
      return
    }
    if (ts.isConditionalExpression(e)) return (words_of(e.whenTrue, key, depth + 1), words_of(e.whenFalse, key, depth + 1))
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind))
      return (words_of(e.left, key, depth + 1), words_of(e.right, key, depth + 1))
    if (ts.isElementAccessExpression(e)) {
      // BY_STATUS[status]: every entry of the table.
      const table = objectOf(e.expression)
      table?.properties.forEach((p) => ts.isPropertyAssignment(p) && words_of(p.initializer, key, depth + 1))
      return
    }
    if (ts.isIdentifier(e)) {
      const d = lookup(e.text, e)
      if (d?.kind === "value" && !seen.has(d.node)) return (seen.add(d.node), words_of(d.node, key, depth + 1))
      if (d?.kind === "param") return wrap(d.fn, { index: d.index, as: "copy" })
      return
    }
    if (ts.isCallExpression(e)) for (const f of functionsOf(e.expression)) returns(f).forEach((r) => words_of(r, key, depth + 1))
  }

  const copy = (e: ts.Expression) => {
    seen.clear()
    for (const key of WORDS) words_of(e, key, 0)
  }

  const calls: ts.CallExpression[] = []
  const tags: (ts.JsxSelfClosingElement | ts.JsxOpeningElement)[] = []
  for (const file of sources) {
    const sf = parse(file)
    for (const s of sf.statements) {
      const named = ts.isFunctionDeclaration(s) && s.name ? [[s.name.text, s] as const] : ts.isVariableStatement(s) ? s.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) ? [[d.name.text, d.initializer] as const] : [])) : []
      for (const [name, fn] of named) if (/^[A-Z]/.test(name)) components.set(name, [...(components.get(name) ?? []), fn])
    }
    const visit = (n: ts.Node) => {
      if (ts.isCallExpression(n)) calls.push(n)
      else if (ts.isJsxSelfClosingElement(n) || ts.isJsxOpeningElement(n)) tags.push(n)
      n.forEachChild(visit)
    }
    visit(sf)
  }

  // The toast function, by any name: toast, deps.toast, ctx.toast, const { toast: say } = useToast(), a parameter typed
  // typeof toast, and a parameter a caller hands toast to (show(say, ...) in components/ui/undoToast.tsx).
  const toastParams = new Map<Fn, Set<number>>()
  const isToast = (raw: ts.Expression): boolean => {
    const e = strip(raw)
    if (ts.isPropertyAccessExpression(e)) return e.name.text === "toast"
    if (!ts.isIdentifier(e)) return false
    if (e.text === "toast") return true
    const d = lookup(e.text, e)
    if (d?.kind === "binding") return d.key === "toast"
    if (d?.kind !== "param") return false
    if (d.key) return d.key === "toast"
    return !!toastParams.get(d.fn)?.has(d.index) || /\btypeof toast\b/.test(d.fn.parameters[d.index].type?.getText() ?? "")
  }

  // A toast's handle: what a toast call gives back (const note = toast(...), or a choice of one: excel ? x.toast(...) :
  // null), and a parameter a caller hands one to (printRows(x, shown, note)). Its .update({...}) says new words in the
  // same toast (lib/tables/exportAll.ts: "Couldn't export the tables").
  const handleParams = new Map<Fn, Set<number>>()
  const raises = (raw: ts.Expression): boolean => {
    const e = strip(raw)
    if (ts.isCallExpression(e)) return isToast(e.expression)
    if (ts.isConditionalExpression(e)) return raises(e.whenTrue) || raises(e.whenFalse)
    if (ts.isBinaryExpression(e) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(e.operatorToken.kind)) return raises(e.left) || raises(e.right)
    return false
  }
  const isHandle = (raw: ts.Expression): boolean => {
    const e = strip(raw)
    if (!ts.isIdentifier(e)) return false
    const d = lookup(e.text, e)
    if (d?.kind === "value") return raises(d.node)
    return d?.kind === "param" && d.key === undefined && !!handleParams.get(d.fn)?.has(d.index)
  }

  // Wrappers, to a fixed point: a wrapper's caller may be one in turn, and a component handed one calls it by its prop.
  const done = new Set<string | ts.Node>()
  const fns = new Map<ts.Node, Fn[]>()
  const viaProps = new Set<ts.Node>()
  const of = (n: ts.Node, e: ts.Expression) => {
    let fs = fns.get(n)
    if (!fs) {
      const before = throughProps
      fns.set(n, (fs = functionsOf(e)))
      if (throughProps !== before) viaProps.add(n)
    }
    return fs
  }
  const tagOf = (t: ts.JsxSelfClosingElement | ts.JsxOpeningElement) => {
    const fs = of(t, t.tagName as ts.Expression)
    return fs.length || !ts.isPropertyAccessExpression(t.tagName) ? fs : (components.get(t.tagName.name.text) ?? [])
  }
  let linked = 0
  const size = () => wrappers.size + linked + [...toastParams.values(), ...handleParams.values()].reduce((n, s) => n + s.size, 0)
  for (let found = -1; found !== size(); ) {
    found = size()
    for (const c of calls) {
      if (!c.arguments.length) continue
      const callee = strip(c.expression)
      if (!done.has(c) && (isToast(callee) || (ts.isPropertyAccessExpression(callee) && callee.name.text === "update" && isHandle(callee.expression)))) {
        done.add(c)
        copy(c.arguments[0])
      }
      c.arguments.forEach((a, i) => {
        if (!ts.isIdentifier(a)) return
        if (isToast(a)) for (const f of of(c, c.expression)) toastParams.set(f, (toastParams.get(f) ?? new Set()).add(i))
        if (isHandle(a)) for (const f of of(c, c.expression)) handleParams.set(f, (handleParams.get(f) ?? new Set()).add(i))
      })
      for (const f of of(c, c.expression)) {
        for (const slot of wrappers.get(f) ?? []) {
          const arg = c.arguments[slot.index]
          const id = `${where(c)} ${slot.index} ${slot.as}`
          if (!arg || done.has(id)) continue
          done.add(id)
          via = nameOf(f)
          seen.clear()
          if (slot.as === "words") text(arg, 0)
          else if (slot.as === "copy") copy(arg)
          else if (slot.as === "key") words_of(arg, slot.key, 0)
          via = "toast"
        }
      }
    }
    const before = linked
    for (const t of tags) {
      const comps = tagOf(t)
      if (!comps.length) continue
      for (const a of t.attributes.properties) {
        if (!ts.isJsxAttribute(a) || !a.initializer) continue
        const key = a.name.getText()
        // A component that raises a toast with a prop's words: <OverlayUnavailable title="..." />.
        for (const f of comps) {
          if (!(wrappers.get(f) ?? []).some((s) => s.index === 0 && s.as === "key" && s.key === key)) continue
          const id = `${where(a)} ${key}`
          if (done.has(id)) continue
          done.add(id)
          via = nameOf(f)
          seen.clear()
          if (ts.isStringLiteral(a.initializer)) add([a.initializer.text], a.initializer)
          else if (ts.isJsxExpression(a.initializer) && a.initializer.expression) text(a.initializer.expression, 0)
          via = "toast"
        }
        // A wrapper handed to a component as a prop.
        if (!ts.isJsxExpression(a.initializer) || !a.initializer.expression) continue
        for (const w of of(a, a.initializer.expression)) {
          if (!wrappers.has(w)) continue
          for (const f of comps) {
            const byKey = props.get(f) ?? new Map<string, Set<Fn>>()
            const set = byKey.get(key) ?? new Set<Fn>()
            if (set.has(w)) continue
            set.add(w)
            byKey.set(key, set)
            props.set(f, byKey)
            linked++
          }
        }
      }
    }
    // A prop now known to be a wrapper changes what its component's calls resolve to.
    if (linked !== before) for (const n of viaProps) fns.delete(n)
  }

  // Words the app also draws outside a toast (a crash page's "Something broke on this page", an error state's
  // "Check your connection, then try again.") may be read page-wide for that: only a toast's own words are held.
  const elsewhere: string[][] = []
  for (const file of sources) {
    const visit = (n: ts.Node) => {
      if (!said.has(n) && n.parent && !ts.isImportDeclaration(n.parent) && !ts.isExportDeclaration(n.parent)) {
        if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) elsewhere.push([n.text])
        else if (ts.isTemplateExpression(n)) elsewhere.push(...renderings(n))
        else if ((ts.isJsxElement(n) || ts.isJsxFragment(n)) && n.children.some((c) => ts.isJsxText(c) && c.text.trim())) elsewhere.push(line(n.children))
      }
      n.forEachChild(visit)
    }
    visit(parse(file))
  }

  return { words, elsewhere, wrappers: new Map([...wrappers.keys()].map((f) => [nameOf(f), where(f)])) }
}

/** A wrapper's name: its function's, its const's, its hook's (useRefusal's useCallback), or its key's in an object. */
function nameOf(f: Fn): string {
  if (f.name && ts.isIdentifier(f.name)) return f.name.text
  for (let n: ts.Node = f.parent; n; n = n.parent) {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) return n.name.text
    if (ts.isPropertyAssignment(n)) return n.name.getText()
    if (ts.isFunctionDeclaration(n) && n.name) return n.name.text
    if (ts.isSourceFile(n)) break
  }
  return "(anonymous)"
}

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase()
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
/** Every tail of a part, longest first, as a regex choice (the read may start inside the template's first words). */
const tails = (s: string) => `(?:${[...Array(s.length + 1).keys()].map((i) => escape(s.slice(i))).join("|")})`
const heads = (s: string) => `(?:${[...Array(s.length + 1).keys()].reverse().map((i) => escape(s.slice(0, i))).join("|")})`

const ENTITIES: Record<string, string> = { apos: "'", quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", hellip: "…", mdash: "—", ndash: "–" }
/** JSX text as drawn: You&apos;re is You're. */
const entities = (s: string) => s.replace(/&(#\d+|[a-z]+);/g, (m, e: string) => (e.startsWith("#") ? String.fromCharCode(Number(e.slice(1))) : (ENTITIES[e] ?? m)))

/** A JSX line's words: its text, a {"literal"} in it, and a hole for anything else (<b>{name}</b>, {count}). */
function line(children: ts.NodeArray<ts.JsxChild>): string[] {
  const parts = [""]
  for (const c of children) {
    const e = ts.isJsxExpression(c) && c.expression ? strip(c.expression) : undefined
    if (ts.isJsxText(c)) parts[parts.length - 1] += entities(c.text)
    else if (e && (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e))) parts[parts.length - 1] += e.text
    else if (ts.isJsxExpression(c) && !c.expression) continue
    else parts.push("")
  }
  return parts
}

/** A template's renderings: a hole a choice of words fills (`Couldn't ${pdf ? "print" : "export"} the table`) is each of
 * them, any other hole stays one (its parts either side of it). */
function renderings(e: ts.TemplateExpression): string[][] {
  let out: string[][] = [[e.head.text]]
  for (const span of e.templateSpans) {
    const fills = choices(span.expression)
    out = out.flatMap((parts) =>
      fills ? fills.map((f) => [...parts.slice(0, -1), parts[parts.length - 1] + f + span.literal.text]) : [[...parts, span.literal.text]],
    ).slice(0, 24)
  }
  return out
}

function choices(raw: ts.Expression): string[] | undefined {
  const e = strip(raw)
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isNumericLiteral(e)) return [e.text]
  if (!ts.isConditionalExpression(e)) return undefined
  const [a, b] = [choices(e.whenTrue), choices(e.whenFalse)]
  return a && b ? [...a, ...b] : undefined
}

/** Whether a non-exact getByText(words) may read this toast copy: the words in it, saying enough to be its own. */
function readsCopy(read: string | RegExp, parts: string[]): boolean {
  const statics = parts.map((p) => p.replace(/\s+/g, " ").toLowerCase())
  if (statics.join("").trim().length < 6) return false
  if (read instanceof RegExp) {
    const said = parts.join("1").replace(/\s+/g, " ").trim()
    const literal = read.source.replace(/\\[dDsSwWbB]|[\\^$.*+?()[\]{}|]/g, "")
    return literal.length >= 10 && new RegExp(read.source, read.flags.replace(/[gy]/g, "")).test(said)
  }
  const w = norm(read)
  if (parts.length === 1) return w === statics[0].trim() || (w.length >= SPECIFIC && statics[0].includes(w))
  // A template's: the words fall within one rendering of it, and its own words are at least SPECIFIC of them and two
  // in five (not a hole's: "You're offline: the notes load when you're back." isn't `You're offline: ${what} needs…`).
  if (w.length >= SPECIFIC && statics.some((s) => s.includes(w))) return true
  const [first, ...rest] = statics
  const last = rest.pop() ?? ""
  const m = new RegExp(`^(${tails(first)})${rest.map((s) => `.+?${escape(s)}`).join("")}.+?(${heads(last)})$`).exec(w)
  const own = m ? m[1].length + rest.join("").length + m[2].length : 0
  return own >= SPECIFIC && own * 5 >= w.length * 2
}

/** Names that hold a Page in an e2e file: page, a fixture's, a param typed Page, a newPage() or popup. */
function pages(sf: ts.SourceFile): Set<string> {
  const out = new Set(["page"])
  const visit = (n: ts.Node) => {
    if ((ts.isParameter(n) || ts.isVariableDeclaration(n)) && ts.isIdentifier(n.name)) {
      if (n.type?.getText(sf) === "Page") out.add(n.name.text)
      const init = ts.isVariableDeclaration(n) ? n.initializer?.getText(sf) ?? "" : ""
      if (/newPage\(\)|waitForEvent\(\s*["']popup/.test(init)) out.add(n.name.text)
    }
    if (ts.isBindingElement(n) && ts.isIdentifier(n.name) && (n.propertyName ?? n.name).getText(sf) === "page") out.add(n.name.text)
    n.forEachChild(visit)
  }
  visit(sf)
  return out
}

/** A hole in a read's template, filled with what no copy says, so only a template's hole matches it. */
const HOLE = "\u0001"

/** A read's words: a literal's or regex's; a template's renderings, each twice (its holes filled with HOLE, and as a
 * regex with its holes open, so a hole in the read may hold any of the copy's words); or the words of a const in the
 * same file that holds one of these. */
function readsOf(raw: ts.Expression, depth = 0): (string | RegExp)[] {
  const e = strip(raw)
  if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return [e.text]
  if (ts.isRegularExpressionLiteral(e)) return [regex(e.text)].filter((r): r is RegExp => !!r)
  if (ts.isTemplateExpression(e))
    return renderings(e).flatMap((parts) =>
      parts.length === 1 ? [parts[0]] : [parts.join(HOLE), new RegExp(parts.map((p) => p.split(/\s+/).map(escape).join("\\s+")).join(".+?"), "i")],
    )
  const held = ts.isIdentifier(e) && depth < 4 ? constOf(e) : undefined
  return held ? readsOf(held, depth + 1) : []
}

/** What a const of this name in the same file holds, where the name is used (a parameter of that name hides it). */
function constOf(name: ts.Identifier): ts.Expression | undefined {
  for (let n: ts.Node | undefined = name.parent; n; n = n.parent) {
    if (ts.isFunctionLike(n) && n.parameters.some((p) => p.name.getText() === name.text)) return undefined
    if (!ts.isSourceFile(n) && !ts.isBlock(n)) continue
    for (const s of n.statements)
      if (ts.isVariableStatement(s) && s.declarationList.flags & ts.NodeFlags.Const)
        for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && d.name.text === name.text) return d.initializer
  }
  return undefined
}

/** expect(<read>).toHaveCount(0): a count of none. The announcer only adds matches, so it can't fool a page-wide one,
 * which also sees the words drawn outside the toast list: the stronger read of "no toast" (CR-VERDICT-657 N1). */
function countsNone(read: ts.CallExpression): boolean {
  let r: ts.Node = read
  while (ts.isParenthesizedExpression(r.parent)) r = r.parent
  const ex = r.parent
  if (!ts.isCallExpression(ex) || ex.arguments[0] !== r || !ts.isIdentifier(ex.expression) || ex.expression.text !== "expect") return false
  const to = ex.parent
  if (!ts.isPropertyAccessExpression(to) || to.expression !== ex || to.name.text !== "toHaveCount") return false
  const n = to.parent
  return ts.isCallExpression(n) && n.expression === to && !!n.arguments[0] && ts.isNumericLiteral(n.arguments[0]) && n.arguments[0].text === "0"
}

/** An e2e file's page-wide getByText reads of toast copy: "file:line words (copy at)". */
function pageWideReads(file: string, src: string, copy: Pick<ToastCopy, "words" | "elsewhere">): string[] {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const page = pages(sf)
  const out: string[] = []
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === "getByText" && n.arguments[0]) {
      const on = strip(n.expression.expression)
      const arg = strip(n.arguments[0])
      const reads = readsOf(arg)
      // A page by name, or a member's: priya.page.
      const wide = (ts.isIdentifier(on) && page.has(on.text)) || (ts.isPropertyAccessExpression(on) && on.name.text === "page")
      if (wide && reads.length && !countsNone(n)) {
        const all = [...copy.words.values()]
        const hit = reads.reduce<(typeof all)[number] | undefined>((h, read) => h ?? all.find((c) => readsCopy(read, c.parts)), undefined)
        // Words the app also draws outside a toast (a crash page's, an error state's) may be read page-wide for that.
        const said = ts.isIdentifier(arg) || ts.isTemplateExpression(arg) ? arg.getText(sf) : String(reads[0])
        if (hit && !reads.some((read) => copy.elsewhere.some((parts) => readsCopy(read, parts)))) out.push(`${file}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1} ${said} (toast at ${hit.at})`)
      }
    }
    n.forEachChild(visit)
  }
  visit(sf)
  return out
}

function regex(literal: string): RegExp | undefined {
  const at = literal.lastIndexOf("/")
  try {
    return new RegExp(literal.slice(1, at), literal.slice(at + 1))
  } catch {
    return undefined
  }
}

/** A toast locator written by hand: the toast list's label or the description's class, outside e2e/toasts.ts. */
const OWN_LOCATOR = /\.toast-desc\b|Notifications \(Alt\+T\)/

// Every e2e file, helpers and specs alike, by the same walk.
const e2eFiles = () => [...sourceFiles(["e2e"], /\.ts$/), ...testFiles(["e2e"], /\.ts$/)].map((f) => join(ROOT, f)).filter((f) => f !== ONE_WAY_IN)

describe("a toast's words in e2e", () => {
  const copy = collectToastCopy()

  it("are collected from every way the app raises a toast (the FLOOR keeps the scan from going blind)", () => {
    const all = [...copy.words.values()]
    const says = (s: string) => all.some((c) => c.parts.length === 1 && c.parts[0] === s)
    // The seven reads CR-VERDICT-589 measured, by where their words are said.
    for (const anchor of [
      "Doc restored", // components/docEditor/TrashedBanner.tsx: toast({ title })
      "Only the project's admins can change this task.", // taskItemLink.ts: toast({ title }) in a ProseMirror plugin
      "This is protected", // lib/board/protection.ts putBackCopy: a copy function the toast spreads
      "Filling in the background", // ColumnMenuBody.tsx fillToast: a copy function
      "AI fill stopped", // AIFillWatch.tsx fillEnded: an exported copy function
      "Check your connection and try again.", // tables page.tsx: toast({ description })
      "Check your connection, then try again.", // lib/lazy/overlayUnavailable.tsx: the offline description
      // One for each other way in.
      "You don't have permission to do that.", // lib/utils/errorToast.ts BY_STATUS[status], spread by loadFailure/writeFailure
      "The demo is shared", // errorToast's DEMO_REFUSAL_TITLE, a const its title names
      "Couldn’t add the image", // minimal-tiptap blocks/media.ts: ctx.toast(...), a toast handed on as a value
      "Couldn't create the event", // eventsApi createApiEventRequest: usePost's makeRequest says options.failureTitle (a dynamic import)
    ])
      expect(says(anchor), `toast copy "${anchor}"`).toBe(true)
    // Wrappers: a parameter that becomes a toast's words, and their callers' words.
    for (const name of ["tellWriteFailure", "useRefusal", "OverlayUnavailable", "makeRequest"]) expect(copy.wrappers.has(name), `wrapper ${name}`).toBe(true)
    expect(all.some((c) => c.via === "useRefusal"), "a refuse(...) caller's words").toBe(true)
    expect(all.some((c) => c.via === "OverlayUnavailable"), "an <OverlayUnavailable title> caller's words").toBe(true)
    expect(all.some((c) => c.via === "tellWriteFailure"), "a tellWriteFailure caller's words").toBe(true)
    expect(all.some((c) => c.via === "makeRequest"), "a post.makeRequest caller's failureTitle").toBe(true)
    expect(copy.words.size, "toast copy collected").toBeGreaterThanOrEqual(FLOOR)
  })

  it("are read where the toast is drawn: toast(page, words) or toastRegion(page), never page-wide", () => {
    const found = e2eFiles().flatMap((f) => pageWideReads(relative(ROOT, f), readFileSync(f, "utf8"), copy))
    expect(found, `read page-wide:\n${found.join("\n")}\n`).toEqual([])
  })

  it("come in one way: no e2e file writes its own toast locator", () => {
    const found = e2eFiles().flatMap((f) =>
      readFileSync(f, "utf8")
        .split("\n")
        .flatMap((line, i) => (OWN_LOCATOR.test(line) ? [`${relative(ROOT, f)}:${i + 1}`] : [])),
    )
    expect(found, `own toast locators:\n${found.join("\n")}\n`).toEqual([])
  })

  it("are caught however they're read", () => {
    const words: ToastCopy["words"] = new Map([
      ["a", { parts: ["Doc restored"], at: "a", via: "toast" }],
      ["b", { parts: ["Only the project's admins can change this task."], at: "b", via: "toast" }],
      ["c", { parts: ["Moved “", "” to ", ""], at: "c", via: "toast" }],
      ["d", { parts: ["Check your connection, then try again."], at: "d", via: "toast" }],
      ["e", { parts: ["Only the board's owner and admins can change it or lift its protection.", ""], at: "e", via: "toast" }],
    ])
    // An error state says the toast's words too, and a card says who it is connected as.
    const elsewhere = [["Check your connection, then try again."], ["Connected as ", ""]]
    const reads = (line: string) => pageWideReads("x.spec.ts", `async function f(page: Page, tab: Page, panel: Locator) { ${line} }`, { words, elsewhere }).length
    for (const bad of [
      `await expect(page.getByText("Doc restored")).toBeVisible()`,
      `await expect(page.getByText("doc restored", { exact: true })).toHaveCount(1)`,
      `await expect(page.getByText(/Doc restored/)).toBeVisible()`,
      `await tab.getByText("Only the project's admins can change this task").click()`,
      `await expect(priya.page.getByText("Only the project's admins can change this task").first()).toBeVisible()`,
      `await expect(page.getByText("Moved “Plan” to Friday")).toBeVisible()`,
      `await expect(page.getByText("moved “Launch” to Friday")).toHaveCount(1)`,
      // Words held in a const, or written as a template: its holes left open, a choice of words each of them.
      `const SAID = "Doc restored"; await expect(page.getByText(SAID, { exact: true })).toHaveCount(1)`,
      `await expect(page.getByText(\`Only the board's owner and admins can change it or lift its protection. \${name} protected it.\`).first()).toBeVisible()`,
      `const SAID = \`Only the board's owner and admins can change it or lift its protection. \${SAM} protected it.\`; await expect(page.getByText(SAID)).toBeVisible()`,
      `await expect(page.getByText(\`Only the project's admins can change \${what}.\`)).toBeVisible()`,
      `await expect(page.getByText(\`Doc \${on ? "restored" : "kept"}\`)).toBeVisible()`,
      // Only a count of none is let through page-wide: every read that wants the words there is still a hit.
      `await expect(page.getByText("Doc restored")).not.toBeVisible()`,
      `await expect(page.getByText("Doc restored")).toContainText("restored")`,
      `await expect(page.getByText("Doc restored")).not.toHaveCount(0)`,
    ])
      expect.soft(reads(bad), bad).toBe(1)
    // A const at the top of the spec, as specs keep their words.
    const SAID = `const SAID = "Doc restored"\nasync function f(page: Page) { await expect(page.getByText(SAID, { exact: true })).toHaveCount(1) }`
    expect.soft(pageWideReads("x.spec.ts", SAID, { words, elsewhere }), SAID).toHaveLength(1)
    for (const good of [
      `await expect(toast(page, "Doc restored")).toBeVisible()`,
      `await expect(toastRegion(page).getByText("Doc restored")).toBeVisible()`,
      `await expect(panel.getByText("Doc restored")).toBeVisible()`,
      `await expect(page.getByRole("dialog").getByText("Doc restored")).toBeVisible()`,
      `await expect(page.getByText("Restored")).toBeVisible()`,
      `await expect(page.getByText("Design review")).toBeVisible()`,
      `await expect(page.getByText(/admins/)).toBeVisible()`,
      `await expect(page.getByText("Check your connection, then try again.")).toBeVisible()`,
      // Mostly a hole's words: as likely the event's own title in its card.
      `await expect(page.getByText("Design review” to Friday")).toBeVisible()`,
      `await expect(page.getByText("Moved “Design review and the launch plan for Q3” to Friday")).toBeVisible()`,
      // A count of none, page-wide: the announcer only adds matches, so it can't fool it, and it also sees words drawn
      // outside the toast list (the stronger read: N1 of CR-VERDICT-657).
      `await expect(page.getByText("Doc restored")).toHaveCount(0)`,
      `const SAID = "Doc restored"; await expect(page.getByText(SAID), "no toast").toHaveCount(0)`,
      `const SHORT = "Restored"; await expect(page.getByText(SHORT)).toBeVisible()`,
      `await expect(page.getByText(\`\${who} to \${when}\`)).toBeVisible()`,
    ])
      expect.soft(reads(good), good).toBe(0)
  })

  it("are collected from a toast handle's .update too, so they don't count as drawn elsewhere", () => {
    const at = (name: string, src: string) => {
      const file = join(ROOT, "toast-handle-fixture", name)
      parsed.set(file, ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS))
      return file
    }
    const fixture = collectToastCopy([
      at("plain.ts", `export function failed() { toast({ title: "Couldn't save the zz plan" }) }`),
      at(
        "handle.ts",
        [
          `export function save(ok: boolean) {`,
          `  const note = toast({ tone: "loading", title: "Saving the zz plan" })`,
          `  if (ok) note.update({ id: note.id, title: "Saved the zz plan" })`,
          `  else note.update({ id: note.id, title: "Couldn't save the zz plan" })`,
          `  const maybe = ok ? null : toast({ title: "Checking the zz plan" })`,
          `  maybe?.update({ id: maybe.id, description: "Still checking the zz plan" })`,
          `  handOn(note)`,
          `}`,
          `function handOn(n) { n.update({ ...{ title: "Handed the zz plan on" } }) }`,
        ].join("\n"),
      ),
    ])
    const said = (s: string) => [...fixture.words.values()].some((c) => c.parts.length === 1 && c.parts[0] === s && c.at.startsWith("toast-handle-fixture/"))
    for (const w of ["Saved the zz plan", "Still checking the zz plan", "Handed the zz plan on"]) expect.soft(said(w), `a handle's .update says "${w}"`).toBe(true)
    // A plain toast says it too: the handle's words are not drawn elsewhere, so a page-wide read of them is a hit.
    expect.soft(fixture.elsewhere.some((p) => p.join("") === "Couldn't save the zz plan"), "drawn elsewhere").toBe(false)
    const read = `async function f(page: Page) { await expect(page.getByText("Couldn't save the zz plan", { exact: true })).toBeVisible() }`
    expect(pageWideReads("x.spec.ts", read, fixture), read).toHaveLength(1)
  })
})

/** Toast copy the collector found when this guard was written (1,342 on 25 Nov), less room for copy that goes. */
const FLOOR = 1_200
