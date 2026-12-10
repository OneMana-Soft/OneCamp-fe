import { renders } from "@/lib/testing/reactRenders"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import { useSyncExternalStore } from "react"
import { TooltipProvider } from "@/components/ui/tooltip"

/**
 * Save for later in a list (fluid-02). Every Inbox row has one. A closed Radix
 * menu was some twenty components in each row, drawn on every row's render, and
 * every row's button drew again whenever /later?state=open answered, saved or
 * not. Now the menu joins when it opens, and an answer draws again only the
 * buttons whose own entry changed.
 */
type Entry = { id: string; item_type: string; item_id: string; remind_at?: string | null }
const later = vi.hoisted(() => ({ items: [] as Entry[], hear: new Set<() => void>() }))
// Later's open list, as SWR keeps it: one answer, which each button reads its entry from.
vi.mock("@/hooks/useLater", () => ({
  useSavedEntry: (itemType: string, itemId: string) => {
    const items = useSyncExternalStore(
      (on) => (later.hear.add(on), () => void later.hear.delete(on)),
      () => later.items,
    )
    return items.find((i) => i.item_type === itemType && i.item_id === itemId)
  },
  useLaterActions: () => ({ save: vi.fn(), remind: vi.fn(), done: vi.fn(), remove: vi.fn() }),
}))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true, isTablet: false }) }))

import { SaveForLaterButton } from "@/components/later/SaveForLater"
import { loadMenuOnDemand } from "@/components/ui/menuOnDemandLazy"

// The menus' code is in before the first press: a press made earlier is kept
// and opens the menu when the code lands (components/ui/menuOnDemandLazy.test.tsx).
await loadMenuOnDemand()

const answer = (items: Entry[]) => {
  later.items = items
  later.hear.forEach((on) => on())
}
const target = (id: string) => ({ itemType: "post" as const, itemId: id, link: `/app/channel/c1/${id}`, title: `step ${id}` })
const TARGETS = ["p1", "p2", "p3"].map(target)
const mount = () =>
  render(
    <TooltipProvider>
      {TARGETS.map((t) => (
        <SaveForLaterButton key={t.itemId} target={t} />
      ))}
    </TooltipProvider>,
  )

beforeEach(() => {
  later.items = []
})
afterEach(cleanup)

describe("Save for later in a list", () => {
  it("draws no menu until one is opened", () => {
    renders.reset()
    mount()
    expect(document.querySelector('[role="menu"]')).toBeNull()
    expect(renders.top(60), "a closed menu drew").not.toMatch(/DropdownMenu|MenuProvider|Popper/)
  })

  it("draws again only the button whose entry Later's answer changed", () => {
    mount()
    renders.reset()
    act(() => answer([{ id: "l1", item_type: "post", item_id: "p2" }]))
    expect(renders.of("LaterControl"), renders.top()).toBe(1)
    expect(screen.getAllByRole("button", { name: "Saved for later" })).toHaveLength(1)
    // The same list answered again (a revalidation): the saved row's entry is a new object, the others still have none.
    renders.reset()
    act(() => answer([{ id: "l1", item_type: "post", item_id: "p2" }]))
    expect(renders.of("LaterControl"), renders.top()).toBe(1)
  })

  it("opens its menu on a press, anchored on its button", () => {
    mount()
    const [first] = screen.getAllByRole("button", { name: "Save for later" })
    fireEvent.keyDown(first, { key: "Enter" })
    expect(first.getAttribute("aria-expanded")).toBe("true")
    expect(screen.getByRole("menuitem", { name: /Save, no reminder/ })).toBeTruthy()
    expect(screen.getAllByRole("menu")).toHaveLength(1)
  })
})
