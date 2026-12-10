import type { ReactElement } from "react"
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render } from "@testing-library/react"
import { Bookmark } from "@/lib/icons"
import { Bookmark as CopiedBookmark } from "@/components/table/tableMenuIcons"

// tableMenuIcons' Bookmark is a lazy copy of lib/icons' Bookmark, kept in the
// table menus' chunk so the original stays off the app layout's chunk groups
// (MAIN 02:5x 3 Dec). The copy must draw what the original draws: a change to
// the original that the copy misses goes red here.

afterEach(cleanup)

const html = (node: ReactElement) => {
  const { container, unmount } = render(node)
  const out = container.innerHTML
  unmount()
  return out
}

describe("the table menus' copy of the Bookmark icon", () => {
  it("draws what the original draws, with the props a menu item gives it and more", () => {
    for (const p of [{}, { className: "size-4" }, { size: 28, strokeWidth: 1.5, color: "red", "aria-hidden": true as const }, { absoluteStrokeWidth: true, size: 12 }]) {
      const original = html(<Bookmark {...p} />)
      expect(original).toContain("<svg")
      expect(html(<CopiedBookmark {...p} />)).toBe(original)
    }
    expect(CopiedBookmark.displayName).toBe(Bookmark.displayName)
  })
})
