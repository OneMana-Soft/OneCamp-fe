import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { CaptionsOverlay, captionHeard, type HeardCaptions } from "@/components/livekit/callCaptions"
import { CaptionsPill } from "@/components/livekit/CallStage"

// Translated captions on the stage (meet-06): only FINAL lines are kept (and so translated); a line
// stays as said until its translation comes; none is shown twice or out of order; hover or tap shows
// the original; each translated line's first paint leaves a mark a walk reads (caption lag).

afterEach(() => {
  cleanup()
})

const final = (id: string, text: string, who = "maya") => ({ id, text, isFinal: true, participantIdentity: who, participantName: "Maya Chen" })

describe("captionHeard: what the stage keeps of each caption event", () => {
  it("keeps final lines in order by id, and never an interim one", () => {
    let s: HeardCaptions = {}
    s = captionHeard(s, { ...final("i1", "hola a"), isFinal: false }, 1)
    expect(s).toEqual({})
    s = captionHeard(s, final("a", "hola a todos"), 2)
    s = captionHeard(s, { ...final("i2", "empe"), isFinal: false }, 3)
    s = captionHeard(s, final("b", "empezamos"), 4)
    expect(s.maya.lines).toEqual([
      { id: "a", text: "hola a todos" },
      { id: "b", text: "empezamos" },
    ])
    expect(s.maya.name).toBe("Maya Chen")
  })

  it("a final line said again (same id) or empty is not a second line", () => {
    let s = captionHeard({}, final("a", "hola"), 1)
    const same = captionHeard(s, final("a", "hola"), 2)
    expect(same).toBe(s)
    s = captionHeard(s, final("c", "   "), 3)
    expect(s.maya.lines).toHaveLength(1)
  })
})

const entry = { identity: "maya", name: "Maya Chen", text: "hola a todos empezamos", lines: [{ id: "a", text: "hola a todos" }, { id: "b", text: "empezamos" }] }
const box = () => document.querySelector("[data-captions]") as HTMLElement

describe("CaptionsOverlay with a translation", () => {
  it("shows each line as said until its translation comes, then the translation in its place, in order, once", () => {
    const { rerender } = render(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{}} />)
    expect(box()).toHaveTextContent("hola a todos empezamos")
    expect(box().querySelector("[data-caption-translated]")).toBeNull()
    rerender(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone" }} />)
    expect(box()).toHaveTextContent("hello everyone empezamos")
    expect(box()).not.toHaveTextContent("hola a todos")
    rerender(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone", b: "let's start" }} />)
    expect(box()).toHaveTextContent("hello everyone let's start")
    expect(box().querySelectorAll("[data-caption-translated]")).toHaveLength(1)
  })

  it("a tap shows the original under the translation, and a second tap hides it", () => {
    render(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone", b: "let's start" }} />)
    const line = screen.getByRole("button", { name: /Show what was said/ })
    fireEvent.click(line)
    expect(box()).toHaveTextContent("hello everyone let's start")
    expect(box()).toHaveTextContent("hola a todos empezamos")
    fireEvent.click(screen.getByRole("button", { name: /Hide what was said/ }))
    expect(box()).not.toHaveTextContent("hola a todos")
  })

  it("an untranslated entry offers no tap and reads as before", () => {
    render(<CaptionsOverlay idleMessage="…" entries={[{ identity: "x", name: "Sam", text: "Shipping today" }]} translated={{ a: "zzz" }} />)
    expect(box()).toHaveTextContent("Shipping today")
    expect(screen.queryByRole("button", { name: /what was said/ })).toBeNull()
  })

  it("marks each translated line's first paint once (caption lag for the walk), with no console noise", () => {
    const mark = vi.spyOn(performance, "mark")
    const log = vi.spyOn(console, "log")
    const { rerender } = render(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone" }} />)
    rerender(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone", b: "let's start" }} />)
    rerender(<CaptionsOverlay idleMessage="…" entries={[entry]} translated={{ a: "hello everyone", b: "let's start" }} />)
    const names = mark.mock.calls.map(([n]) => n).filter((n) => String(n).startsWith("captions:translated:"))
    expect(names).toEqual(["captions:translated:a", "captions:translated:b"])
    expect(log).not.toHaveBeenCalled()
    mark.mockRestore()
    log.mockRestore()
  })
})

describe("the captions details at every width: the call's popover, a bottom sheet on a phone (app/overlay.css 8; MAIN 18 Nov)", () => {
  it("titled, the edition's Captions in, a member's choices its last row; closing gives the focus back to the pill", async () => {
    render(
      <CaptionsPill
        transcription={{ on: true, by: "Asha Rao", where: "workspace", kept: true }}
        captioningMe
        onToggleMe={vi.fn()}
        onTurnOff={vi.fn()}
        more={<p>Captions in</p>}
      />,
    )
    const pill = screen.getByRole("button", { name: /Where speech goes/ })
    fireEvent.click(pill)
    const details = await screen.findByRole("dialog", { name: "Captions are on" })
    const inner = details.querySelector("[data-captions-details]")
    expect(inner?.textContent).toContain("Turned on by Asha Rao")
    expect(inner?.textContent).toContain("Captions in")
    expect(details.lastElementChild?.textContent).toBe("Stop captioning meTurn off for everyone")
    fireEvent.keyDown(details, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(document.activeElement).toBe(pill)
  })
})
