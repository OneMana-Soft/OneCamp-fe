import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render } from "@testing-library/react"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"

/**
 * The shell's key table answers last (slack-11 H3, CR-750 F1 and F7): a chord
 * a page or an editor owns or took is never also the shell's. The shell is
 * mounted first, as in the app, and each page's handler is the real function
 * its surface calls (tableKeyRow, callKeyAction, chordMatches) or its guard
 * line, on the document or the window where the surface binds it. With no
 * page handler the same chord still reaches the table.
 */

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
const dispatch = vi.fn()
vi.mock("react-redux", () => ({
  useStore: () => ({ getState: () => ({ rightPanel: { rightPanelState: { isOpen: true, data: { taskUUID: "t1" } } } }), dispatch }),
}))

import { loadKeys, useAppKeys } from "@/hooks/useAppKeys"
import { callKeyAction } from "@/components/livekit/callKeys"
import { UnsetAllMarks } from "@/components/minimal-tiptap/extensions/unset-all-marks/unset-all-marks"
import { keyPlace, tableKeyRow } from "@/lib/tables/tableKeys"
import { chordMatches } from "@/lib/keys/chord"

function Shell() {
  useAppKeys(true)
  return null
}

const added: [EventTarget, (e: KeyboardEvent) => void][] = []
const on = (t: EventTarget, f: (e: KeyboardEvent) => void) => {
  t.addEventListener("keydown", f as EventListener)
  added.push([t, f])
}
const off = () => {
  for (const [t, f] of added.splice(0)) t.removeEventListener("keydown", f as EventListener)
}

beforeAll(async () => void (await loadKeys()))
afterEach(() => {
  cleanup()
  off()
  push.mockReset()
  dispatch.mockReset()
  document.body.innerHTML = ""
  window.history.replaceState({}, "", "/")
})

describe("a chord a page owns is the page's alone", () => {
  it("tables: Ctrl+Shift+K switches the view and never opens New message", () => {
    render(<Shell />)
    const press = () => fireEvent.keyDown(document.body, { key: "K", code: "KeyK", ctrlKey: true, shiftKey: true })
    press()
    expect(dispatch, "no table open: the table's row").toHaveBeenCalledWith(expect.objectContaining({ payload: { key: "createChatMessage" } }))
    dispatch.mockReset()
    const ran: string[] = []
    // app/app/tables/[table-id]/page.tsx, on the document once the table's lazy keys load (after the shell).
    on(document, (e) => {
      const command = tableKeyRow(e, false, keyPlace(e.target))?.command
      if (command) {
        ran.push(command)
        e.preventDefault()
      }
    })
    press()
    expect(ran).toEqual(["switchView"])
    expect(dispatch).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
  })

  it("a call on a Mac: Cmd+Shift+A mutes and never goes to Unread only", () => {
    Object.defineProperty(navigator, "platform", { value: "MacIntel", configurable: true })
    try {
      render(<Shell />)
      const press = () => fireEvent.keyDown(document.body, { key: "a", code: "KeyA", metaKey: true, shiftKey: true })
      press()
      expect(push, "no call: the table's row").toHaveBeenCalledWith("/app/inbox?tab=all&unread=1")
      push.mockReset()
      const ran: string[] = []
      // components/livekit/VideoControls.tsx, on the window.
      on(window, (e) => {
        const action = callKeyAction(e, undefined, true)
        if (action) {
          ran.push(action)
          e.preventDefault()
        }
      })
      press()
      expect(ran).toEqual(["mic"])
      expect(push).not.toHaveBeenCalled()
    } finally {
      delete (navigator as unknown as { platform?: string }).platform
    }
  })

  it("an open task: Ctrl+. copies the task's key and leaves the right panel open", () => {
    render(<Shell />)
    const press = () => fireEvent.keyDown(document.body, { key: ".", code: "Period", ctrlKey: true })
    press()
    expect(dispatch, "no task open: the table's row").toHaveBeenCalledWith(expect.objectContaining({ type: "rightPanel/closeRightPanel" }))
    dispatch.mockReset()
    const copied: string[] = []
    // components/rightPanel/RightPanelTaskHeader.tsx, on the window.
    on(window, (e) => {
      if (!chordMatches(e, "Mod-.", false)) return
      e.preventDefault()
      copied.push("T-1")
    })
    press()
    expect(copied).toEqual(["T-1"])
    expect(dispatch).not.toHaveBeenCalled()
  })

  it("a project list: Alt+Down moves the task one place and never goes to a conversation", () => {
    document.body.innerHTML = `<aside aria-label="Sidebar"><a class="shell-row" href="/app/channel/c1">c1</a></aside><ul><li data-task-id="t1" tabindex="0">t1</li></ul>`
    window.history.replaceState({}, "", "/app/project/p1")
    render(<Shell />)
    const row = document.querySelector<HTMLElement>("li")!
    row.focus()
    const press = () => fireEvent.keyDown(row, { key: "ArrowDown", code: "ArrowDown", altKey: true })
    press()
    expect(push, "no list's own key: the table's row").toHaveBeenCalledWith("/app/channel/c1")
    push.mockReset()
    const moved: string[] = []
    // components/task/listReorder.tsx's guard, on the document, registered when the list mounts (after the shell).
    on(document, (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return
      moved.push(e.key)
      e.preventDefault()
    })
    press()
    expect(moved).toEqual(["ArrowDown"])
    expect(push).not.toHaveBeenCalled()
  })
})

describe("Ctrl/⌘+\\: the focused editor wins", () => {
  const page = () => {
    document.body.innerHTML = `<aside aria-label="Sidebar"><button aria-label="Collapse sidebar"></button></aside><div id="ed"></div>`
    const folds: number[] = []
    document.querySelector("[aria-label='Collapse sidebar']")!.addEventListener("click", () => folds.push(1))
    return folds
  }

  it("in a tiptap composer it clears the formatting and the sidebar stays", () => {
    const folds = page()
    // The composer's Clear formatting (components/minimal-tiptap/blocks/behaviour.ts gives every editor UnsetAllMarks).
    const editor = new Editor({ element: document.querySelector<HTMLElement>("#ed")!, extensions: [StarterKit, UnsetAllMarks], content: "<p><strong>hi</strong></p>" })
    try {
      render(<Shell />)
      editor.commands.focus()
      editor.commands.selectAll()
      fireEvent.keyDown(editor.view.dom, { key: "\\", code: "Backslash", ctrlKey: true })
      expect(editor.getHTML()).toBe("<p>hi</p>")
      expect(folds).toEqual([])
    } finally {
      editor.destroy()
    }
  })

  it("outside a text field it folds the sidebar", () => {
    const folds = page()
    render(<Shell />)
    fireEvent.keyDown(document.body, { key: "\\", code: "Backslash", ctrlKey: true })
    expect(folds).toEqual([1])
  })
})
