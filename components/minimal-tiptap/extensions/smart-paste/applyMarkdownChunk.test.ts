import { describe, expect, it } from "vitest"
import { reach, sourceOf } from "../../../../scripts/fluidity/reach.mjs"

// slack-11 (7 Dec 2026). A message box's ⌘⇧F (blocks/text.ts) loads
// applyMarkdown, which loads the doc's Markdown converter (markdownBlocks)
// through the same import() the smart paste uses. Turbopack cuts the
// converter's chunks once for each parent, listing what that parent lacks:
// every parent of the smart paste (the links-media chunk) holds
// lib/codec/mediaLink, and a message box's did not, so the key cut three new
// groups and ten of the converter's modules gained a copy. applyMarkdown brings
// mediaLink with it (an export, as a bare import of a module without side
// effects is dropped), so under the key the converter's chunks are the paste's.
const reached = (file: string) => [...reach(file).keys()].some((f) => String(f).endsWith("lib/codec/mediaLink.ts"))

describe("the Markdown key's chunk", () => {
  it("brings mediaLink, which the smart paste's parent holds", () => {
    expect(reached("components/minimal-tiptap/extensions/smart-paste/applyMarkdown.ts")).toBe(true)
    expect(reached("components/minimal-tiptap/extensions/links-media/chunk.ts")).toBe(true)
  })

  it("brings it by an export: a bare import of it is dropped from the chunk", () => {
    // reach() follows a bare import too, so the form is pinned here (build1's `import "@/lib/codec/mediaLink"` cut
    // the converter's groups again, REGROUP 13).
    expect(sourceOf("components/minimal-tiptap/extensions/smart-paste/applyMarkdown.ts")).toMatch(/^export\s*\{[^}]*\}\s*from\s*["']@\/lib\/codec\/mediaLink["']/m)
  })
})
