// @vitest-environment node
import { readFileSync } from "node:fs"
import postcss, { type AtRule, type Rule } from "postcss"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { designSystem } from "@/lib/testing/tailwindClasses"

// A FIELD IS 16PX ON A TOUCH SCREEN (UX-REVIEW 7 Dec A15). iOS zooms the page
// in on any field under 16px as it takes focus, and leaves it zoomed. The app
// raises the small sizes on a touch screen (app/globals.css NO ZOOM ON FOCUS),
// but only on a field that carries a size class: the invite's email field was
// 14px from app/styles/admin/people.css with no class, and autofocused, so
// the Invite people sheet zoomed the page the moment it opened; the setup's
// chip field was 14px from 768px wide, an iPad's; a doc set in small text was
// 14px on a phone. And the formula editor's caret ran away from its text: its
// textarea was raised to 16px, the coloured copy under it (its mirror) stayed
// 13px.
//
// It fails when:
//   1. a field a person types in (an input that takes text, a textarea, a
//      select, Input, Textarea, a component named for one, a contentEditable)
//      carries a size class under 16px that the NO ZOOM rule doesn't raise or
//      that is important (`!text-sm` beats the rule), or an inline size under
//      16px;
//   2. a stylesheet sizes a field (the rule's subject) under 16px, outside a
//      fine pointer's media, with no rule in the same file that raises that
//      selector to 16px on a coarse pointer;
//   3. a field whose text another element draws (text-transparent with a
//      caret colour) has no data-field-mirror beside it with the same size,
//      leading, padding and face, or the NO ZOOM rule doesn't raise the
//      mirrors with the fields.
// Its baseline is none.

const ROOTS = ["app", "components", "context", "hooks", "lib", "store"]
const GLOBALS = readFileSync("app/globals.css", "utf8")
const NO_ZOOM = (() => {
  const from = GLOBALS.indexOf("NO ZOOM ON FOCUS")
  const block = GLOBALS.slice(from, GLOBALS.indexOf("font-size: 1rem", from))
  return { block, raised: new Set([...block.matchAll(/\.((?:[a-z]+\\:)?text-[a-z0-9-]+)/g)].map((m) => m[1].replace("\\:", ":"))) }
})()

const NOT_TEXT = new Set(["checkbox", "radio", "range", "file", "color", "hidden", "button", "submit", "reset", "image"])

/** A length in px: px and rem (16px), or a theme token's; null for what can't be told (em, calc, a var it doesn't know). */
function pxOf(value: string, theme: (name: string) => string | null | undefined): number | null {
  let v = value.trim()
  const token = /^var\((--[\w-]+)\)$/.exec(v)
  if (token) v = String(theme(token[1]) ?? "")
  const m = /^([\d.]+)(px|rem)$/.exec(v.trim())
  return m ? (m[2] === "rem" ? Number(m[1]) * 16 : Number(m[1])) : null
}

/** The rule's subject: its last compound, the element the declarations land on. */
const subjectOf = (selector: string) => selector.trim().split(/\s*[\s>+~]\s*(?![^[(]*[\])])/).pop() ?? ""
/** Whether a selector's subject is a field a person types in. */
function sizesAField(selector: string): boolean {
  const subject = subjectOf(selector)
  if (subject.includes("::")) return false
  return /(^|[^\w-])(input|textarea|select)(?![\w-])|\[contenteditable(?!=["']?false)|\.ProseMirror(?![\w-])/.test(subject)
}
/** Inside a media query only a mouse or trackpad meets. */
const fineOnly = (node: Rule) => {
  for (let p = node.parent; p; p = p.parent as typeof p) if (p.type === "atrule" && /pointer:\s*fine|hover:\s*hover/.test((p as AtRule).params)) return true
  return false
}
const coarse = (node: Rule) => {
  for (let p = node.parent; p; p = p.parent as typeof p) if (p.type === "atrule" && /pointer:\s*coarse/.test((p as AtRule).params)) return true
  return false
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim()

describe("a field a person types in is 16px on a touch screen", () => {
  it("1. no field carries a size under 16px that the NO ZOOM rule doesn't raise", async () => {
    const ds = await designSystem()
    // A size and whether it is important: `!text-sm` is "0.875rem !important", and it beats the NO ZOOM rule's plain 1rem.
    const sizeOf = new Map<string, { px: number | null; important: boolean }>()
    const size = (token: string) => {
      if (!sizeOf.has(token)) {
        const css = ds.candidatesToCss([token])[0]
        const m = css && /font-size:\s*([^;!]+)(!important)?/.exec(css)
        sizeOf.set(token, { px: m ? pxOf(m[1], (n) => ds.theme.get([n])) : null, important: !!m?.[2] })
      }
      return sizeOf.get(token)!
    }
    const offenders: string[] = []
    for (const file of sourceFiles(ROOTS, /\.tsx$/)) {
      const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const visit = (node: ts.Node) => {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(sf)
          const attrs = new Map(node.attributes.properties.filter(ts.isJsxAttribute).map((a) => [a.name.getText(sf), a] as const))
          const literal = (name: string) => {
            const init = attrs.get(name)?.initializer
            return init && ts.isStringLiteral(init) ? init.text : undefined
          }
          const editable = attrs.get("contentEditable")
          // A wrapper too, by its name (ResizeableTextInput, a Textarea of its own): its className lands on the field.
          const field =
            (/(^input|Input)$/.test(tag) && !NOT_TEXT.has(literal("type") ?? "")) ||
            /(^textarea|Textarea|^select)$/.test(tag) ||
            (!!editable && !/false/.test(editable.initializer?.getText(sf) ?? ""))
          if (field) {
            const where = `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} <${tag}>`
            const words: string[] = []
            const strings = (n: ts.Node): void => {
              if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) words.push(n.text)
              else if (ts.isTemplateExpression(n)) words.push(n.head.text, ...n.templateSpans.map((s) => s.literal.text))
              else ts.forEachChild(n, strings)
            }
            const className = attrs.get("className")?.initializer
            if (className) strings(className)
            for (const token of words.join(" ").split(/\s+/).filter(Boolean)) {
              const { px, important } = size(token)
              if (px !== null && px < 16 && (important || !NO_ZOOM.raised.has(token))) offenders.push(`${where} ${token} (${px}px${important ? " !important" : ""})`)
            }
            const style = attrs.get("style")?.initializer?.getText(sf) ?? ""
            const inline = /fontSize:\s*["']?([\d.]+)(px|rem)?/.exec(style)
            if (inline && (inline[2] === "rem" ? Number(inline[1]) * 16 : Number(inline[1])) < 16) offenders.push(`${where} style fontSize ${inline[1]}${inline[2] ?? ""}`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(offenders).toEqual([])
  }, 60_000)

  it("2. no stylesheet sizes a field under 16px without raising it on a coarse pointer", async () => {
    const ds = await designSystem()
    const theme = (n: string) => ds.theme.get([n])
    const offenders: string[] = []
    for (const file of sourceFiles(ROOTS, /\.css$/)) {
      const root = postcss.parse(readFileSync(file, "utf8"), { from: file })
      const raised: string[] = []
      root.walkRules((rule) => {
        if (!coarse(rule)) return
        rule.walkDecls("font-size", (d) => {
          const px = pxOf(d.value, theme)
          if ((px !== null && px >= 16) || /^max\(\s*(16px|1rem)/.test(d.value.trim())) raised.push(...rule.selectors.map(norm))
        })
      })
      root.walkDecls("font-size", (d) => {
        const rule = d.parent as Rule
        if (rule.type !== "rule" || fineOnly(rule) || coarse(rule)) return
        const px = pxOf(d.value, theme)
        if (px === null || px >= 16) return
        for (const selector of rule.selectors.filter(sizesAField).map(norm))
          // Raised by a rule for the same selector, or for the same field narrowed (a ProseMirror that is editable).
          if (!raised.some((r) => r === selector || r.startsWith(selector))) offenders.push(`${file}:${d.source?.start?.line} ${selector} { font-size: ${d.value} }`)
      })
    }
    expect(offenders).toEqual([])
  })

  it("3. a field whose text another element draws has a mirror of the same type, which the NO ZOOM rule raises with it", () => {
    expect(NO_ZOOM.block, "the NO ZOOM rule raises [data-field-mirror] with the fields").toContain("[data-field-mirror]")
    const TYPE = /^(?:(?:[a-z]+:)?(?:text-|leading-|font-(?:mono|sans|serif)$|p[xytrbl]?-))/
    const offenders: string[] = []
    for (const file of sourceFiles(ROOTS, /\.tsx$/)) {
      const sf = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
      const classOf = (el: ts.JsxOpeningLikeElement) => {
        const init = el.attributes.properties.find((a): a is ts.JsxAttribute => ts.isJsxAttribute(a) && a.name.getText(sf) === "className")?.initializer
        return init && ts.isStringLiteral(init) ? init.text.split(/\s+/) : []
      }
      const visit = (node: ts.Node) => {
        if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && /^(textarea|input|Textarea|Input)$/.test(node.tagName.getText(sf))) {
          const own = classOf(node)
          if (own.includes("text-transparent") && own.some((c) => c.startsWith("caret-"))) {
            const parent = (ts.isJsxSelfClosingElement(node) ? node.parent : node.parent.parent) as ts.Node
            const siblings = ts.isJsxElement(parent) ? parent.children : ts.factory.createNodeArray<ts.JsxChild>([])
            const mirror = siblings
              .map((c) => (ts.isJsxElement(c) ? c.openingElement : ts.isJsxSelfClosingElement(c) ? c : null))
              .find((el) => el?.attributes.properties.some((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === "data-field-mirror"))
            const where = `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`
            // Its size, leading, padding and face, at each width; colours and a placeholder's look are its own.
            const type = (cls: string[]) =>
              cls.filter((c) => TYPE.test(c) && /^(?:(?:sm|md|lg|xl|2xl):)?[^:]+$/.test(c) && !/(^|:)text-(transparent|ink|foreground|muted|brand)/.test(c)).sort().join(" ")
            if (!mirror) offenders.push(`${where}: no data-field-mirror beside it`)
            else if (type(classOf(mirror)) !== type(own)) offenders.push(`${where}: mirror "${type(classOf(mirror))}" against field "${type(own)}"`)
          }
        }
        ts.forEachChild(node, visit)
      }
      visit(sf)
    }
    expect(offenders).toEqual([])
  })
})
