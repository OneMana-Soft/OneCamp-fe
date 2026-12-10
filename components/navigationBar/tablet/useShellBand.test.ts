import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, renderHook } from "@testing-library/react"

import { COARSE_QUERY } from "@/lib/ui/shellBand"
import { usePanelPlacement, useShellBand } from "./useShellBand"

// The real hooks, driven by the window's own events. The width and pointer are
// kept between those events (fluid-02), so a resize or a pointer change must
// drop what's kept, and so must the last unmount: otherwise the shell band
// freezes on every /app page.

let coarse = false
const heard = new Set<() => void>()

function screen(width: number, isCoarse: boolean) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width })
  coarse = isCoarse
}

beforeEach(() => {
  heard.clear()
  vi.stubGlobal("matchMedia", (q: string) => ({
    get matches() {
      return q === COARSE_QUERY && coarse
    },
    media: q,
    addEventListener: (_: string, fn: () => void) => void (q === COARSE_QUERY && heard.add(fn)),
    removeEventListener: (_: string, fn: () => void) => void heard.delete(fn),
  }))
  window.matchMedia = globalThis.matchMedia
})
// A check that fails before its unmount must not leave the next one followed.
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe("useShellBand follows the window", () => {
  it("moves the band on a resize", () => {
    screen(1280, true)
    const { result, unmount } = renderHook(() => useShellBand())
    expect(result.current).toBe("desktop")
    act(() => {
      screen(800, true)
      window.dispatchEvent(new Event("resize"))
    })
    expect(result.current).toBe("tablet-compact")
    act(() => {
      screen(390, true)
      window.dispatchEvent(new Event("resize"))
    })
    expect(result.current).toBe("phone")
    unmount()
  })

  it("moves the band when the pointer turns coarse", () => {
    screen(800, false)
    const { result, unmount } = renderHook(() => useShellBand())
    expect(result.current).toBe("desktop")
    expect(heard.size, "it listens to the pointer").toBeGreaterThan(0)
    act(() => {
      coarse = true
      for (const fn of [...heard]) fn()
    })
    expect(result.current).toBe("tablet-compact")
    unmount()
    expect(heard.size, "the last unmount stops listening").toBe(0)
  })

  it("reads the window afresh once nothing follows it", () => {
    screen(1280, false)
    const first = renderHook(() => usePanelPlacement())
    expect(first.result.current).toBe("beside")
    first.unmount()
    // No event: the window changed while nothing was following it.
    screen(900, false)
    const next = renderHook(() => usePanelPlacement())
    expect(next.result.current).toBe("over")
    next.unmount()
  })
})
