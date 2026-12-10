import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, waitFor } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import Link from "@tiptap/extension-link"

// On a phone the link form is the house sheet, whose code comes with the first
// one opened there (link-edit-block's lazyPiece). When it can't come (offline,
// a dropped connection), opening says so, as every lazy overlay does, and the
// form closes with nothing linked. Without its failed piece the tap drew
// nothing, the link bar stayed stuck editing, and the sheet opened by itself
// once the network was back (CODE-REVIEWER-900, R1 on uxa8, mutant L1).

const toast = vi.fn((t: unknown) => ({ t, dismiss: () => {} }))
vi.mock("@/hooks/use-toast", () => ({ toast: (t: unknown) => toast(t) }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock("@/components/ui/overlayMode", async (actual) => ({ ...(await actual<object>()), useSheetMode: () => true }))
vi.mock("@/components/ui/responsive-sheet", () => {
  throw new Error("Loading chunk 77 failed")
})

const { default: LinkBar } = await import("./link-bar")

let editor: Editor
let host: HTMLDivElement

beforeEach(() => {
  host = document.createElement("div")
  document.body.appendChild(host)
  editor = new Editor({ element: host, extensions: [StarterKit, Link.configure({ openOnClick: false })], content: "<p>Read the launch plan today</p>" })
  editor.view.coordsAtPos = () => ({ left: 20, right: 20, top: 100, bottom: 120 })
})
afterEach(() => {
  cleanup()
  editor.destroy()
  host.remove()
})

describe("the phone's link sheet whose code can't come", () => {
  it("says so, and the form closes with nothing linked", async () => {
    render(<LinkBar editor={editor} openEdit={{ current: false }} />)
    act(() => {
      editor.commands.setTextSelection({ from: 10, to: 21 })
      editor.view.dom.dispatchEvent(new Event("onecamp:link-selection", { cancelable: true }))
    })
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Couldn't open the link form" })))
    expect(editor.getHTML()).not.toContain("<a ")
  })
})
