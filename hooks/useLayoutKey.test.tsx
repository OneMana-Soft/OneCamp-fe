import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render } from "@testing-library/react"

import { useLayoutKey } from "@/hooks/useLayoutKey"
import { loadListCommands } from "@/lib/work/workCode"
import { saveViewKey } from "@/lib/work/listCommands"

// CODE-REVIEWER-849 item 3: Ctrl/⌘ + B and Alt + V went to whichever page bound first. A project in a side view draws
// its own list page beside the main one, so the main page's layout swapped (or its view was named) while the side
// view was the active one, or while Focus had set the page aside. Now only the page on screen, in the active view
// (or in the view the key was typed in), answers, as a list's own keys do (hooks/useListKeyboard). The active side
// view is the one SplitPane marks data-split-active; none marked, the main page's.

beforeAll(async () => {
  // The keys' chunk first, so a press is answered at once rather than held till it lands.
  await loadListCommands()
})
beforeEach(() => {
  // jsdom draws nothing: a page is visible unless it sits under [hidden] (a kept tab, a view set aside).
  Object.defineProperty(HTMLElement.prototype, "checkVisibility", {
    value(this: HTMLElement) {
      return !this.closest("[hidden]")
    },
    configurable: true,
  })
})
afterEach(() => {
  cleanup()
  delete (HTMLElement.prototype as { checkVisibility?: unknown }).checkVisibility
})

function Page({ name, swapped }: { name: string; swapped: (name: string) => void }) {
  const root = useLayoutKey("list", () => swapped(name))
  return (
    <div ref={root}>
      <button type="button">{name}</button>
    </div>
  )
}

/** The main page and a project's page in side view 0, `active` the active view (MAIN is -1). */
function renderPages(active: number, mainHidden = false) {
  const swapped = vi.fn()
  const view = render(
    <>
      <div data-split-view="-1" hidden={mainHidden || undefined}>
        <Page name="main" swapped={swapped} />
      </div>
      <div data-split-view="0" data-split-active={active === 0 || undefined}>
        <Page name="side" swapped={swapped} />
      </div>
    </>,
  )
  return { swapped, view }
}

const ctrlB = (at: Element = document.body) => act(() => void fireEvent.keyDown(at, { key: "b", code: "KeyB", ctrlKey: true }))

describe("Ctrl/⌘ + B with a page beside another (split view)", () => {
  it("swaps the active view's page, not the one that bound first", () => {
    const { swapped } = renderPages(0)
    ctrlB()
    expect(swapped.mock.calls).toEqual([["side"]])
  })

  it("swaps the main page while it is the active view", () => {
    const { swapped } = renderPages(-1)
    ctrlB()
    expect(swapped.mock.calls).toEqual([["main"]])
  })

  it("swaps the page the key is typed in", () => {
    const { swapped, view } = renderPages(-1)
    ctrlB(view.getByRole("button", { name: "side" }))
    expect(swapped.mock.calls).toEqual([["side"]])
  })

  it("leaves a page out of sight alone, even in the active view", () => {
    const { swapped } = renderPages(-1, true)
    ctrlB()
    expect(swapped).not.toHaveBeenCalled()
  })
})

describe("Alt + V with two lists' toolbars on screen", () => {
  it("names a view for the active view's toolbar only", () => {
    document.body.innerHTML = '<div data-split-view="-1"><div id="main"></div></div><div data-split-view="0" data-split-active=""><div id="side"></div></div>'
    const saved: string[] = []
    const bind = (id: string) => {
      const bar = document.getElementById(id)
      const on = (e: KeyboardEvent) => saveViewKey(e, bar, () => (saved.push(id), true))
      window.addEventListener("keydown", on)
      return () => window.removeEventListener("keydown", on)
    }
    const unbind = [bind("main"), bind("side")]
    fireEvent.keyDown(document.body, { key: "v", code: "KeyV", altKey: true })
    unbind.forEach((u) => u())
    expect(saved).toEqual(["side"])
  })
})
