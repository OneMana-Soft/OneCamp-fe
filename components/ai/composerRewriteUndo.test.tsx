import * as React from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A13: Improve, Shorter and Longer replaced the person's draft
// outright. The toast's Undo puts back what they wrote; a draft written from
// an empty box loses nothing and offers none.

const { complete, offered } = vi.hoisted(() => ({ complete: vi.fn(), offered: [] as { title: string; undo: () => Promise<unknown> }[] }))
vi.mock("@/components/common/withFeature", () => ({ withAI: <P extends object>(C: React.ComponentType<P>) => C }))
vi.mock("@/services/aiService", () => ({ useDocAI: () => ({ complete }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock("@/services/restoreService", () => ({ offerUndo: (title: string, undo: () => Promise<unknown>) => void offered.push({ title, undo }) }))

const { ComposerAIButton } = await import("./ComposerAIButton")

afterEach(() => {
  cleanup()
  complete.mockReset()
  offered.length = 0
})

describe("an AI rewrite of a draft", () => {
  it("offers Undo, which puts the person's words back", async () => {
    complete.mockResolvedValue({ result: "Shorter words." })
    let draft = "<p>My carefully written message, every word of it.</p>"
    const onResult = vi.fn((html: string) => void (draft = html))
    render(<ComposerAIButton open onOpenChange={() => {}} getText={() => draft} onResult={onResult} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Shorter" })))
    expect(draft).toBe("<p>Shorter words.</p>")
    await vi.waitFor(() => expect(offered).toHaveLength(1))
    expect(offered[0].title).toBe("Rewrote your draft")
    await offered[0].undo()
    expect(draft).toBe("<p>My carefully written message, every word of it.</p>")
  })

  it("offers nothing for a draft written into an empty box", async () => {
    complete.mockResolvedValue({ result: "Hello all." })
    const onResult = vi.fn()
    render(<ComposerAIButton open onOpenChange={() => {}} getText={() => ""} onResult={onResult} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Tell it what to write" }), { target: { value: "say hello" } })
    await act(async () => fireEvent.keyDown(screen.getByRole("textbox", { name: "Tell it what to write" }), { key: "Enter", metaKey: true, ctrlKey: true }))
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith("<p>Hello all.</p>"))
    await import("@/services/restoreService")
    expect(offered).toHaveLength(0)
  })

  it("offers nothing for an editor's empty box, which reads <p></p>", async () => {
    complete.mockResolvedValue({ result: "Hello all." })
    const onResult = vi.fn()
    render(<ComposerAIButton open onOpenChange={() => {}} getText={() => "<p></p>"} onResult={onResult} />)
    fireEvent.change(screen.getByRole("textbox", { name: "Tell it what to write" }), { target: { value: "say hello" } })
    await act(async () => fireEvent.keyDown(screen.getByRole("textbox", { name: "Tell it what to write" }), { key: "Enter", metaKey: true, ctrlKey: true }))
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith("<p>Hello all.</p>"))
    await import("@/services/restoreService")
    expect(offered).toHaveLength(0)
  })
})

// CODE-REVIEWER-891 (2): the Undo put the old draft back over whatever the box
// held by then, the person's edits to the rewrite or the next message after
// it was sent. It undoes only while the box still holds the rewrite. The
// composer's getText is a new closure each draw (Composer: () => draft.html),
// as here.
describe("the rewrite's Undo, later", () => {
  const typing: { current: (html: string) => void } = { current: () => {} }
  function Composer({ start }: { start: string }) {
    const [html, setHtml] = React.useState(start)
    typing.current = setHtml
    return (
      <>
        <output data-draft="">{html}</output>
        <ComposerAIButton open onOpenChange={() => {}} getText={() => html} onResult={setHtml} />
      </>
    )
  }
  const draft = () => document.querySelector("[data-draft]")?.textContent

  async function rewrite() {
    complete.mockResolvedValue({ result: "Shorter words." })
    render(<Composer start="<p>My first draft.</p>" />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Shorter" })))
    expect(draft()).toBe("<p>Shorter words.</p>")
    await vi.waitFor(() => expect(offered).toHaveLength(1))
  }

  it("puts the words back while the box still holds the rewrite", async () => {
    await rewrite()
    await act(async () => void (await offered[0].undo()))
    expect(draft()).toBe("<p>My first draft.</p>")
  })

  it("never writes over words typed after the rewrite, and says why", async () => {
    await rewrite()
    // The rewrite was sent; the person starts the next message inside the toast's 8 s.
    act(() => typing.current("<p>The next message, half typed</p>"))
    let said: unknown
    await act(async () => void (await offered[0].undo().catch((e) => void (said = e))))
    expect(draft()).toBe("<p>The next message, half typed</p>")
    expect(String(said)).toMatch(/changed since/)
  })

  it("never drops edits made to the rewrite", async () => {
    await rewrite()
    act(() => typing.current("<p>Shorter words, and one more thought.</p>"))
    await act(async () => void (await offered[0].undo().catch(() => {})))
    expect(draft()).toBe("<p>Shorter words, and one more thought.</p>")
  })
})
