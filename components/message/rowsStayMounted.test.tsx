import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { createRef, useCallback, useEffect } from "react"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { VListHandle } from "virtua"
import type { FlatItem } from "@/types/virtual"
import { layOutVirtua } from "@/lib/testing/virtuaLayout"
import { scrollToMessage } from "@/lib/utils/scrollToMessage"
import { MessageListVirtua } from "./MessageListVirtua"

// Every message stays mounted while the list scrolls. The list asked its
// virtualiser for 500 rows of overscan, but the virtualiser applies overscan
// only ahead of a scroll: scrolling down took every row above the screen out,
// and scrolling up every row below it, and when the scroll stopped they all
// came back, mounted afresh. Opening a thread from the bottom of a channel read
// back by six pages remounted 341 rows (8,383 components: fluid-04, 20 Oct),
// and every scroll that stopped did the same.
//
// But keeping every index mounted mounted every row a conversation loaded
// each time one opened (fluid-03, 6 Dec 2026): switching channels mounted all
// 50 of a channel's rows and all 60 of a DM's, about 1,500 and 2,400 component
// renders a switch, most of them rows nobody scrolled to; and opening a thread
// re-laid every row read back at the panel's width. A row now mounts when it
// first comes on screen (or into the overscan beside it) and stays mounted
// (components/message/mountedRows). Here the list is laid out as a browser
// lays it out: 600 px tall, each row 60 px, so ten rows are on screen.

// The virtualiser measures the list through ResizeObserver (lib/testing/virtuaLayout).
let layout: ReturnType<typeof layOutVirtua>
beforeEach(() => {
  layout = layOutVirtua({ viewport: 600, row: 60 })
})
afterEach(() => {
  cleanup()
  layout.undo()
})

type Msg = { id: string; text: string }
const item = (n: number, c = "m"): FlatItem<Msg> => ({ type: "item", key: `${c}${n}`, data: { id: `${c}${n}`, text: `message ${n}` } })
type Life = { mounts: number; unmounts: number; renders: number; on: Set<string>; ever: Set<string> }
const life = (): Life => ({ mounts: 0, unmounts: 0, renders: 0, on: new Set(), ever: new Set() })

function Row({ m, life }: { m: Msg; life: Life }) {
  life.renders++
  useEffect(() => {
    life.mounts++
    life.on.add(m.id)
    life.ever.add(m.id)
    return () => {
      life.unmounts++
      life.on.delete(m.id)
    }
  }, [life, m.id])
  // The row carries its message's DOM id, as a message card does.
  return <div id={`msg-${m.id}`}>{m.text}</div>
}

function List({ items, life, leftAt }: { items: FlatItem<Msg>[]; life: Life; leftAt?: number }) {
  const renderItem = useCallback((m: Msg) => <Row m={m} life={life} />, [life])
  return (
    <MessageListVirtua
      items={items}
      initialTopMostItemIndex={leftAt}
      renderItem={renderItem}
      getDateHeading={(d) => d}
      fetchOlderMessage={() => {}}
      fetchNewMessage={() => {}}
      clickedScrollToBottom={() => {}}
      hasOldMessage={false}
      hasNewMessage={false}
      ref={createRef<VListHandle>()}
    />
  )
}

// Scrolls the list, as a reader's wheel does: the position, then the event.
function scrollTo(el: HTMLElement, top: number) {
  el.scrollTop = top
  act(() => void el.dispatchEvent(new Event("scroll")))
}
// What the virtualiser does a microtask on: its first measures.
const settle = () => act(async () => {})
// A few frames: a scroll the list made, and the measures after it.
const frames = () => act(() => new Promise((r) => setTimeout(r, 80)))
const conversation = (c: string) => Array.from({ length: 60 }, (_, i) => item(i, c))
// The rows from a to b of a conversation.
const ids = (c: string, a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => `${c}${a + i}`)
// Lays the list out as a browser scrolls it (lib/testing/virtuaLayout): the list goes to its place itself.
const scrolling = () => {
  layout.undo()
  layout = layOutVirtua({ viewport: 600, row: 60, scrolls: true })
}

describe("a long conversation's rows", () => {
  it("mount when they come on screen: opening one mounts the rows on its screen, not all it loaded", async () => {
    scrolling()
    const a = life()
    const { rerender } = render(<List key="a" items={conversation("a")} life={a} />)
    await frames()
    // It opens at its end: the ten rows on screen (a50 to a59), within the
    // last screenful (24 rows, measured together as it opens), and the first
    // row, kept for Home. Never all 60, and none of the top of the page the
    // virtualiser first draws at (6 Dec 2026: rows 0 to 21 mounted, and
    // stayed, before the list went to its end).
    expect(ids("a", 50, 59).filter((id) => !a.on.has(id))).toEqual([])
    expect([...a.ever].filter((id) => id !== "a0" && !ids("a", 36, 59).includes(id))).toEqual([])
    expect(a.unmounts).toBe(0)
    // Switching to another conversation mounts its screen's rows, as opening one does.
    const b = life()
    rerender(<List key="b" items={conversation("b")} life={b} />)
    await frames()
    expect(ids("b", 50, 59).filter((id) => !b.on.has(id))).toEqual([])
    expect([...b.ever].filter((id) => id !== "b0" && !ids("b", 36, 59).includes(id))).toEqual([])
  })

  it("of the screen you left mount together when you come back, so none is painted at a guessed height", async () => {
    // You left this conversation at its end: m50 at the top, the ten rows to
    // m59 on screen. The browser measures the rows of one draw together; a
    // row the virtualiser adds while it takes those measures is measured a
    // frame later, after it was painted, and the rows under it move (the
    // newest message dropped 207 px coming back to a channel, 6 Dec 2026).
    // Laid out as a browser scrolls, so the list goes back there itself.
    scrolling()
    const l = life()
    render(<List items={conversation("m")} life={l} leftAt={50} />)
    // The first draw, before the virtualiser has a single measure.
    const screenRows = Array.from({ length: 10 }, (_, i) => `m${50 + i}`)
    expect(screenRows.filter((id) => !l.on.has(id))).toEqual([])
    await settle()
    expect(l.unmounts).toBe(0)
    expect(l.mounts).toBeLessThanOrEqual(30)
  })

  it("you come back to mount where you left them, not at the top of the page", async () => {
    // As above, laid out as a browser scrolls: the list goes back to m50 as it
    // first draws, and the top rows of the virtualiser's first draw never
    // mount (the first, kept for Home, aside). Left this near the end, the
    // screenful it opens on is the last (m36 to m59).
    scrolling()
    const l = life()
    render(<List items={conversation("m")} life={l} leftAt={50} />)
    await frames()
    expect(ids("m", 50, 59).filter((id) => !l.on.has(id))).toEqual([])
    expect([...l.ever].filter((id) => id !== "m0" && !ids("m", 36, 59).includes(id))).toEqual([])
    expect(l.unmounts).toBe(0)
  })

  it("stay mounted once drawn, while the list scrolls down and up, and when it stops", async () => {
    const l = life()
    render(<List items={conversation("m")} life={l} />)
    await settle()
    const scroller = screen.getByRole("region")
    for (const top of [40, 400, 1200, 2000, 3000, 1600, 800, 0]) scrollTo(scroller, top)
    // The scroll stops (the virtualiser waits 150 ms for the next event).
    await act(() => new Promise((r) => setTimeout(r, 200)))
    expect(l.unmounts).toBe(0)
    // Every row the reader passed is in the page; each mounted once.
    for (const n of [0, 10, 25, 40, 55, 59]) expect(l.on.has(`m${n}`)).toBe(true)
    expect(l.mounts).toBe(l.on.size)
  })

  it("aren't drawn again when the list is re-laid at a new width (a thread opening beside it)", async () => {
    const l = life()
    render(<List items={conversation("m")} life={l} />)
    await settle()
    const before = { mounts: l.mounts, renders: l.renders }
    // Narrower, so every row is taller: the virtualiser measures them all again.
    act(() => layout.relayout(84))
    await settle()
    expect({ mounts: l.mounts, unmounts: l.unmounts, renders: l.renders }).toEqual({ ...before, unmounts: 0 })
  })

  it("go to a quoted message the list holds but hasn't drawn, and light it", async () => {
    const l = life()
    render(<List items={conversation("m")} life={l} />)
    await settle()
    const far = l.on.has("m35") ? "m0" : "m35"
    act(() => scrollToMessage(far))
    await settle()
    await act(() => new Promise((r) => setTimeout(r, 100)))
    expect(document.getElementById(`msg-${far}`)).not.toBeNull()
    expect(document.getElementById(`msg-${far}`)!.hasAttribute("data-highlighted")).toBe(true)
  })
})
