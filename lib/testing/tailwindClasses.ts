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
  /** Where each class's rules sit in the CSS Tailwind writes for these classes together (null: not a class). */
  getClassOrder(classes: string[]): [string, bigint | null][]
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

/** A band of widths in px, from `lo` up to but not including `hi`. */
export type Band = { lo: number; hi: number }

/** What a class does at its widths: the band per axis (the window, or a container by name), and each property it sets, by the selectors and at-rules around it. */
export type Shape = { bands: Map<string, Band>; sets: Map<string, string> }

/** A length in px; a rem or em counts `root` px, the browser's default font (16 px unless its reader changed it). Null for anything else: calc(), min(), %. */
export const px = (length: string, root = 16): number | null => {
  const m = /^(-?\d*\.?\d+)(px|rem|em)$/.exec(length.trim())
  return m ? Number(m[1]) * (m[2] === "px" ? 1 : root) : null
}

const WIDTH = /^\((?:width\s*(>=|>|<=|<)\s*([^)]+)|(min|max)-width\s*:\s*([^)]+))\)$/

/**
 * A header's width band and its axis; undefined when it isn't a width query,
 * null when it is one this can't measure. A feature beside the width, such as
 * (hover: hover), is taken to hold: the band is where the class applies on a
 * device it's written for. Read as "no width", `[@media(min-width:40rem)_and_
 * (hover:hover)]` put the booking card's bug back unseen (CODE-REVIEWER-916).
 */
export function widthOf(header: string, root = 16): { axis: string; band: Band } | null | undefined {
  const m = /^@(media|container)\s+(?:([\w-]+)\s+)?(\(.*\))$/.exec(header.trim())
  if (!m) return undefined
  const band: Band = { lo: 0, hi: Infinity }
  let widths = 0
  for (const part of m[3].split(/\s+and\s+/)) {
    const w = WIDTH.exec(part.trim())
    if (!w) {
      // A width this can't read, such as (width >= calc(65rem + 8px)), is a width all the same: not "no width".
      if (/\bwidth\b/.test(part)) return null
      continue
    }
    widths++
    const op = w[1] ?? (w[3] === "min" ? ">=" : "<=")
    const at = px(w[2] ?? w[4], root)
    if (at === null) return null
    if (op === ">=") band.lo = Math.max(band.lo, at)
    else if (op === ">") band.lo = Math.max(band.lo, at + 0.01)
    else if (op === "<") band.hi = Math.min(band.hi, at)
    else band.hi = Math.min(band.hi, at + 0.01)
  }
  return widths ? { axis: m[1] === "media" ? "window" : `container ${m[2] ?? ""}`.trim(), band } : undefined
}

/** A class's CSS, as Tailwind writes it, read into its shape (rem at `root` px); null when a width in it can't be measured. */
export function shapeOf(css: string, root = 16): Shape | null {
  const bands = new Map<string, Band>()
  const sets = new Map<string, string>()
  // Per open block: the header it adds to a property's place, "" for none, null for a block to pass over (@property).
  const open: (string | null)[] = []
  let text = ""
  const set = () => {
    const decl = text.trim()
    text = ""
    const colon = decl.indexOf(":")
    if (colon < 1 || open.length === 0 || open.includes(null)) return
    sets.set(`${open.filter(Boolean).join(" > ")} | ${decl.slice(0, colon).trim()}`, decl.slice(colon + 1).trim())
  }
  let self = false
  for (const ch of css) {
    if (ch === "{") {
      const header = text.trim()
      text = ""
      if (open.length === 0 && /^@(property|keyframes|font-face)\b/.test(header)) {
        open.push(null)
        continue
      }
      // The class's own selector, wherever its at-rules put it.
      if (!self && header.startsWith(".")) {
        self = true
        open.push("")
        continue
      }
      const w = widthOf(header, root)
      if (w === null) return null
      if (w) {
        const was = bands.get(w.axis) ?? { lo: 0, hi: Infinity }
        bands.set(w.axis, { lo: Math.max(was.lo, w.band.lo), hi: Math.min(was.hi, w.band.hi) })
      }
      open.push(w ? "" : header)
    } else if (ch === "}") {
      set()
      open.pop()
    } else if (ch === ";") set()
    else text += ch
  }
  return { bands, sets }
}

/** Whether `inner`'s rule must come after `outer`'s: they set one property to two values, and `inner`'s band lies inside `outer`'s on one axis (the same on any other). */
export function mustFollow(inner: Shape, outer: Shape): boolean {
  if (inner.bands.size === 0 || inner.bands.size !== outer.bands.size) return false
  let narrower = 0
  for (const [axis, a] of inner.bands) {
    const b = outer.bands.get(axis)
    if (!b) return false
    if (a.lo === b.lo && a.hi === b.hi) continue
    if (a.lo < b.lo || a.hi > b.hi) return false
    narrower++
  }
  if (narrower !== 1) return false
  for (const [where, value] of inner.sets) {
    const other = outer.sets.get(where)
    if (other !== undefined && other !== value && value.endsWith("!important") === other.endsWith("!important")) return true
  }
  return false
}

/**
 * What an element with these classes gets for one CSS property in a window
 * `width` px wide, with a default font of `root` px, as the browser would
 * pick it from Tailwind's CSS: of the classes that set the property on the
 * element itself at that width, the one written last (an !important one over
 * the rest). Null when none sets it. A test asks this, not the class text:
 * `sm:max-w-[740px] min-[1048px]:max-w-[1000px]` read right and gave the
 * booking card 740px at 1,280 (app/breakpointOrderGuard.test.ts). A class
 * under a container width, or one whose width can't be read, throws. A
 * feature beside a width, (hover: hover), holds (widthOf): the answer is a
 * mouse computer's. Its own tests: lib/testing/tailwindClasses.test.ts.
 */
export async function winsAt(classes: string, property: string, width: number, root = 16): Promise<string | null> {
  const ds = await designSystem()
  const tokens = [...new Set(classes.split(/\s+/).filter(Boolean))]
  const css = ds.candidatesToCss(tokens)
  const order = new Map(ds.getClassOrder(tokens))
  let best: { value: string; important: number; at: bigint } | null = null
  for (const [i, token] of tokens.entries()) {
    if (!css[i]) continue
    const shape = shapeOf(css[i]!, root)
    if (!shape) throw new Error(`winsAt can't read the width in ${token}`)
    if ([...shape.bands.keys()].some((axis) => axis !== "window")) throw new Error(`winsAt reads window widths only: ${token}`)
    const value = shape.sets.get(` | ${property}`)
    const at = order.get(token)
    const band = shape.bands.get("window") ?? { lo: 0, hi: Infinity }
    if (value === undefined || at == null || width < band.lo || width >= band.hi) continue
    const important = Number(value.endsWith("!important"))
    if (!best || important > best.important || (important === best.important && at > best.at)) best = { value: value.replace(/\s*!important$/, ""), important, at }
  }
  return best ? best.value : null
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
