import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"

// The phone shell: top bar, notices, the page, bottom bar. On a first visit the
// shared-demo note (about 100px at 390 wide) sat INSIDE the page's scroller, so
// every full-height page under it (a channel, a DM, a task) was pushed down by
// the note's height: the task's last fields were cut off and its comment box
// started below the screen.

let pathname = "/app/task/t1"
vi.mock("next/navigation", () => ({ usePathname: () => pathname, useRouter: () => ({ back: () => {}, replace: () => {} }) }))
vi.mock("@/hooks/useHydrateUserSidebar", () => ({ useHydrateUserSidebar: () => {} }))
// Every largePassed the top bar is drawn with, in order (a render with the page left's answer shows in it).
const barPassed = vi.hoisted(() => [] as (boolean | null | undefined)[])
vi.mock("@/components/navigationBar/mobile/mobileTopNavigationBar", () => ({
  MobileTopNavigationBar: ({ glow, large, largePassed }: { glow?: boolean; large?: boolean; largePassed?: boolean | null }) => {
    barPassed.push(largePassed)
    return <div data-testid="top" data-glow={glow || undefined} data-large={large || undefined} />
  },
}))
vi.mock("@/components/navigationBar/mobile/mobileBottomNavigationBar", () => ({
  MobileBottomNavigationBar: () => <nav aria-label="Primary" />,
}))

import { MobileNavigationBar } from "./mobileNavigationBar"

afterEach(() => {
  cleanup()
  pathname = "/app/task/t1"
})

describe("the phone shell", () => {
  // V-941: Admin's admins-only guard had no main landmark on a phone, so
  // landmark navigation and Skip to content found nothing there.
  it("holds any page, a guard too, in its one main landmark, the skip link's target", () => {
    pathname = "/app/admin"
    const { container } = render(
      <MobileNavigationBar>
        <p>Only workspace admins can open Admin.</p>
      </MobileNavigationBar>,
    )
    const main = screen.getByRole("main")
    expect(main.id).toBe("main-content")
    expect(main.hasAttribute("data-app-scroller")).toBe(true)
    expect(main.textContent).toContain("Only workspace admins can open Admin.")
    expect(container.querySelectorAll("main")).toHaveLength(1)
  })

  it("puts notices above the page's scroller, so a full-height page fits under them", () => {
    render(
      <MobileNavigationBar banners={<div role="status">This demo is shared.</div>}>
        <div data-testid="page" className="h-full" />
      </MobileNavigationBar>,
    )
    const scroller = screen.getByTestId("page").parentElement as HTMLElement
    const note = screen.getByRole("status")
    expect(scroller.contains(note), "the notice scrolls with the page and pushes it down").toBe(false)
    // The notice comes first, then the scroller takes what is left.
    expect(note.compareDocumentPosition(scroller) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // A flex child only shrinks below its content with min-h-0; without it the
    // page's h-full column would still overflow the screen.
    expect(scroller.className).toContain("flex-1")
    expect(scroller.className).toContain("min-h-0")
    expect(scroller.className).toContain("overflow-y-auto")
  })

  it("never pans sideways, whatever a page draws", () => {
    // overflow-y-auto alone computes overflow-x to auto as well: a page a few
    // pixels too wide made the whole screen move sideways under the thumb.
    render(
      <MobileNavigationBar>
        <div data-testid="page" />
      </MobileNavigationBar>,
    )
    expect(screen.getByTestId("page").parentElement?.className).toContain("overflow-x-hidden")
  })

  it("draws no notice row when there is nothing to say", () => {
    const { container } = render(
      <MobileNavigationBar>
        <div data-testid="page" />
      </MobileNavigationBar>,
    )
    expect(container.querySelector("[data-app-banners]")).toBeNull()
  })

  // Design v3, mobile C2 and F5.
  it("opens a tab's list on a large title, spoken once by the bar, with the theme's glow", () => {
    pathname = "/app/chat"
    const { container } = render(
      <MobileNavigationBar>
        <div data-testid="page" />
      </MobileNavigationBar>,
    )
    const large = container.querySelector("[data-large-title]") as HTMLElement
    expect(large.textContent).toBe("Direct messages")
    expect(large.getAttribute("aria-hidden")).toBe("true")
    expect(large.className).toContain("text-display")
    expect(screen.getByTestId("top").getAttribute("data-large")).toBe("true")
    expect(screen.getByTestId("top").getAttribute("data-glow")).toBe("true")
    expect(container.querySelector("[data-app-scroller]")?.getAttribute("data-glow")).toBe("true")
  })

  it("gives a pushed page neither a large title nor the glow", () => {
    pathname = "/app/channel/abc"
    const { container } = render(
      <MobileNavigationBar>
        <div data-testid="page" />
      </MobileNavigationBar>,
    )
    expect(container.querySelector("[data-large-title]")).toBeNull()
    expect(container.querySelector("[data-app-scroller]")?.hasAttribute("data-glow")).toBe(false)
    expect(screen.getByTestId("top").hasAttribute("data-glow")).toBe(false)
  })

  // The Channels tabs and the Inbox header are the page's own strip under the
  // large title. Solid from the start, they cut the theme's glow off in a hard
  // line across the screen (live demo, 11 Oct, every theme, light and dark).
  it("keeps the strip under a large title clear over the glow until the title has passed", () => {
    pathname = "/app/channel"
    const { container } = render(
      <MobileNavigationBar>
        <div data-testid="page"><div className="sticky top-0 bg-sheet" data-testid="strip" /></div>
      </MobileNavigationBar>,
    )
    const scroller = container.querySelector("[data-app-scroller]") as HTMLElement
    expect(scroller.getAttribute("data-large-passed")).toBe("false")
    const css = readFileSync(join(__dirname, "..", "..", "..", "app", "phone.css"), "utf8")
    const rule = /\[data-app-scroller\]\[data-glow="true"\]\[data-large-passed="false"\] > \[data-large-title\] \+ \* > \.sticky:first-child \{\s*background-color: transparent;/
    expect(css, "the strip's clear rule").toMatch(rule)
    // Unlayered, or the strip's own bg utility wins.
    const before = css.slice(0, css.search(rule))
    const opened = (before.match(/@layer[^{]*\{/g) || []).length
    const depth = [...before].reduce((d, ch) => (ch === "{" ? d + 1 : ch === "}" ? d - 1 : d), 0)
    expect(depth, `the rule sits inside a block (${opened} layers opened before it)`).toBe(0)
    cleanup()
    pathname = "/app/home"
    const home = render(<MobileNavigationBar><div /></MobileNavigationBar>).container
    expect(home.querySelector("[data-app-scroller]")?.hasAttribute("data-large-passed")).toBe(false)
  })

  // PHONE-HEADER-1 (7 Dec): the bar's title showed for a frame on a large page it should wait on. Whether the
  // large title has passed was one answer for every page, put back only by an effect after the next page had
  // drawn: Channels scrolled past its title, then DMs, drew DMs' bar title on its first frame and took it away.
  it("opens each large page with the bar's title held until its own observer answers, never on the page left's", () => {
    const observers: { cb: IntersectionObserverCallback; target?: Element }[] = []
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        cb: IntersectionObserverCallback
        target?: Element
        constructor(cb: IntersectionObserverCallback) {
          this.cb = cb
          observers.push(this)
        }
        observe(t: Element) {
          this.target = t
        }
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return []
        }
      },
    )
    const answer = (passed: boolean) => {
      const io = observers.filter((o) => o.target?.hasAttribute("data-large-title")).at(-1)!
      act(() => io.cb([{ isIntersecting: !passed } as IntersectionObserverEntry], io as unknown as IntersectionObserver))
    }
    try {
      pathname = "/app/channel"
      barPassed.length = 0
      const { rerender } = render(<MobileNavigationBar><div /></MobileNavigationBar>)
      expect(barPassed, "Channels before its observer has said").toEqual(barPassed.map(() => null))
      answer(true)
      expect(barPassed.at(-1), "Channels scrolled past its large title").toBe(true)
      for (const next of ["/app/chat", "/app/home", "/app/inbox"]) {
        barPassed.length = 0
        pathname = next
        rerender(<MobileNavigationBar><div /></MobileNavigationBar>)
        expect(barPassed, `${next}, from a page whose large title had passed`).toEqual(barPassed.map(() => null))
        if (next !== "/app/home") {
          answer(false)
          expect(barPassed.at(-1), `${next} at its top`).toBe(false)
          answer(true)
          expect(barPassed.at(-1), `${next} scrolled past its large title`).toBe(true)
        }
      }
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("is the card a large sheet pushes back", () => {
    const { container } = render(
      <MobileNavigationBar>
        <div data-testid="page" />
      </MobileNavigationBar>,
    )
    expect(container.querySelector("[data-app-viewport]")?.hasAttribute("data-vaul-drawer-wrapper")).toBe(true)
  })
})
