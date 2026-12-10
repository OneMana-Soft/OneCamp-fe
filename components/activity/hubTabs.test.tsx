import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import { HubSegmented, HubTabs } from "@/components/activity/hubFrame"

/**
 * The hub's tabs at one weight (INTERACTION_SPEC D8): the chosen tab's label
 * was font-medium and its neighbours' regular, so choosing a tab widened it
 * and every tab after it moved. Each tab is now a tab of the interaction
 * layer, its label reserving the chosen weight (data-label), its hover a
 * tinted pill and its focus the layer's ring.
 */
afterEach(cleanup)

const TABS = [
  { value: "all", label: "All" },
  { value: "mentions", label: "Mentions", count: 3, badge: true },
  { value: "later", label: "Later" },
]

describe("the hub's tabs (D8)", () => {
  it("are tabs of the layer whose labels reserve the chosen weight", () => {
    render(<HubTabs tabs={TABS} value="all" onChange={() => {}} label="Inbox" />)
    for (const tab of screen.getAllByRole("tab")) {
      expect(tab.getAttribute("data-interactive")).toBe("tab")
      const label = tab.querySelector("[data-label]")!
      expect(label.getAttribute("data-label")).toBe(label.textContent)
      expect(tab.className).not.toMatch(/\bfont-(medium|semibold|bold)\b/)
    }
  })

  it("keeps its classes the same whichever tab is chosen, so nothing moves", () => {
    const onChange = vi.fn()
    const { rerender } = render(<HubTabs tabs={TABS} value="all" onChange={onChange} label="Inbox" />)
    const before = screen.getByRole("tab", { name: /Later/ }).className
    fireEvent.click(screen.getByRole("tab", { name: /Later/ }))
    expect(onChange).toHaveBeenCalledWith("later")
    rerender(<HubTabs tabs={TABS} value="later" onChange={onChange} label="Inbox" />)
    const after = screen.getByRole("tab", { name: /Later/ }).className
    // Only the label's ink changes (text-ink-2 to text-foreground), never its size or weight.
    const strip = (c: string) => c.replace(/\b(text-ink-2|text-foreground|hover:text-foreground)\b/g, "").replace(/\s+/g, " ").trim()
    expect(strip(after)).toBe(strip(before))
    expect(screen.getByRole("tab", { name: /Later/ }).getAttribute("aria-selected")).toBe("true")
  })
})

/**
 * The sliding marks are placed from a ResizeObserver, whose first call comes
 * after the browser's own layout, never in React's commit: measured in a
 * layout effect, the tabs' indicator made the browser lay the whole page out
 * inside the Inbox's commits as it opened (fluid-02: 34 ms of layout and 31 ms
 * of style, twice, on a phone at 4x). The test's observer calls back only
 * when the test says, and every read of where an item sits is counted.
 */
describe("the hub's sliding marks (fluid-02)", () => {
  const observers: { cb: ResizeObserverCallback; seen: Element[] }[] = []
  let reads = 0
  const Real = globalThis.ResizeObserver
  const realLeft = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft")!
  const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth")!
  function install() {
    observers.length = 0
    reads = 0
    globalThis.ResizeObserver = class {
      seen: Element[] = []
      constructor(cb: ResizeObserverCallback) {
        observers.push({ cb, seen: this.seen })
      }
      observe(el: Element) {
        this.seen.push(el)
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", { configurable: true, get: () => (reads++, 40) })
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { configurable: true, get: () => (reads++, 60) })
  }
  afterEach(() => {
    globalThis.ResizeObserver = Real
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", realLeft)
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", realWidth)
  })
  const fire = () => observers.at(-1)!.cb([], {} as ResizeObserver)

  it("place the tabs' indicator after layout, watching every tab, and read nothing in the commit", () => {
    install()
    render(<HubTabs tabs={TABS} value="mentions" onChange={() => {}} label="Inbox" />)
    const bar = document.querySelector<HTMLElement>("[data-tab-indicator]")!
    expect(reads, "the commit read where a tab sits").toBe(0)
    expect(bar.style.transform).toBe("")
    // The track and each tab, so a count that widens a tab moves the indicator.
    expect(observers.at(-1)!.seen).toHaveLength(1 + TABS.length)
    fire()
    expect(reads).toBeGreaterThan(0)
    expect(bar.style.transform).toBe("translateX(48px) scaleX(44)")
    expect(bar.style.opacity).toBe("1")
  })

  it("place the who chip after layout too, and choosing a segment moves it there", () => {
    install()
    const segments = [
      { value: "everyone", label: "Everyone" },
      { value: "people", label: "People" },
    ]
    const { rerender } = render(<HubSegmented segments={segments} value="everyone" onChange={() => {}} label="Show activity from" />)
    const knob = document.querySelector<HTMLElement>("[data-segment-knob]")!
    expect(reads, "the commit read where a segment sits").toBe(0)
    fire()
    expect([knob.style.width, knob.style.transform, knob.style.opacity]).toEqual(["60px", "translateX(40px)", "1"])
    // A new array of the same segments (the feed builds one each render) observes nothing anew.
    const before = observers.length
    rerender(<HubSegmented segments={[...segments]} value="everyone" onChange={() => {}} label="Show activity from" />)
    expect(observers.length).toBe(before)
    rerender(<HubSegmented segments={segments} value="people" onChange={() => {}} label="Show activity from" />)
    expect(observers.length).toBe(before + 1)
  })
})
