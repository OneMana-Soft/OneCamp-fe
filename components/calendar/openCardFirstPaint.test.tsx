import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Profiler, useState } from "react"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"

const makeRequest = vi.hoisted(() => vi.fn())
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))

import { OpenCard } from "./eventPopover"
import type { CalendarEventInterface } from "@/types/calendar"
import { pinTestClock } from "@/lib/testing/testClock"

pinTestClock()

// gcal-10 step 2: opening an event waited 224 ms for its next paint on a 4x phone (target 100): React drew the whole
// card, its sheet's mount and layout inside the press. Now the press draws only the mark on the block it pressed,
// and the card follows in a pass of its own, after the press's task, so the browser can paint the mark first.
// Never the last event's card under the new event's mark, and focus still lands in the card, phone and computer.

// Time passes outside act: inside it React holds every update to the act's end and draws them in its own order.
// Here, as in a browser, a press's urgent work is done once its microtasks are; anything later waits for a task.
const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = false
})
afterEach(() => {
  cleanup()
  env.IS_REACT_ACT_ENVIRONMENT = true
  document.querySelectorAll("[data-vaul-drawer-wrapper]").forEach((n) => n.remove())
  document.body.removeAttribute("style")
})

const now = new Date(2026, 9, 15, 10, 0)
const item = (uuid: string, title: string, hour: number): CalendarEventInterface => ({
  event_uuid: uuid,
  event_title: title,
  event_start_time: new Date(2026, 9, 15, hour, 0).toISOString(),
  event_end_time: new Date(2026, 9, 15, hour + 1, 0).toISOString(),
  event_created_by: { user_uuid: "sam", user_name: "Sam Rivera", user_full_name: "Sam Rivera" } as CalendarEventInterface["event_created_by"],
})
const A = item("ev-a", "Launch review", 11)
const B = item("ev-b", "Design sync", 14)

/** What is on screen: whose card, and which blocks are marked open. */
type Frame = { card: "A" | "B" | "?" | null; marked: string[] }
const look = (): Frame => {
  const card = document.querySelector<HTMLElement>("[data-event-card]")
  const text = card?.textContent ?? ""
  return {
    card: !card ? null : text.includes(A.event_title) ? "A" : text.includes(B.event_title) ? "B" : "?",
    marked: [...document.querySelectorAll<HTMLElement>("[data-calendar] [data-selected]")].map((el) => (el.dataset.eventUuid === A.event_uuid ? "A" : "B")),
  }
}
/** Every commit's screen, whichever pass made it. */
let commits: Frame[] = []

/**
 * A week of two blocks that open their card on a press, as the calendar does: the card's chunk mounts with the
 * first press (calendarApp's cardUsed), selected is the press's uuid and block.
 */
function Week({ phone }: { phone: boolean }) {
  const [sel, setSel] = useState<{ uuid: string; el: HTMLElement } | null>(null)
  const [used, setUsed] = useState(false)
  return (
    <div data-calendar="">
      {[A, B].map((e) => (
        <button
          key={e.event_uuid}
          type="button"
          data-event-uuid={e.event_uuid}
          onClick={(ev) => {
            setUsed(true)
            setSel({ uuid: e.event_uuid, el: ev.currentTarget })
          }}
        >
          {e.event_title.slice(0, 3)}
        </button>
      ))}
      <Profiler id="card" onRender={() => commits.push(look())}>
        {used ? <OpenCard uuid={sel?.uuid} events={[A, B]} allEvents={[]} anchor={sel?.el ?? null} now={now} selfId="sam" phone={phone} onClose={() => setSel(null)} onOpenFull={vi.fn()} /> : null}
      </Profiler>
    </div>
  )
}

const block = (e: CalendarEventInterface) => document.querySelector<HTMLElement>(`[data-calendar] [data-event-uuid="${e.event_uuid}"]`)!
/** A press, and what its own urgent work leaves on screen: its microtasks run, no task does. */
async function press(e: CalendarEventInterface): Promise<Frame> {
  block(e).click()
  for (let i = 0; i < 10; i++) await Promise.resolve()
  return look()
}

describe.each([
  ["on a computer", false],
  ["on a phone", true],
])("an event pressed %s", (_where, phone) => {
  it("marks its block in the press's own work, and draws its card after it (the calendar's first open)", async () => {
    render(<Week phone={phone} />)
    expect(await press(A)).toEqual({ card: null, marked: ["A"] })
    await waitFor(() => expect(look()).toEqual({ card: "A", marked: ["A"] }))
  })

  it("opens a later event the same way, never with the last event's card under the new event's mark", async () => {
    render(<Week phone={phone} />)
    await press(A)
    await waitFor(() => expect(look()).toEqual({ card: "A", marked: ["A"] }))
    commits = []
    expect(await press(B)).toEqual({ card: null, marked: ["B"] })
    await waitFor(() => expect(look()).toEqual({ card: "B", marked: ["B"] }))
    expect(commits.filter((f) => f.card === "A" && f.marked.includes("B"))).toEqual([])
  })

  it("closes in the press that closes it", async () => {
    render(<Week phone={phone} />)
    await press(A)
    await waitFor(() => expect(look().card).toBe("A"))
    // A second press on the open event closes its card (calendarApp's clickItem); here, Escape's onClose.
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    for (let i = 0; i < 10; i++) await Promise.resolve()
    expect(look().marked).toEqual([])
    // A phone's sheet keeps the event it showed while it slides away, but it is told to close in the press: a close
    // that waited for the deferred pass would leave it open here.
    if (phone) expect(document.querySelector<HTMLElement>("[data-event-sheet]")?.dataset.state ?? "closed").not.toBe("open")
    else expect(look().card).toBeNull()
  })

  it("opens the same event again after a close, with its own card and nothing stale drawn", async () => {
    render(<Week phone={phone} />)
    await press(A)
    await waitFor(() => expect(look()).toEqual({ card: "A", marked: ["A"] }))
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await waitFor(() => expect(look()).toEqual({ card: null, marked: [] }))
    commits = []
    // The reopen is a first open again: the press draws the mark, and A's card follows in its own pass.
    expect(await press(A)).toEqual({ card: null, marked: ["A"] })
    await waitFor(() => expect(look()).toEqual({ card: "A", marked: ["A"] }))
    expect(document.querySelectorAll("[data-event-card]")).toHaveLength(1)
    if (phone) expect(document.querySelector<HTMLElement>("[data-event-sheet]")!.dataset.state).toBe("open")
    expect(commits.filter((f) => f.card !== null && (f.card !== "A" || !f.marked.includes("A")))).toEqual([])
  })

  // The end state, so inside act (every pass and effect drawn): outside it, jsdom's card on a computer let go of its
  // focus and closed even on LIVE's code. The e2e specs press a block and follow the focus in a browser.
  it("puts focus inside the card once it shows", () => {
    env.IS_REACT_ACT_ENVIRONMENT = true
    render(<Week phone={phone} />)
    fireEvent.click(block(A))
    expect(look()).toEqual({ card: "A", marked: ["A"] })
    expect(document.querySelector("[data-event-card]")!.contains(document.activeElement)).toBe(true)
  })
})
