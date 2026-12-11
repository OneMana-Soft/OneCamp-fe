// @vitest-environment node
import { readFileSync } from "node:fs"
import ts from "typescript"
import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { designSystem, mustFollow, shapeOf, widthOf, type Band, type Shape } from "@/lib/testing/tailwindClasses"

// THE WIDER WINDOW'S CLASS WINS (BOOKFIX-1, 11 Dec 2026). A public booking
// page at 1,048 px or wider showed no times once a day was picked: its card
// said `sm:max-w-[740px] min-[1048px]:max-w-[1000px]`, and Tailwind v4 wrote
// the 1,048 px rule BEFORE the 640 px one, so sm won and the card stayed
// 740 px wide with the times clipped past its right edge. Tailwind orders
// widths by their unit first and their number second: every px width (an
// arbitrary `min-[1048px]`, the theme's 3xl at 1600px, `@min-[820px]`) came
// before every rem one (sm to 2xl, the container sizes @xl, @3xl). So every
// width is rem now, the theme's own unit (1,048 px is 65.5rem), and one
// order holds them all. A breakpoint made of widths shares their unit: the
// booking card's columns are rem too, or a 12 px default font moves 65.5rem
// to 786 px while 1,000 px of columns stay put and clip again.
//
// It fails when two classes on one element (one className, cn call or string
// of classes, or one @apply) set the same property under two window or
// container widths, one band inside the other, and Tailwind writes the
// narrower band's rule first, so the wider band's rule wins inside it. And it
// fails when any two width variants the app writes, each on its own, would
// come out in the wrong order: an element that pairs them later breaks the
// same way. Fix the order (a breakpoint's unit, a container size's unit),
// never the guard. Its baseline is none. A width it can't measure (a calc(),
// a min()) fails too: Tailwind writes those before sm, and a class this
// passed over was a class it couldn't see (CODE-REVIEWER-914).

const ROOTS = ["app", "components", "context", "hooks", "lib", "store"]
const CLASS_CALLS = new Set(["cn", "clsx", "cva", "cx", "twMerge", "classNames"])

const label = (b: Band) => (b.hi === Infinity ? `>= ${b.lo}px` : b.lo === 0 ? `< ${b.hi}px` : `${b.lo}px to ${b.hi}px`)

/** Splits a class at its top-level colons: its variants, then the utility. */
const segments = (token: string): string[] => {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < token.length; i++) {
    const ch = token[i]
    if (ch === "[" || ch === "(") depth++
    else if (ch === "]" || ch === ")") depth--
    else if (ch === ":" && depth === 0) {
      out.push(token.slice(from, i))
      from = i + 1
    }
  }
  out.push(token.slice(from))
  return out
}

export interface ClassGroup {
  where: string
  tokens: string[]
}

/**
 * The classes a file puts on one element together: every className (or
 * *ClassName prop) and every cn, clsx or cva call, as one group, and every
 * other string as its own (a `const WIDTH = "sm:… min-[…]:…"` handed to a
 * cn somewhere else). A CSS file gives each @apply.
 */
export function classGroups(file: string, source = readFileSync(file, "utf8")): ClassGroup[] {
  const groups: ClassGroup[] = []
  if (file.endsWith(".css")) {
    for (const m of source.matchAll(/@apply\s+([^;]+);/g)) {
      const line = source.slice(0, m.index).split("\n").length
      groups.push({ where: `${file}:${line}`, tokens: m[1].split(/\s+/).filter(Boolean) })
    }
    return groups
  }
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const at = (node: ts.Node) => `${file}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1}`
  const texts = (node: ts.Node): string[] => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [node.text]
    // A part that runs into an expression (`hue-${x}`) is a name's start, not a class. The tail's last word runs into
    // nothing: it's a class (`${LABEL} mb-1.5` never gave mb-1.5, nor any width written after it, CODE-REVIEWER-916).
    if (ts.isTemplateExpression(node))
      return [
        node.head.text.replace(/\S+$/, ""),
        ...node.templateSpans.map((s) => {
          const text = s.literal.text.replace(/^\S+/, "")
          return ts.isTemplateTail(s.literal) ? text : text.replace(/\S+$/, "")
        }),
      ]
    return []
  }
  const visit = (node: ts.Node, group: ClassGroup | null) => {
    let mine = group
    const owns = (ts.isJsxAttribute(node) && /classname$/i.test(node.name.getText(sf))) || (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && CLASS_CALLS.has(node.expression.text))
    if (owns && !group) {
      mine = { where: at(node), tokens: [] }
      groups.push(mine)
    }
    const words = texts(node).flatMap((t) => t.split(/\s+/)).filter(Boolean)
    if (words.length) {
      if (mine) mine.tokens.push(...words)
      else groups.push({ where: at(node), tokens: words })
    }
    ts.forEachChild(node, (child) => visit(child, mine))
  }
  visit(sf, null)
  return groups
}

/** A class that may sit under a width: it has a variant, and no template's leftovers (`[&>*]`, `min(1000px,100%)` and `[content:'x']` are classes). */
const mayHaveWidth = (token: string) => token.includes(":") && !/[{}$`]/.test(token) && !token.startsWith("http")

async function measure(tokens: Iterable<string>) {
  const ds = await designSystem()
  const all = [...new Set(tokens)]
  const css = ds.candidatesToCss(all)
  const shapes = new Map<string, Shape>()
  // A class Tailwind writes with a width this can't measure.
  const unmeasured: string[] = []
  all.forEach((token, i) => {
    const shape = css[i] ? shapeOf(css[i]!) : null
    if (css[i] && !shape) unmeasured.push(token)
    if (shape && shape.bands.size > 0) shapes.set(token, shape)
  })
  return { ds, shapes, unmeasured }
}

/** The app's scripts and stylesheets, by the guards' one walk. */
const SOURCES = [...sourceFiles(ROOTS, /\.tsx?$/).filter((f) => !f.endsWith(".d.ts")), ...sourceFiles(ROOTS, /\.css$/)]

let parsed: ClassGroup[] | undefined
/** Every file's class groups, parsed once for the three tests that read them all. */
const appGroups = () => (parsed ??= SOURCES.flatMap((f) => classGroups(f)))

/** Every pair in a group where the narrower band's rule comes first, so the wider band's wins inside it. */
export async function misorderedPairs(groups: ClassGroup[]): Promise<string[]> {
  const { ds, shapes } = await measure(groups.flatMap((g) => g.tokens.filter(mayHaveWidth)))
  const out: string[] = []
  for (const g of groups) {
    const widthy = [...new Set(g.tokens)].filter((t) => shapes.has(t))
    if (widthy.length < 2) continue
    const order = new Map(ds.getClassOrder(widthy))
    for (const inner of widthy)
      for (const outer of widthy) {
        if (inner === outer || !mustFollow(shapes.get(inner)!, shapes.get(outer)!)) continue
        const a = order.get(inner)
        const b = order.get(outer)
        if (a != null && b != null && a < b) out.push(`${g.where} ${outer} wins over ${inner} inside ${[...shapes.get(inner)!.bands.values()].map(label).join(", ")}`)
      }
  }
  return out
}

/** Every two width variants the app writes that Tailwind would put in the wrong order: a wider min-width (or a narrower max-width) first. */
export async function misorderedVariants(tokens: string[]): Promise<string[]> {
  const variants = new Set<string>()
  for (const t of tokens.filter(mayHaveWidth)) segments(t).slice(0, -1).forEach((v) => variants.add(v))
  const probes = [...variants].map((v) => `${v}:block`)
  const { ds, shapes } = await measure(probes)
  // A width variant on its own: one band, and nothing else around display.
  const lone = probes.filter((p) => {
    const s = shapes.get(p)
    return s && s.bands.size === 1 && [...s.sets.keys()].join() === " | display"
  })
  const order = new Map(ds.getClassOrder(lone))
  const out: string[] = []
  for (const a of lone)
    for (const b of lone) {
      const [[axisA, x]] = [...shapes.get(a)!.bands]
      const [[axisB, y]] = [...shapes.get(b)!.bands]
      if (axisA !== axisB || order.get(a)! >= order.get(b)!) continue
      // a is written first, so b must be the narrower band: a higher min, or a lower max.
      const mins = x.hi === Infinity && y.hi === Infinity && x.lo > y.lo
      const maxes = x.lo === 0 && y.lo === 0 && x.hi < y.hi
      if (mins || maxes) out.push(`${a.slice(0, -6)} (${axisA} ${label(x)}) is written before ${b.slice(0, -6)} (${label(y)})`)
    }
  return out
}

describe("a narrower width's class wins inside its band", () => {
  it("is written after the wider band's class on one element", async () => {
    expect(await misorderedPairs(appGroups())).toEqual([])
  }, 120_000)

  it("holds for every two width variants the app writes", async () => {
    expect(await misorderedVariants(appGroups().flatMap((g) => g.tokens))).toEqual([])
  }, 120_000)

  it("measures every width the app writes", async () => {
    expect((await measure(appGroups().flatMap((g) => g.tokens).filter(mayHaveWidth))).unmeasured).toEqual([])
  }, 120_000)

  it("reads a class's band and what it sets", async () => {
    const { shapes } = await measure(["sm:max-w-[740px]", "min-[1048px]:max-w-[1000px]", "sm:max-[1048px]:border-t", "min-[1048px]:border-l", "@min-[520px]:flex", "@3xl:grid", "max-sm:h-11", "md:h-10"])
    const s = (t: string) => shapes.get(t)!
    expect(s("sm:max-w-[740px]").bands.get("window")).toEqual({ lo: 640, hi: Infinity })
    expect(s("sm:max-[1048px]:border-t").bands.get("window")).toEqual({ lo: 640, hi: 1048 })
    expect(s("@3xl:grid").bands.get("container")).toEqual({ lo: 768, hi: Infinity })
    expect(s("max-sm:h-11").bands.get("window")).toEqual({ lo: 0, hi: 640 })
    // The booking card's bug: the 1,048 px width must come after the 640 px one.
    expect(mustFollow(s("min-[1048px]:max-w-[1000px]"), s("sm:max-w-[740px]"))).toBe(true)
    expect(mustFollow(s("sm:max-w-[740px]"), s("min-[1048px]:max-w-[1000px]"))).toBe(false)
    // Two bands that don't overlap, or two properties, are no pair; nor are a window and a container.
    expect(mustFollow(s("min-[1048px]:border-l"), s("sm:max-[1048px]:border-t"))).toBe(false)
    expect(mustFollow(s("@3xl:grid"), s("@min-[520px]:flex"))).toBe(true)
    expect(mustFollow(s("md:h-10"), s("max-sm:h-11"))).toBe(false)
  })

  it("finds the booking card's pair and the groups it lives in", async () => {
    const groups = classGroups("x.tsx", `const W = { 2: "sm:max-w-[740px] min-[1048px]:max-w-[1000px]" }\nconst a = <div className={cn("p-2 sm:px-6", wide && "min-[1048px]:px-5")} />`)
    expect(groups.map((g) => g.tokens)).toEqual([["sm:max-w-[740px]", "min-[1048px]:max-w-[1000px]"], ["p-2", "sm:px-6", "min-[1048px]:px-5"]])
    expect(classGroups("x.css", `.a {\n  @apply sm:px-6 min-[1048px]:px-5;\n}`)).toEqual([{ where: "x.css:2", tokens: ["sm:px-6", "min-[1048px]:px-5"] }])
    // The trap is Tailwind's and stays: a px width still comes before every rem one, so the pair above is caught...
    expect(await misorderedPairs(groups)).toEqual([
      "x.tsx:1 sm:max-w-[740px] wins over min-[1048px]:max-w-[1000px] inside >= 1048px",
      "x.tsx:2 sm:px-6 wins over min-[1048px]:px-5 inside >= 1048px",
    ])
    expect(await misorderedVariants(["min-[1048px]:block", "sm:block"])).toEqual(["min-[1048px] (window >= 1048px) is written before sm (>= 640px)"])
    // ...and in rem, the theme's unit, it comes out in order, as the theme's 3xl now does after 2xl.
    const ds = await designSystem()
    const order = new Map(ds.getClassOrder(["sm:max-w-[740px]", "min-[65.5rem]:max-w-[1000px]", "3xl:max-w-[1200px]", "2xl:max-w-[1100px]"]))
    expect(order.get("sm:max-w-[740px]")! < order.get("min-[65.5rem]:max-w-[1000px]")!).toBe(true)
    expect(order.get("2xl:max-w-[1100px]")! < order.get("3xl:max-w-[1200px]")!).toBe(true)
  })

  it("sees a width it can't measure, and a class with a comma in it", async () => {
    // A calc() breakpoint is a width all the same, and Tailwind writes it before sm: "measures every width" fails on it.
    expect(widthOf("@media (width >= calc(65rem + 8px))")).toBe(null)
    expect(widthOf("@media (hover: hover)")).toBe(undefined)
    expect((await measure(["min-[calc(65rem+8px)]:max-w-[1000px]", "sm:block"])).unmeasured).toEqual(["min-[calc(65rem+8px)]:max-w-[1000px]"])
    // The release's bug written with min(), a comma in the class, is caught like the plain one.
    const groups = classGroups("x.tsx", `const W = "sm:max-w-[740px] min-[1048px]:max-w-[min(1000px,100%)]"`)
    expect(await misorderedPairs(groups)).toEqual(["x.tsx:1 sm:max-w-[740px] wins over min-[1048px]:max-w-[min(1000px,100%)] inside >= 1048px"])
  })

  // CODE-REVIEWER-916: both forms below put the release's bug back and left the guard green.
  it("reads a template's last class, and a width paired with another feature", async () => {
    const tail = classGroups("x.tsx", "const a = <i className={`${a} sm:max-w-[740px] min-[1048px]:max-w-[1000px]`} />")
    expect(tail.map((g) => g.tokens)).toEqual([["sm:max-w-[740px]", "min-[1048px]:max-w-[1000px]"]])
    expect(await misorderedPairs(tail)).toEqual(["x.tsx:1 sm:max-w-[740px] wins over min-[1048px]:max-w-[1000px] inside >= 1048px"])
    // A word that runs into the next expression is still a name's start.
    expect(classGroups("x.tsx", "const a = <i className={`p-2 hue-${a} sm:px-6 w-${b}`} />")[0].tokens).toEqual(["p-2", "sm:px-6"])
    // Tailwind writes an arbitrary query after min-[65.5rem], so its 740 px wins on every mouse computer.
    expect(widthOf("@media (min-width:40rem) and (hover:hover)")).toEqual({ axis: "window", band: { lo: 640, hi: Infinity } })
    const hover = classGroups("x.tsx", `const W = "sm:max-w-[46.25rem] [@media(min-width:40rem)_and_(hover:hover)]:max-w-[46.25rem] min-[65.5rem]:max-w-[62.5rem]"`)
    expect(await misorderedPairs(hover)).toEqual(["x.tsx:1 [@media(min-width:40rem)_and_(hover:hover)]:max-w-[46.25rem] wins over min-[65.5rem]:max-w-[62.5rem] inside >= 1048px"])
  })
})
