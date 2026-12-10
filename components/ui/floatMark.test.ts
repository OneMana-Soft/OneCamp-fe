import { cleanup, render, renderHook } from "@testing-library/react"
import { createElement } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "./dropdown-menu"
import { useFloatRef } from "./floatMark"

// jsdom has no Web Animations, so each case lists the page's animations the way a browser's document.getAnimations() does.
function moving(target: Element, keyframes: Keyframe[], pseudoElement: string | null = null) {
  return {
    finish: vi.fn(),
    playState: "running",
    timeline: document.timeline,
    effect: { target, pseudoElement, getComputedTiming: () => ({ endTime: 200 }), getKeyframes: () => keyframes },
  }
}

describe("a float placed in a box still moving in", () => {
  afterEach(() => {
    cleanup()
    Reflect.deleteProperty(document, "getAnimations")
    document.body.replaceChildren()
  })

  it("has the box arrive first, leaves a fade alone, and lets a theme switch's view transition run (V-349)", () => {
    const dialog = document.body.appendChild(document.createElement("div"))
    const float = dialog.appendChild(document.createElement("div"))
    const growIn = moving(dialog, [{ opacity: 0, transform: "scale(0.95)" }, { opacity: 1, transform: "none" }])
    const fade = moving(dialog, [{ opacity: 0 }, { opacity: 1 }])
    // A theme switch's ::view-transition-group(root) is listed on <html>, which holds every float, and moves by
    // transform; a pseudo-element's transform never makes its element hold a fixed float.
    const themeSwitch = moving(document.documentElement, [{ transform: "scale(0.98)" }, { transform: "none" }], "::view-transition-group(root)")
    Object.defineProperty(document, "getAnimations", { configurable: true, value: () => [growIn, fade, themeSwitch] })
    const { result } = renderHook(() => useFloatRef<HTMLDivElement>(null))
    const unmount = result.current(float)
    expect(growIn.finish).toHaveBeenCalledOnce()
    expect(fade.finish).not.toHaveBeenCalled()
    expect(themeSwitch.finish).not.toHaveBeenCalled()
    if (typeof unmount === "function") unmount()
  })
})

// V-940: a toast said as a held menu closes came in under the top bar, as over an open float, and jumped to the foot
// when the menu's exit ended. The page's mark says "closing" from the moment every float up has begun to leave
// (Radix's data-state="closed"), so the toast's slot is picked as the float ends, and the mark itself stays until the
// last one goes, for the scrim and the tap outside (app/overlay.css 8, app/phone.css C5).
describe("the page's float mark, while a float leaves", () => {
  const mark = () => document.documentElement.getAttribute("data-float")
  const float = (state: string) => {
    const node = document.createElement("div")
    node.dataset.state = state
    return node
  }
  const settle = () => new Promise((done) => setTimeout(done))
  afterEach(() => {
    cleanup()
    document.documentElement.removeAttribute("data-float")
    document.body.replaceChildren()
  })

  it("is open while a float is open, closing once it has begun to leave, and goes when it unmounts", async () => {
    const { result } = renderHook(() => useFloatRef<HTMLDivElement>(null))
    const menu = document.body.appendChild(float("open"))
    const off = result.current(menu) as unknown as () => void
    expect(mark()).toBe("open")
    menu.dataset.state = "closed"
    await settle()
    expect(mark()).toBe("closing")
    off()
    expect(mark()).toBeNull()
    menu.dataset.state = "open"
    await settle()
    expect(mark(), "its observer went with it: a state it flips after is not read").toBeNull()
  })

  it("stays open while another float is open, or one comes as the last leaves", async () => {
    const { result } = renderHook(() => useFloatRef<HTMLDivElement>(null))
    const menu = document.body.appendChild(float("open"))
    const sub = document.body.appendChild(float("open"))
    const offMenu = result.current(menu) as unknown as () => void
    const offSub = result.current(sub) as unknown as () => void
    sub.dataset.state = "closed"
    await settle()
    expect(mark()).toBe("open")
    menu.dataset.state = "closed"
    await settle()
    expect(mark()).toBe("closing")
    const next = document.body.appendChild(float("open"))
    const offNext = result.current(next) as unknown as () => void
    expect(mark()).toBe("open")
    offSub()
    offMenu()
    expect(mark()).toBe("open")
    offNext()
    expect(mark()).toBeNull()
  })
})

// fluid-14: Radix's popper composes its content's ref with a new arrow at every render, so React swaps the ref of an
// open float on the same node in one commit: when it is placed and measured, and as a menu row's press closes it.
// Reading the page's animations forces every style on the page (23.8 ms inside Settings' press, the one forced style
// in it); a swap is no placement, so the float reads them once, when it is placed.
describe("a float whose ref a render swaps", () => {
  afterEach(() => {
    cleanup()
    Reflect.deleteProperty(document, "getAnimations")
    document.documentElement.removeAttribute("data-float")
  })
  const settle = () => new Promise((done) => setTimeout(done))
  const menu = (open: boolean, row: string) =>
    createElement(DropdownMenu, { open },
      createElement(DropdownMenuTrigger, null, "Menu"),
      createElement(DropdownMenuContent, null, createElement(DropdownMenuItem, null, row)))

  it("reads the page's animations as it is placed, not as a render swaps its ref, and again when it is placed anew", async () => {
    const getAnimations = vi.fn(() => [])
    Object.defineProperty(document, "getAnimations", { configurable: true, value: getAnimations })
    const { rerender } = render(menu(true, "Settings"))
    await settle()
    expect(getAnimations, "placed once, however often the popper renders it as it measures").toHaveBeenCalledOnce()
    rerender(menu(true, "Your profile"))
    await settle()
    expect(getAnimations, "a render of the open menu swaps its ref on the same node").toHaveBeenCalledOnce()
    expect(document.documentElement.getAttribute("data-float")).toBe("open")
    rerender(menu(false, "Your profile"))
    await settle()
    expect(document.documentElement.getAttribute("data-float"), "the mark goes with the last float").toBeNull()
    rerender(menu(true, "Your profile"))
    await settle()
    expect(getAnimations, "a reopened menu is a new node, placed anew").toHaveBeenCalledTimes(2)
    expect(document.documentElement.getAttribute("data-float")).toBe("open")
  })

  it("is placed anew when the same node comes back after its commit, and its mark is up after a swap", async () => {
    const getAnimations = vi.fn(() => [])
    Object.defineProperty(document, "getAnimations", { configurable: true, value: getAnimations })
    const { result } = renderHook(() => useFloatRef<HTMLDivElement>(null))
    const node = document.body.appendChild(document.createElement("div"))
    node.dataset.state = "open"
    const first = result.current(node) as unknown as () => void
    first()
    const swapped = result.current(node) as unknown as () => void
    expect(getAnimations, "detached and attached in one commit").toHaveBeenCalledOnce()
    expect(document.documentElement.getAttribute("data-float")).toBe("open")
    swapped()
    expect(document.documentElement.getAttribute("data-float")).toBeNull()
    await settle()
    const back = result.current(node) as unknown as () => void
    expect(getAnimations, "attached in a later task: a placement").toHaveBeenCalledTimes(2)
    back()
  })
})
