import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

/**
 * A PRESS IN A LAYER ABOVE NEVER CLOSES THE OVERLAY UNDER IT (UX review 7 Dec, A20; MAIN CR 4930).
 *
 * Every overlay has its onInteractOutside from useReturnFocus (components/ui/returnFocus stayUnderLayers, kept
 * short there: its words count against every route's first load). A press inside a layer drawn in its own portal,
 * a dialog or an alertdialog ([role$=dialog]: a confirm, a dialog, a popover), is not outside the overlay under it:
 * under a modal overlay nothing else can be pressed, so that layer is above it. On a phone Radix waits for the
 * click to tell a tap outside, and that click came once the confirm had answered and gone, so a confirm's Cancel
 * closed the sheet it was asked over. A caller's own onInteractOutside runs after it, for a press still outside.
 *
 * An overlay that passes an onInteractOutside of its own replaces the hook's, so it passes it through
 * stayUnderLayers. overlayFocus's stayBehindConfirm keeps a confirm alone, not a dialog or a popover above, so an
 * overlay never takes it (the phone's event sheet did, CODE-REVIEWER-891). The prop counts however it comes: written
 * on the tag, or as an object's key, spread inline or from a props object the file spreads onto an overlay.
 * components/ui/layerAboveTap.test.tsx and e2e/confirmOverSheet.spec.ts press it; this keeps every overlay on it.
 */

const OVERLAY = /^(?:DialogContent|SheetContent|DrawerContent|(?:Dialog|Sheet|Drawer)Primitive\.Content)$/
/** Through the rule: `={stayUnderLayers(…)}` on a tag, `: stayUnderLayers(…)` as a key. */
const KEPT = /^\{?\s*stayUnderLayers\(/

/** Where the JSX opening tag at `at` ("<Tag …") ends: its first ">" outside braces and attribute quotes. */
function tagEnd(source: string, at: number): number {
  let depth = 0
  let quote = ""
  for (let i = at + 1; i < source.length; i++) {
    const c = source[i]
    if (quote) quote = c == quote ? "" : quote
    else if (c == "{") depth++
    else if (c == "}") depth--
    else if (depth == 0 && (c == '"' || c == "'")) quote = c
    else if (depth == 0 && c == ">") return i
  }
  return source.length
}

/** The JSX tag whose opening part holds `at` (a prop, or a key in an object spread there), or "" for none. */
function tagAround(source: string, at: number): string {
  const tags = [...source.slice(0, at).matchAll(/<([A-Z][\w.]*)[\s/>]/g)]
  for (let i = tags.length - 1; i >= 0; i--) if (tagEnd(source, tags[i].index ?? 0) > at) return tags[i][1]
  return ""
}

/** Each overlay of `source` that takes an onInteractOutside not through the rule, as "<Tag> line N". */
export function ownOutsides(source: string): string[] {
  const out: string[] = []
  const overlays = [...source.matchAll(/<([A-Z][\w.]*)[\s/>]/g)].some((t) => OVERLAY.test(t[1]))
  for (const m of source.matchAll(/\bonInteractOutside[=:]/g)) {
    const at = m.index ?? 0
    if (KEPT.test(source.slice(at + m[0].length))) continue
    let tag = tagAround(source, at)
    if (!tag && m[0].endsWith(":")) {
      // A props object's key, outside any tag: it counts on the overlays the file spreads it onto, and with no
      // spread of it found, in a file that draws an overlay at all (menuOnDemand and barPicker hand theirs to popovers).
      const name = [...source.slice(0, at).matchAll(/\b(?:const|let|var)\s+(\w+)/g)].at(-1)?.[1]
      const spreads = name ? [...source.matchAll(new RegExp(`\\{\\s*\\.\\.\\.\\s*${name}\\s*\\}`, "g"))].map((s) => tagAround(source, s.index ?? 0)) : []
      tag = spreads.find((t) => OVERLAY.test(t)) ?? (spreads.length || !overlays ? "" : "an overlay's props")
    }
    if (tag == "an overlay's props" || OVERLAY.test(tag)) out.push(`<${tag}> line ${source.slice(0, at).split("\n").length}`)
  }
  return out
}

describe("a press in a layer above never closes the overlay under it", () => {
  it("every overlay with an onInteractOutside of its own passes it through stayUnderLayers", () => {
    const files = execFileSync("git", ["ls-files", "*.tsx"], { cwd: process.cwd(), encoding: "utf8" })
      .split("\n")
      .filter((f) => f && !/\.test\.tsx$/.test(f))
    const found = files.flatMap((f) => ownOutsides(readFileSync(join(process.cwd(), f), "utf8")).map((o) => `${f}: ${o}`))
    expect(found, found.join("\n")).toEqual([])
  })

  it("bites on an overlay's own, on a tag or as a key, and not on one through the rule or on a popover", () => {
    expect(ownOutsides('<DialogContent\n  className="x"\n  onInteractOutside={(e) => e.preventDefault()}\n>')).toEqual(["<DialogContent> line 3"])
    expect(ownOutsides("<SheetContent onInteractOutside={save}>")).toEqual(["<SheetContent> line 1"])
    expect(ownOutsides("<DrawerContent onInteractOutside={stayUnderLayers(save)}>")).toEqual([])
    expect(ownOutsides("<PopoverContent onInteractOutside={save}>")).toEqual([])
    // A confirm alone: a dialog or a popover above would still close it.
    expect(ownOutsides("<DrawerContent onInteractOutside={stayBehindConfirm}>")).toEqual(["<DrawerContent> line 1"])
    // A key, spread inline or from a props object.
    expect(ownOutsides('<DialogPrimitive.Content\n  {...{ ...back, onInteractOutside: undefined }}\n  tabIndex={-1}\n>')).toEqual(["<DialogPrimitive.Content> line 2"])
    expect(ownOutsides("const own = {\n  onInteractOutside: save,\n}\nreturn <SheetContent {...own}>")).toEqual(["<SheetContent> line 2"])
    expect(ownOutsides("const own = { onInteractOutside: stayUnderLayers(save) }\nreturn <SheetContent {...own}>")).toEqual([])
    expect(ownOutsides("const own = { onInteractOutside: save }\nreturn <Popover><PopoverContent {...own}></PopoverContent></Popover>")).toEqual([])
    // Not spread where it can be seen, in a file that draws an overlay: it counts.
    expect(ownOutsides("const own = { onInteractOutside: save }\nreturn <Picker props={own}><DrawerContent title={<DrawerTitle>x</DrawerTitle>}>")).toEqual(["<an overlay's props> line 1"])
    // A prop's tag is the one around it, not one drawn inside an earlier prop.
    expect(ownOutsides('<DrawerContent header={<DrawerTitle className="x">x</DrawerTitle>} onInteractOutside={save}>')).toEqual(["<DrawerContent> line 1"])
    expect(ownOutsides("<DrawerContent header={<Picker onInteractOutside={save} />}>")).toEqual([])
  })
})
