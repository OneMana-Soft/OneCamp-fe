import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect, useState } from "react"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import Mention from "@tiptap/extension-mention"

// The people the mention picker would fetch.
vi.mock("@/lib/axiosInstance", async () => (await import("@/lib/testing/axiosInstance")).axiosInstanceModule({
  default: {
    get: async () => ({
      status: 200,
      data: { users: [{ user_uuid: "u1", user_name: "Maya", user_full_name: "Maya Chen", user_handle: "maya", user_profile_object_key: "" }] },
    }),
  },
}))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: "" }) }))
vi.mock("@/hooks/useBotKinds", () => ({ useBotKind: () => undefined }))
vi.mock("@/components/ui/botTag", () => ({ BotTag: () => null }))

const { mentionSuggestionOptions } = await import("@/components/minimal-tiptap/extensions/mention-list/mentionList")
const { useEscapeClosesPanel, editableTargetOf } = await import("./useEscapeClosesPanel")
const { escapeBelongsToLayer } = await import("@/lib/keys/escape")
const { default: ResizeableTextInput } = await import("@/components/resizeableTextInput/resizeableTextInput")
const { useDebounce } = await import("@/hooks/useDebounce")

function Panel({ onClose }: { onClose: () => void }) {
  useEscapeClosesPanel(true, onClose)
  return null
}

// A task's title in a panel: the field hands each change up as it is made
// (ResizeableTextInput) and the panel saves it 500 ms after the last change
// (useDebounce). Its restore drops what waits and gives back the name as
// saved, as the panel's own does (hooks/useAutosave). Closing the panel
// unmounts both.
function TaskTitle({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState("")
  const saved = useDebounce(name, 500)
  useEffect(() => {
    if (saved) onSave(saved)
  }, [saved, onSave])
  const restore = () => {
    setName("")
    return "Launch plan"
  }
  return <ResizeableTextInput content="Launch plan" placeholder="Task name" textUpdate={setName} restore={restore} />
}

function TaskPanel({ onSave }: { onSave: (name: string) => void }) {
  const [open, setOpen] = useState(true)
  useEscapeClosesPanel(open, () => setOpen(false))
  return open ? (
    <section aria-label="Task">
      <TaskTitle onSave={onSave} />
    </section>
  ) : null
}

const escape = (target: EventTarget) =>
  act(() => {
    target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
  })

let editor: Editor | undefined
afterEach(() => {
  editor?.destroy()
  editor = undefined
  document.body.innerHTML = ""
  cleanup()
  vi.useRealTimers()
})

describe("Escape and the right panel", () => {
  it("closes only the mention popup when one is open, and the panel once nothing is", async () => {
    const onClose = vi.fn()
    render(<Panel onClose={onClose} />)
    const host = document.createElement("div")
    document.body.appendChild(host)
    editor = new Editor({
      element: host,
      extensions: [StarterKit, Mention.configure({ suggestion: mentionSuggestionOptions })],
    })

    act(() => {
      editor!.commands.focus()
      editor!.commands.insertContent("@ma")
    })
    await waitFor(() => expect(document.querySelector('.tippy-box[data-state="visible"]')).not.toBeNull())

    escape(editor.view.dom)
    expect(onClose).not.toHaveBeenCalled()
    await waitFor(() => expect(document.querySelector('.tippy-box[data-state="visible"]')).toBeNull())

    // Nothing open now: the next Escape leaves the editor, and the one after
    // closes the panel.
    escape(editor.view.dom)
    expect(onClose).not.toHaveBeenCalled()
    escape(document.body)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  // UXA2-2, MAIN's ruling (8 Dec): Escape undoes an edit to the title. It
  // kept what was typed, and saved it, so a rename begun by mistake could only
  // be typed back by hand.
  it("puts back the title as saved on the first Escape after an edit, saving nothing, and closes the panel on the second", () => {
    vi.useFakeTimers()
    const onSave = vi.fn()
    render(<TaskPanel onSave={onSave} />)
    const title = screen.getByPlaceholderText("Task name") as HTMLTextAreaElement
    title.focus()
    fireEvent.change(title, { target: { value: "Launch plan, phase two" } })

    escape(title)
    expect(screen.queryByRole("region", { name: "Task" })).not.toBeNull()
    expect(document.activeElement).not.toBe(title)
    expect(title.value).toBe("Launch plan")

    act(() => {
      vi.advanceTimersByTime(3500)
    })
    expect(onSave).not.toHaveBeenCalled()

    escape(document.activeElement ?? document.body)
    expect(screen.queryByRole("region", { name: "Task" })).toBeNull()
  })

  it("leaves an unchanged title on the first Escape and closes the panel on the second", () => {
    render(<TaskPanel onSave={vi.fn()} />)
    const title = screen.getByPlaceholderText("Task name") as HTMLTextAreaElement
    title.focus()
    escape(title)
    expect(screen.queryByRole("region", { name: "Task" })).not.toBeNull()
    expect(document.activeElement).not.toBe(title)
    escape(document.activeElement ?? document.body)
    expect(screen.queryByRole("region", { name: "Task" })).toBeNull()
  })

  it("counts text fields, selects and editors as fields, and buttons and checkboxes not", () => {
    document.body.innerHTML = `
      <input id="text" /><input id="search" type="search" /><input id="check" type="checkbox" />
      <textarea id="area"></textarea><select id="pick"></select><button id="go">Go</button>
      <div id="editor" contenteditable="true"><p id="line">Words</p></div>
      <div id="readonly" contenteditable="false"><p id="readline">Words</p></div>`
    const field = (id: string) => editableTargetOf({ target: document.getElementById(id) } as unknown as Event)?.id ?? null
    expect(field("text")).toBe("text")
    expect(field("search")).toBe("search")
    expect(field("area")).toBe("area")
    expect(field("pick")).toBe("pick")
    expect(field("editor")).toBe("editor")
    // Typing inside the editor: the editor is the field that is left.
    expect(field("line")).toBe("editor")
    expect(field("check")).toBeNull()
    expect(field("go")).toBeNull()
    expect(field("readonly")).toBeNull()
    expect(field("readline")).toBeNull()
  })

  it("leaves Escape to an open menu or dialog, but not to a tooltip", () => {
    const press = () => new KeyboardEvent("keydown", { key: "Escape" })
    document.body.innerHTML = '<div data-radix-popper-content-wrapper><div role="tooltip">Send</div></div>'
    expect(escapeBelongsToLayer(press())).toBe(false)
    document.body.innerHTML = '<div data-radix-popper-content-wrapper><div>Pick a date</div></div>'
    expect(escapeBelongsToLayer(press())).toBe(true)
    document.body.innerHTML = '<div role="menu"></div>'
    expect(escapeBelongsToLayer(press())).toBe(true)
    document.body.innerHTML = '<div role="dialog"></div>'
    expect(escapeBelongsToLayer(press())).toBe(true)
  })

  // One press does one thing (interaction spec, rule 7): the Escape the panel
  // used is marked, so a toast showing waits for the next press
  // (components/ui/toaster.tsx).
  it("marks the Escape it uses, leaving a field or closing the panel", () => {
    const onClose = vi.fn()
    render(<Panel onClose={onClose} />)
    const field = document.createElement("input")
    document.body.appendChild(field)
    field.focus()
    const leave = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      field.dispatchEvent(leave)
    })
    expect(leave.defaultPrevented).toBe(true)
    expect(onClose).not.toHaveBeenCalled()
    const close = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    act(() => {
      document.body.dispatchEvent(close)
    })
    expect(close.defaultPrevented).toBe(true)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("does nothing for other keys, or once the panel is closed", () => {
    const onClose = vi.fn()
    const { rerender } = render(<Panel onClose={onClose} />)
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(onClose).not.toHaveBeenCalled()
    function Closed() {
      useEscapeClosesPanel(false, onClose)
      return null
    }
    rerender(<Closed />)
    escape(document.body)
    expect(onClose).not.toHaveBeenCalled()
  })
})
