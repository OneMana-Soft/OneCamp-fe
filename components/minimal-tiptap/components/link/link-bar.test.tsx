import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import Link from "@tiptap/extension-link"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
// A phone's width, or not (components/ui/overlayMode's rule): the form is the house sheet there.
let phone = false
vi.mock("@/components/ui/overlayMode", async (actual) => ({ ...(await actual<object>()), useSheetMode: () => phone }))

const { default: LinkBar, mapTarget } = await import("./link-bar")
const { LinkEditBlock } = await import("./link-edit-block")

// The link bar over a real editor: the form's link follows the text as a
// co-editor changes it, the bar is a popover by THE LAYERS, it hides while
// its link is scrolled out of the editor's box, and the form takes what
// people type.

let editor: Editor
let host: HTMLDivElement
let pane: HTMLDivElement
/** Where the link's line is drawn, as the test says (jsdom draws nothing). */
let line = { top: 100, bottom: 120 }

beforeEach(() => {
  pane = document.createElement("div")
  pane.style.overflowY = "auto"
  pane.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) })
  host = document.createElement("div")
  pane.appendChild(host)
  document.body.appendChild(pane)
  editor = new Editor({
    element: host,
    extensions: [StarterKit, Link.configure({ openOnClick: false })],
    content: "<p>Intro</p><p>Read the launch plan today</p>",
  })
  editor.view.coordsAtPos = () => ({ left: 20, right: 20, ...line })
  line = { top: 100, bottom: 120 }
})

afterEach(() => {
  cleanup()
  editor.destroy()
  pane.remove()
  phone = false
})

/** The positions of `words` in the doc. */
function rangeOf(words: string): { from: number; to: number } {
  let at = { from: -1, to: -1 }
  editor.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(words) : -1
    if (i >= 0 && at.from < 0) at = { from: pos + i, to: pos + i + words.length }
  })
  return at
}

/** The form on `words`, as a message box's Ctrl+Shift+U opens it. */
function openFormOn(words: string) {
  render(<LinkBar editor={editor} openEdit={{ current: false }} />)
  act(() => {
    editor.commands.setTextSelection(rangeOf(words))
    editor.view.dom.dispatchEvent(new Event("onecamp:link-selection", { cancelable: true }))
  })
  return document.querySelector<HTMLElement>("[data-link-bar]")!
}

const linked = () => {
  const out: { text: string; href: string }[] = []
  editor.state.doc.descendants((node) => {
    const mark = node.marks.find((m) => m.type.name === "link")
    if (node.isText && mark) out.push({ text: node.text!, href: mark.attrs.href })
  })
  return out
}

describe("the link bar's form", () => {
  it("links the words it was opened on after a co-editor types above them", () => {
    const bar = openFormOn("launch plan")
    expect(bar).not.toBeNull()
    // Someone else's words land in the first paragraph while the form is open.
    act(() => {
      editor.view.dispatch(editor.state.tr.insertText("Hello, ", 1))
    })
    // A whole address, which the old form took too: what fails without the
    // mapping is the words it lands on.
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://onecamp.dev/launch" } })
    act(() => {
      fireEvent.submit(bar.querySelector("form")!)
    })
    expect(linked()).toEqual([{ text: "launch plan", href: "https://onecamp.dev/launch" }])
    expect(editor.getText()).toBe("Hello, Intro\n\nRead the launch plan today")
  })

  it("closes when the words it was opened on are deleted", () => {
    openFormOn("launch plan")
    const { from, to } = rangeOf("launch plan")
    act(() => {
      editor.view.dispatch(editor.state.tr.delete(from - 1, to + 1))
    })
    expect(document.querySelector("[data-link-bar]")).toBeNull()
  })

  it("is a popover by THE LAYERS, never a raw number under a dialog", () => {
    const bar = openFormOn("launch plan")
    expect(bar.getAttribute("style")).toContain("z-index: var(--z-popover)")
  })

  // A modal's page behind takes no pointer and gives focus back to the modal:
  // on the page, the form over the panel's sheet (a window under 1100 px) took
  // no press and no key (e2e/taskAutosave.spec.ts at 1024).
  it("is drawn inside the dialog its text is in, so a modal's sheet lets it be pressed and typed in", () => {
    pane.setAttribute("role", "dialog")
    const bar = openFormOn("launch plan")
    expect(bar.parentElement).toBe(pane)
  })

  it("stays on the page in a dialog that moves what's fixed inside it (a drawer's transform)", () => {
    pane.setAttribute("role", "dialog")
    pane.style.transform = "translate3d(0, 0, 0)"
    const bar = openFormOn("launch plan")
    expect(bar.parentElement).toBe(document.body)
  })

  // will-change: transform makes a box hold what's fixed inside it as a
  // transform does, before any transform is set (a drawer about to slide).
  it("stays on the page in a dialog that will move what's fixed inside it (will-change)", () => {
    const sheet = document.createElement("div")
    sheet.setAttribute("role", "dialog")
    sheet.style.willChange = "opacity, transform"
    document.body.appendChild(sheet)
    onTestFinished(() => sheet.remove())
    sheet.appendChild(pane)
    const bar = openFormOn("launch plan")
    expect(bar.parentElement).toBe(document.body)
  })

  it("hides while its link is scrolled out of the editor's box, keeping what was typed", async () => {
    const bar = openFormOn("launch plan")
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "onecamp.d" } })
    line = { top: -60, bottom: -40 }
    window.dispatchEvent(new Event("resize"))
    await vi.waitFor(() => expect(bar.style.visibility).toBe("hidden"))
    line = { top: 100, bottom: 120 }
    window.dispatchEvent(new Event("resize"))
    await vi.waitFor(() => expect(bar.style.visibility).toBe(""))
    expect((screen.getByLabelText("Link") as HTMLInputElement).value).toBe("onecamp.d")
  })

  it("stays shown for a link with no height, never laid out: nothing says it is scrolled away", async () => {
    const bar = openFormOn("launch plan")
    line = { top: 0, bottom: 0 }
    window.dispatchEvent(new Event("resize"))
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    expect(bar.style.visibility).toBe("")
    expect(screen.getByLabelText("Link")).toBeVisible()
  })
})

// UXA2-2 (review issue 1), MAIN's ruling (8 Dec): phone overlays are drawers. On a phone the form floated under
// the link as a card; there it is the house sheet (components/ui/responsive-sheet), its fields in the sheet and
// Save and Cancel in its pinned footer. A computer keeps the popover under the link.
describe("the link form on a phone", () => {
  it("is the house sheet: its fields in it, Save and Cancel in its pinned footer, and Save links the words", async () => {
    phone = true
    openFormOn("launch plan")
    const sheet = await screen.findByRole("dialog", { name: "Add a link" })
    expect(sheet.hasAttribute("data-responsive-sheet")).toBe(true)
    expect(document.querySelector("[data-link-bar]"), "no card floats under the link as well").toBeNull()
    const footer = sheet.querySelector<HTMLElement>("[data-sheet-footer]")!
    expect(within(footer).getByRole("button", { name: "Cancel" })).toBeTruthy()
    fireEvent.change(within(sheet).getByLabelText("Link"), { target: { value: "onecamp.dev/launch" } })
    act(() => void fireEvent.click(within(footer).getByRole("button", { name: "Save" })))
    expect(linked()).toEqual([{ text: "launch plan", href: "https://onecamp.dev/launch" }])
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
  })

  it("says what isn't a link under its field, as the card does, and saves nothing", async () => {
    phone = true
    openFormOn("launch plan")
    const sheet = await screen.findByRole("dialog", { name: "Add a link" })
    fireEvent.click(within(sheet.querySelector<HTMLElement>("[data-sheet-footer]")!).getByRole("button", { name: "Save" }))
    expect(within(sheet).getByText("Add a link first.")).toBeTruthy()
    expect(linked()).toEqual([])
  })

  it("names an existing link's sheet Edit link, and Cancel closes it with nothing changed", async () => {
    phone = true
    act(() => {
      editor.chain().setTextSelection(rangeOf("launch plan")).setLink({ href: "https://onecamp.dev" }).run()
    })
    render(<LinkBar editor={editor} openEdit={{ current: false }} />)
    // The caret in the link: its bar (still the floating bar on a phone), then its Edit link.
    act(() => void editor.commands.setTextSelection(rangeOf("launch plan").from + 2))
    fireEvent.click(screen.getByRole("button", { name: "Edit link" }))
    const sheet = await screen.findByRole("dialog", { name: "Edit link" })
    fireEvent.change(within(sheet).getByLabelText("Link"), { target: { value: "onecamp.dev/other" } })
    fireEvent.click(within(sheet.querySelector<HTMLElement>("[data-sheet-footer]")!).getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(linked()).toEqual([{ text: "launch plan", href: "https://onecamp.dev" }])
  })

  // CODE-REVIEWER-900 (R1 on uxa8, mutant L2): the sheet's own close (its grabber, the scrim, Escape) is Cancel.
  // An Escape from the pinned footer, outside the form, never reaches the form's own Escape: the sheet's does it.
  it("closes on its own Escape from the footer, with nothing linked", async () => {
    phone = true
    openFormOn("launch plan")
    const sheet = await screen.findByRole("dialog", { name: "Add a link" })
    fireEvent.change(within(sheet).getByLabelText("Link"), { target: { value: "onecamp.dev/launch" } })
    const save = within(sheet.querySelector<HTMLElement>("[data-sheet-footer]")!).getByRole("button", { name: "Save" })
    save.focus()
    fireEvent.keyDown(save, { key: "Escape" })
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull())
    expect(linked()).toEqual([])
  })

  it("stays the popover under the link on a computer", () => {
    const bar = openFormOn("launch plan")
    expect(bar.querySelector("form")).not.toBeNull()
    expect(screen.queryByRole("dialog")).toBeNull()
  })
})

describe("a link's place as the text changes (mapTarget)", () => {
  it("moves with text typed above, keeps text typed at either end outside, and goes with its words", () => {
    const t = { ...rangeOf("launch plan"), href: "https://onecamp.dev" }
    const typed = (pos: number) => editor.state.tr.insertText("x", pos)
    expect(mapTarget(t, typed(1))).toEqual({ ...t, from: t.from + 1, to: t.to + 1 })
    expect(mapTarget(t, typed(t.from))).toEqual({ ...t, from: t.from + 1, to: t.to + 1 })
    expect(mapTarget(t, typed(t.to))).toBe(t)
    expect(mapTarget(t, editor.state.tr.delete(t.from, t.to))).toBeNull()
    expect(mapTarget(t, editor.state.tr.setSelection(editor.state.selection))).toBe(t)
  })
})

describe("the link form", () => {
  const form = () => {
    const onSave = vi.fn()
    render(<LinkEditBlock defaultUrl="" defaultText="the plan" onSave={onSave} />)
    const field = screen.getByLabelText("Link") as HTMLInputElement
    const save = (value: string) => {
      fireEvent.change(field, { target: { value } })
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    }
    return { onSave, field, save }
  }

  it("takes a site without https://, the app's own path, and email and phone links", () => {
    const { onSave, save } = form()
    save("onecamp.dev")
    save("/app/docs/7f3a")
    save("mailto:team@example.com")
    expect(onSave.mock.calls).toEqual([
      ["https://onecamp.dev", "the plan"],
      ["/app/docs/7f3a", "the plan"],
      ["mailto:team@example.com", "the plan"],
    ])
  })

  it("says under the field, in its own words, what isn't a link, and never asks the browser", () => {
    const { onSave, field, save } = form()
    expect(field.type).toBe("text")
    expect(field.closest("form")!.noValidate).toBe(true)
    save("")
    expect(screen.getByText("Add a link first.")).toBeTruthy()
    expect(field.getAttribute("aria-invalid")).toBe("true")
    save("javascript:alert(1)")
    expect(screen.getByText("That isn't a web, email or phone link.")).toBeTruthy()
    fireEvent.change(field, { target: { value: "onecamp" } })
    expect(field.getAttribute("aria-invalid")).toBeNull()
    expect(onSave).not.toHaveBeenCalled()
  })
})
