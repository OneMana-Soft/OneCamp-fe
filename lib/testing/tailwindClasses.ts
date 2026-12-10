import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join, resolve } from "node:path"
import ts from "typescript"

// The app's classes as the build reads them, for the guards on what a
// className says: Tailwind's own design system loaded from app/globals.css
// (its @theme, @utility and @custom-variant, the CSS it imports), so a
// guard asks Tailwind itself whether a class draws anything and what it sets,
// instead of keeping a second list of the tokens. About a third of a second.

const require = createRequire(join(process.cwd(), "package.json"))

type DesignSystem = {
  parseCandidate(candidate: string): unknown[]
  candidatesToCss(candidates: string[]): (string | null)[]
  theme: { get(names: string[]): string | null | undefined }
}

let loaded: Promise<DesignSystem> | null = null

/** Tailwind's design system for app/globals.css, loaded once per test file. */
export function designSystem(): Promise<DesignSystem> {
  loaded ??= (async () => {
    const tailwind = require("tailwindcss") as { __unstable__loadDesignSystem(css: string, opts: object): Promise<DesignSystem> }
    return tailwind.__unstable__loadDesignSystem(readFileSync("app/globals.css", "utf8"), {
      base: resolve("app"),
      async loadStylesheet(id: string, base: string) {
        let path = id === "tailwindcss" ? require.resolve("tailwindcss/index.css") : id.startsWith(".") ? resolve(base, id) : require.resolve(id)
        // A package's main entry may be its JS: its stylesheet sits beside it.
        if (!path.endsWith(".css") && existsSync(path.replace(/\.[^/.]+$/, ".css"))) path = path.replace(/\.[^/.]+$/, ".css")
        return { path, base: dirname(path), content: readFileSync(path, "utf8") }
      },
      async loadModule(id: string) {
        throw new Error(`globals.css asked for the module ${id}: tailwindClasses loads stylesheets only`)
      },
    })
  })()
  return loaded
}

/** Calls whose string arguments are classes. */
const CLASS_CALLS = new Set(["cn", "clsx", "cva", "cx", "twMerge", "classNames"])
const COMPARE = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken])

export interface ClassUse {
  file: string
  line: number
  token: string
}

/**
 * Every class token a file writes: in a className (or a *ClassName prop), and
 * in the arguments of cn, clsx, cva and their kin. A string compared to
 * something (`look === "row"`), a variant's name (cva's defaultVariants, a
 * compound variant's conditions) and a call's arguments that aren't one of
 * those are not classes. Template literals give their fixed parts.
 */
export function classUses(file: string, source = readFileSync(file, "utf8")): ClassUse[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: ClassUse[] = []
  const take = (lit: ts.Node, text: string) => {
    const line = sf.getLineAndCharacterOfPosition(lit.getStart(sf)).line + 1
    for (const token of text.split(/\s+/)) if (token) out.push({ file, line, token })
  }
  const strings = (node: ts.Node): void => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return take(node, node.text)
    if (ts.isTemplateExpression(node)) {
      // A part that runs into the expression (`hue-${x}`) is a name's start, not a class.
      take(node.head, node.head.text.replace(/\S+$/, ""))
      node.templateSpans.forEach((span) => {
        strings(span.expression)
        take(span.literal, span.literal.text.replace(/^\S+/, "").replace(ts.isTemplateTail(span.literal) ? /$^/ : /\S+$/, ""))
      })
      return
    }
    if (ts.isBinaryExpression(node) && COMPARE.has(node.operatorToken.kind)) return
    if (ts.isCaseClause(node)) return node.statements.forEach(strings)
    if (ts.isCallExpression(node) && !(ts.isIdentifier(node.expression) && CLASS_CALLS.has(node.expression.text))) return
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(sf)
      if (name === "defaultVariants") return
      if (name === "compoundVariants" && ts.isArrayLiteralExpression(node.initializer)) {
        for (const each of node.initializer.elements)
          if (ts.isObjectLiteralExpression(each))
            for (const p of each.properties) if (ts.isPropertyAssignment(p) && /^(className|class)$/.test(p.name.getText(sf))) strings(p.initializer)
        return
      }
      // cn({ "a b": on }): the key is the classes.
      if (ts.isStringLiteral(node.name)) take(node.name, node.name.text)
      return strings(node.initializer)
    }
    ts.forEachChild(node, strings)
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxAttribute(node) && /classname$/i.test(node.name.getText(sf)) && node.initializer) strings(node.initializer)
    else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CLASS_CALLS.has(node.expression.text)) node.arguments.forEach(strings)
    else ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}
