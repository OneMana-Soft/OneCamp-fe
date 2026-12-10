import { readFileSync, readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it, vi } from "vitest"
import { renderHook } from "@testing-library/react"

import { REDUCED_PAGE, browserAnimated, isTabRoot, pageFrames, routeMotion, titleFrames, usePhoneTransition } from "./phoneTransition"
import { COMMIT_VELOCITY, EDGE_START_PX, finishMs, shouldCommit, wantsEdgeBack } from "./edgeBack"

// Design v3, mobile C4: push and pop on a phone, without ever holding a route.

const ROOT = join(__dirname, "..", "..", "..")

describe("which way a route change moves", () => {
  it("is sideways between the tabs' roots", () => {
    expect(isTabRoot("/app/home")).toBe(true)
    expect(isTabRoot("/app/inbox/")).toBe(true)
    expect(isTabRoot("/app/channel/abc")).toBe(false)
    expect(routeMotion("/app/home", "/app/channel", false)).toBe("tab")
    expect(routeMotion("/app/chat", "/app/inbox", true)).toBe("tab")
  })

  it("pushes going deeper and pops on history back or up a level", () => {
    expect(routeMotion("/app/channel", "/app/channel/abc", false)).toBe("push")
    expect(routeMotion("/app/home", "/app/task/t1", false)).toBe("push")
    expect(routeMotion("/app/channel/abc", "/app/channel", true)).toBe("pop")
    // The back arrow's replace to the parent, with no history behind it.
    expect(routeMotion("/app/channel/abc", "/app/channel", false)).toBe("pop")
    expect(routeMotion("/app/task/t1", "/app/myTask", false)).toBe("pop")
    expect(routeMotion("/app/home", "/app/home", false)).toBe("none")
  })
})

describe("the page's motion", () => {
  it("brings a pushed page 24px in from the right as it comes up from .4, 240ms", () => {
    const push = pageFrames("push")!
    expect(push.frames).toEqual([
      { transform: "translateX(24px)", opacity: 0.4 },
      { transform: "translateX(0)", opacity: 1 },
    ])
    expect(push.options.duration).toBe(240)
    expect(pageFrames("pop")!.frames[0]).toEqual({ transform: "translateX(-24px)", opacity: 0.4 })
  })

  it("only fades between tabs, 120ms, with no slide", () => {
    const tab = pageFrames("tab")!
    expect(tab.options.duration).toBe(120)
    for (const f of tab.frames) expect(f).not.toHaveProperty("transform")
    expect(pageFrames("none")).toBeNull()
  })

  it("moves the title in from 16px, and is a 120ms fade under reduced motion", () => {
    expect(titleFrames("push")!.frames[0]).toEqual({ transform: "translateX(16px)", opacity: 0 })
    expect(titleFrames("pop")!.frames[0]).toEqual({ transform: "translateX(-16px)", opacity: 0 })
    expect(REDUCED_PAGE.options.duration).toBe(120)
    for (const f of REDUCED_PAGE.frames) expect(Object.keys(f)).toEqual(["opacity"])
  })

  // PHONE-HEADER-1 (7 Dec): ending on opacity 1, the title's motion outranked a page's own hold on it (the large
  // title's pages keep the bar's title at 0): it faded in over the large title and went out on the last frame.
  it("ends the title's fade on the opacity its page gives it", () => {
    for (const m of ["push", "pop", "tab"] as const) {
      const { frames } = titleFrames(m)!
      expect(frames[0].opacity, m).toBe(0)
      expect(frames.at(-1), m).not.toHaveProperty("opacity")
    }
  })

  it("uses transform and opacity alone", () => {
    for (const m of ["push", "pop", "tab"] as const) {
      for (const f of [...pageFrames(m)!.frames, ...titleFrames(m)!.frames]) {
        for (const k of Object.keys(f)) expect(["transform", "opacity"]).toContain(k)
      }
    }
  })
})

describe("when the browser already animated", () => {
  it("trusts the Navigation API when it answers", () => {
    expect(browserAnimated(true, null, null)).toBe(true)
    expect(browserAnimated(false, 1000, 1100)).toBe(false)
  })

  it("otherwise reads a popstate within 400ms of an edge touch as Safari's own swipe", () => {
    expect(browserAnimated(undefined, 1000, 1200)).toBe(true)
    expect(browserAnimated(undefined, 1000, 1500)).toBe(false)
    expect(browserAnimated(undefined, null, 1200)).toBe(false)
  })
})

// A Back in Chrome comes in this order (fluid-14 review): the Navigation API's navigate event ("traverse"), then the
// pop's commit (Next restores the route inside the popstate dispatch), then the hook's popstate listener, after the
// route's effects have run. jsdom has no Navigation API: the rows that take this order put a stand-in on window.navigation.
function navigationApi() {
  const nav = new EventTarget()
  Object.defineProperty(window, "navigation", { configurable: true, value: nav })
  return {
    back: () => void nav.dispatchEvent(Object.assign(new Event("navigate"), { navigationType: "traverse" })),
    remove: () => void delete (window as { navigation?: EventTarget }).navigation,
  }
}

describe("where a page starts", () => {
  // fluid-14: Next's scroll on navigate put a pushed page's first element at the scroller's top, below what sits
  // above the page in it (6px down on Your profile), and a push with no scroll of the router's kept the scroll of the
  // page left. The page left's scroll is the one its scroll events kept: the scroller is never read here.
  it("puts a page pushed on from a page scrolled down at the scroller's top as it commits; a pop and a #card keep theirs", () => {
    const el = document.createElement("main")
    let top = 0
    const writes: number[] = []
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => (writes.push(v), (top = v)) })
    const scrolled = (at: number) => ((top = at), el.dispatchEvent(new Event("scroll")))
    const ref = { current: el }
    const nav = navigationApi()
    const { rerender, unmount } = renderHook(({ path }) => usePhoneTransition(ref, "[data-large-title]", path), { initialProps: { path: "/app/home" } })
    try {
      scrolled(1060)
      rerender({ path: "/app/profile" })
      expect(writes, "pushed on from Home scrolled down").toEqual([0])
      writes.length = 0
      rerender({ path: "/app/settings/profile" })
      expect(writes, "pushed on from a page at its top").toEqual([])
      scrolled(500)
      nav.back()
      rerender({ path: "/app/profile" })
      window.dispatchEvent(new PopStateEvent("popstate"))
      expect(writes, "a pop").toEqual([])
      scrolled(700)
      history.pushState(null, "", "#profile-presence")
      rerender({ path: "/app/settings/profile" })
      expect(writes, "a #card, the page's own jump").toEqual([])
    } finally {
      history.pushState(null, "", location.pathname)
      unmount()
      nav.remove()
    }
  })

  // A navigation that changes the pathname with scroll:false has no scroll of the router's at all: the scroller still
  // holds the page left's place as the new page commits. It starts at the top all the same, in the commit, before any
  // frame (so before it paints).
  it("lands a pathname-changing push that passes scroll:false at the top from a page scrolled down, as it commits", () => {
    const el = document.createElement("main")
    let top = 0
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => void (top = v) })
    const ref = { current: el }
    const frames: FrameRequestCallback[] = []
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb))
    const { rerender, unmount } = renderHook(({ path }) => usePhoneTransition(ref, "[data-large-title]", path), { initialProps: { path: "/app/home" } })
    try {
      top = 840
      el.dispatchEvent(new Event("scroll"))
      // router.push("/app/myTask", { scroll: false }): nothing moves the scroller, which still sits at 840.
      rerender({ path: "/app/myTask" })
      expect(top, "the new page as it commits, before any frame").toBe(0)
      expect(frames, "no frame asked for").toEqual([])
    } finally {
      raf.mockRestore()
      unmount()
    }
  })

  // A back (pop) is not a page pushed on: it lands where the page was left, after a push from it started at the top.
  it("brings a page back where it was left on a pop, after the push from it started at the top", () => {
    const el = document.createElement("main")
    let top = 0
    const writes: number[] = []
    Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => (writes.push(v), (top = v)) })
    Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 4000 })
    Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 800 })
    const scrolled = (at: number) => ((top = at), el.dispatchEvent(new Event("scroll")))
    const ref = { current: el }
    const frames: FrameRequestCallback[] = []
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => frames.push(cb))
    const frame = () => frames.splice(0).forEach((cb) => cb(performance.now()))
    const nav = navigationApi()
    const { rerender, unmount } = renderHook(({ path }) => usePhoneTransition(ref, "[data-large-title]", path), { initialProps: { path: "/app/home" } })
    try {
      scrolled(1060)
      rerender({ path: "/app/profile" })
      frame()
      expect(top, "Your profile pushed on from Home scrolled down").toBe(0)
      scrolled(300)
      writes.length = 0
      nav.back()
      rerender({ path: "/app/home" })
      window.dispatchEvent(new PopStateEvent("popstate"))
      expect(writes, "the pop sent to the top as it commits").toEqual([])
      frame()
      expect(writes, "Home back where it was left").toEqual([1060])
      // The popstate that came after the pop leaves no mark: a page pushed on within the second is a push.
      scrolled(1060)
      writes.length = 0
      rerender({ path: "/app/myTask" })
      expect(writes, "pushed on from Home scrolled down, right after the Back").toEqual([0])
    } finally {
      raf.mockRestore()
      unmount()
      nav.remove()
    }
  })
})

describe("the installed app's edge swipe back", () => {
  it("commits past half the width or on a flick above 500px/s", () => {
    expect(EDGE_START_PX).toBe(20)
    expect(COMMIT_VELOCITY).toBe(0.5)
    expect(shouldCommit(200, 390, 0)).toBe(true)
    expect(shouldCommit(190, 390, 0)).toBe(false)
    expect(shouldCommit(60, 390, 0.6)).toBe(true)
    expect(shouldCommit(60, 390, 0.4)).toBe(false)
    expect(shouldCommit(0, 390, 2)).toBe(false)
  })

  it("finishes what is left in max(160, 380 x remaining) ms, and springs back in 260", () => {
    expect(finishMs(0, 400, true)).toBe(380)
    expect(finishMs(200, 400, true)).toBe(190)
    expect(finishMs(380, 400, true)).toBe(160)
    expect(finishMs(100, 400, false)).toBe(260)
  })

  it("is for an installed app on iOS only (Android has predictive back)", () => {
    const win = (standalone: boolean, ua: string) =>
      ({
        matchMedia: (q: string) => ({ matches: standalone && q.includes("standalone") }),
        navigator: { userAgent: ua },
      }) as unknown as Window
    expect(wantsEdgeBack(win(true, "iPhone OS 18"))).toBe(true)
    expect(wantsEdgeBack(win(false, "iPhone OS 18"))).toBe(false)
    expect(wantsEdgeBack(win(true, "Linux; Android 15"))).toBe(false)
  })
})

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name) && !/\.test\./.test(name)) out.push(p)
  }
  return out
}

describe("never holding a route (the 9 Oct lesson)", () => {
  it("has no AnimatePresence and no exit animation under app/ or in the page transitions", () => {
    const files = [
      ...walk(join(ROOT, "app")),
      join(ROOT, "components/ui/PageTransition.tsx"),
      join(ROOT, "components/navigationBar/mobile/phoneTransition.ts"),
      join(ROOT, "components/navigationBar/mobile/mobileNavigationBar.tsx"),
    ]
    for (const f of files) {
      const src = readFileSync(f, "utf8")
      expect(src, relative(ROOT, f)).not.toMatch(/AnimatePresence/)
      expect(src, relative(ROOT, f)).not.toMatch(/\bexit=\{/)
    }
  })

  // PHONE-HEADER-1 (7 Dec): played from a passive effect, a navigation that committed just before a frame was
  // painted once at full opacity, page and title, and only the next frame dropped them to the motion's start.
  it("starts the motion as the page commits, before it paints", () => {
    const src = readFileSync(join(ROOT, "components/navigationBar/mobile/phoneTransition.ts"), "utf8")
    // The effect that moves the route on (and plays the motion) is the last one opened before it does.
    const at = src.indexOf("prev.current = pathname")
    const opener = src.lastIndexOf("Effect(() => {", at)
    expect(at, "the route effect").toBeGreaterThan(0)
    expect(src.slice(opener - "useLayout".length, opener)).toBe("useLayout")
  })

  it("plays on the phone's scroller from the shell", () => {
    const shell = readFileSync(join(ROOT, "components/navigationBar/mobile/mobileNavigationBar.tsx"), "utf8")
    expect(shell).toMatch(/usePhoneTransition\(scrollerRef/)
    expect(shell).toMatch(/useEdgeBack\(scrollerRef/)
  })
})
