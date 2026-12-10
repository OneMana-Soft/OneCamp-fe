import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// UX review A19: edits a tab kept when the doc changed underneath it are
// nowhere else. A copy the browser refused said nothing, and Dismiss dropped
// them for good at one tap. A failed copy says so, in the banner's own sentence
// (DESIGN-REVIEWER-4: a toast in the corner pointed "below" from far off), and
// shows the text, selected, to copy by hand; Dismiss before a copy asks first.

type Opts = { title: string; description: string; confirmText?: string; destructive?: boolean; onConfirm: () => unknown }
const { asked, toast } = vi.hoisted(() => ({ asked: [] as Opts[], toast: vi.fn() }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => (o: Opts) => void asked.push(o) }))
vi.mock("@/hooks/use-toast", () => ({ toast }))

const { RecoveredEditsBanner } = await import("./RecoveredEditsBanner")

const recovered = { html: "<p>typed offline</p>", text: "typed offline", at: 1 }

afterEach(() => {
  cleanup()
  asked.length = 0
  toast.mockReset()
})

describe("recovered edits", () => {
  it("say a copy the browser refused, and show the text selected to copy by hand", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }, configurable: true })
    render(<RecoveredEditsBanner recovered={recovered} onDismiss={vi.fn()} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy your edits" })))
    expect(screen.getByRole("status").textContent).toContain("Your browser didn't let us copy them. They're selected below: copy them from there.")
    expect(toast).not.toHaveBeenCalled()
    const box = screen.getByRole("textbox", { name: "Your recovered edits" }) as HTMLTextAreaElement
    expect(box.value).toBe("typed offline")
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, "typed offline".length])
    // The house field's surface (components/ui/textarea), an edge in light too; nothing to resize.
    expect(box.className).toMatch(/\bfield-surface\b.*\bresize-none\b/)
  })

  it("ask before Dismiss drops them uncopied, and dismiss only on yes", () => {
    const onDismiss = vi.fn()
    render(<RecoveredEditsBanner recovered={recovered} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(onDismiss).not.toHaveBeenCalled()
    expect(asked[0]).toMatchObject({ title: "Discard your recovered edits?", confirmText: "Discard recovered edits", destructive: true })
    asked[0].onConfirm()
    expect(onDismiss).toHaveBeenCalledWith(recovered.at)
  })

  // CODE-REVIEWER-895: a newer drop joined the recovery on screen while Dismiss's
  // ask was open (collabSession's keep both), and the yes dropped those edits
  // too, never offered. The yes is for the recovery it asked about, its `at`;
  // the session drops that one only (collabSession.test), and the newer stays.
  it("dismiss only the recovery its ask was for, not edits that joined it while the ask was open", () => {
    const onDismiss = vi.fn()
    const { rerender } = render(<RecoveredEditsBanner recovered={recovered} onDismiss={onDismiss} />)
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(asked).toHaveLength(1)
    const both = { html: "<p>typed offline</p><p>typed later</p>", text: "typed offline\n\ntyped later", at: 2 }
    rerender(<RecoveredEditsBanner recovered={both} onDismiss={onDismiss} />)
    asked[0].onConfirm()
    expect(onDismiss.mock.calls).toEqual([[recovered.at]])
  })

  it("dismiss at once once copied", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => {}) }, configurable: true })
    const onDismiss = vi.fn()
    render(<RecoveredEditsBanner recovered={recovered} onDismiss={onDismiss} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy your edits" })))
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(asked).toEqual([])
    expect(onDismiss).toHaveBeenCalledWith(recovered.at)
  })

  // CR-893: a newer recovery (the doc changed under the tab again) reached the
  // same banner, which still said "Copied", and its Dismiss dropped the newer
  // edits, never copied, without asking. What it copied is the recovery's.
  it("start a newer recovery uncopied, and ask before its Dismiss", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => {}) }, configurable: true })
    const onDismiss = vi.fn()
    const { rerender } = render(<RecoveredEditsBanner recovered={recovered} onDismiss={onDismiss} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy your edits" })))
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy()
    const newer = { html: "<p>typed offline</p><p>typed later</p>", text: "typed offline\n\ntyped later", at: 2 }
    rerender(<RecoveredEditsBanner recovered={newer} onDismiss={onDismiss} />)
    expect(screen.queryByRole("button", { name: "Copied" })).toBeNull()
    expect(screen.getByRole("button", { name: "Copy your edits" })).toBeTruthy()
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(onDismiss).not.toHaveBeenCalled()
    expect(asked[0]?.title).toBe("Discard your recovered edits?")
  })

  it("show a newer recovery's text by hand only once its own copy fails", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) }, configurable: true })
    const { rerender } = render(<RecoveredEditsBanner recovered={recovered} onDismiss={vi.fn()} />)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copy your edits" })))
    expect(screen.getByRole("textbox", { name: "Your recovered edits" })).toBeTruthy()
    rerender(<RecoveredEditsBanner recovered={{ ...recovered, text: "typed later", at: 2 }} onDismiss={vi.fn()} />)
    expect(screen.queryByRole("textbox", { name: "Your recovered edits" })).toBeNull()
    expect(screen.getByRole("status").textContent).toContain("Copy them to put them back.")
  })

  // DESIGN-REVIEWER-4: on a phone the buttons were 24px with no reach, and the
  // sentence was squeezed beside them into six lines. They take a finger's reach
  // (app/phone.css F3), and the sentence a row of its own there.
  it("give each button a finger's reach, and the sentence a row of its own on a phone", () => {
    render(<RecoveredEditsBanner recovered={recovered} onDismiss={vi.fn()} />)
    for (const name of ["Copy your edits", "Dismiss"]) expect(screen.getByRole("button", { name }).hasAttribute("data-touch-target")).toBe(true)
    expect(screen.getByRole("status").querySelector("span")!.className).toContain("flex-[1_1_16rem]")
  })
})
