import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import { pinTestClock } from "@/lib/testing/testClock"

/**
 * The glance line on a phone (V-1337, V-1335). Its buttons are a line of
 * text, 18px tall: on a coarse pointer each answers a thumb over a box at
 * least 44px tall, the lane's bar, from the app's one touch target (phone.css
 * F3, data-touch-target, as Button carries it), with nothing moved and nothing
 * drawn, and no reach to the side past a count 44px wide.
 * And the four counts wrap to a second row where the width runs out, so the
 * last never hides under the header's "..." button.
 */
const board = vi.hoisted(() => ({ open: 0, done: 0, overdue: 0, week: 0 }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    if (key.includes("/glance")) return { data: { data: { open: board.open, done: board.done, overdue: board.overdue, due_this_week: board.week } }, mutate: () => {} }
    return { data: undefined }
  },
}))

const { ProjectGlanceLine } = await import("@/components/project/ProjectGlanceLine")

const source = (file: string) => readFileSync(join(process.cwd(), file), "utf8")

pinTestClock()
afterEach(() => {
  cleanup()
  Object.assign(board, { open: 0, done: 0, overdue: 0, week: 0 })
})

describe("the glance line's tap targets on a coarse pointer", () => {
  it("gives the 'N waiting in Triage' button the 44px hit area", () => {
    render(<ProjectGlanceLine projectId="p" triage={{ count: 3, onOpen: () => {} }} />)
    expect(screen.getByRole("button", { name: "3 waiting in Triage" }).hasAttribute("data-touch-target")).toBe(true)
  })

  it("gives every count button the same hit area, where the page lets a count filter the list", () => {
    Object.assign(board, { open: 2, overdue: 1, week: 1, done: 2 })
    const { container } = render(<ProjectGlanceLine projectId="p" onPick={() => {}} />)
    const counts = [...container.querySelectorAll("[data-glance-count]")]
    expect(counts.map((b) => b.getAttribute("data-glance-count"))).toEqual(["open", "overdue", "week", "done"])
    for (const b of counts) expect(b.hasAttribute("data-touch-target"), b.textContent ?? "").toBe(true)
  })

  it("is the app's one touch target, not a copy: phone.css F3 draws it, globals.css defines no other", () => {
    const phone = source("app/phone.css")
    expect(phone).toMatch(/:is\(\[data-touch-target\], \.shell-icon-btn\)::before \{\s*content: "";\s*position: absolute;\s*inset: min\(0px, calc\(\(100% - var\(--m-hit\)\) \/ 2\)\);/)
    expect(source("app/globals.css")).not.toContain("@utility extend-touch-target-*")
  })
})

describe("the glance line at a phone's width", () => {
  it("lets the four counts wrap, each count whole, rather than run under the header's buttons", () => {
    Object.assign(board, { open: 2, overdue: 1, week: 1, done: 2 })
    const { container } = render(<ProjectGlanceLine projectId="p" />)
    const row = container.querySelector("[data-glance]")!
    const cls = row.className.split(/\s+/)
    expect(cls).toContain("flex-wrap")
    expect(cls).toContain("whitespace-nowrap")
    expect(cls).not.toContain("gap-[14px]")
    expect(cls).toContain("gap-x-[14px]")
    // No dot on a phone, so a second row never starts with one.
    const dots = [...row.querySelectorAll("[aria-hidden='true']")]
    expect(dots.map((d) => d.textContent)).toEqual(["·", "·", "·"])
    for (const d of dots) expect(d.className.split(/\s+/)).toContain("max-sm:hidden")
  })

  it("is not clipped by the phone header, which would cut its last count and its hit areas to the 18px line", () => {
    const tabs = source("components/project/projectListTabs.tsx")
    const call = tabs.slice(tabs.indexOf("<ProjectGlanceLine"), tabs.indexOf("/>", tabs.indexOf("<ProjectGlanceLine")))
    expect(call).toContain("<ProjectGlanceLine")
    expect(call).not.toContain("overflow-hidden")
    // Its row holds the 44px on a touch screen, so the area stays clear of the chips' own reach below.
    expect(tabs).toMatch(/<div className="flex items-center gap-1 pointer-coarse:min-h-11">\s*<ProjectGlanceLine/)
  })
})
