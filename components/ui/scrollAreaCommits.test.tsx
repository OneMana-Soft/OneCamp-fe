import { renders } from "@/lib/testing/reactRenders"
import { afterEach, describe, expect, it } from "vitest"
import { act, cleanup, render } from "@testing-library/react"
import { useState } from "react"
import { ScrollArea } from "@/components/ui/scroll-area"

// A page that draws its body in a ScrollArea draws it again on every key
// (the search page, fluid-13). Radix's Root composes its ref with a callback
// made as it renders, so each render of it let the old ref go and took the
// new one in the commit (its node set to null, then back), and React drew
// once more for nothing: an empty commit after every key, 12 of the phone's
// 58 commits for "launch email" (V-1828, budget 51).
afterEach(cleanup)

describe("a ScrollArea whose caller draws new children", () => {
  it("draws them in one commit, with no empty commit after it, and its scroll frame isn't drawn again", () => {
    let type!: (text: string) => void
    function Page() {
      const [text, setText] = useState("l")
      type = setText
      return (
        <ScrollArea className="h-40">
          <p data-typed="">{text}</p>
        </ScrollArea>
      )
    }
    render(<Page />)
    for (const text of ["la", "lau", "laun", "launc", "launch"]) {
      renders.reset()
      act(() => type(text))
      expect(document.querySelector("[data-typed]")?.textContent).toBe(text)
      expect(renders.commits, `commits for "${text}"`).toBe(1)
      expect(renders.idle, `empty commits for "${text}"`).toBe(0)
      // Radix's Root and Viewport (displayName ScrollArea, ScrollAreaViewport) stay as they were.
      expect(renders.of("ScrollAreaViewport"), `the viewport for "${text}": ${renders.top()}`).toBe(0)
    }
  })

  it("still takes the caller's ref, class and props", () => {
    const ref = { current: null as HTMLDivElement | null }
    render(
      <ScrollArea ref={ref} className="h-40" dir="rtl" data-probe="">
        <p>row</p>
      </ScrollArea>,
    )
    expect(ref.current?.getAttribute("dir")).toBe("rtl")
    expect(ref.current?.className).toContain("h-40")
    expect(ref.current?.hasAttribute("data-probe")).toBe(true)
    expect(ref.current?.querySelector("[data-radix-scroll-area-viewport] p")?.textContent).toBe("row")
  })
})
