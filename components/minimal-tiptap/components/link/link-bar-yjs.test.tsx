import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import * as Y from "yjs"
import { Editor } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import Link from "@tiptap/extension-link"
import Collaboration from "@tiptap/extension-collaboration"
import { Slice } from "@tiptap/pm/model"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }))

const { default: LinkBar, mapTarget } = await import("./link-bar")

// The link form in a shared doc (CODE-REVIEWER-889, 3). A co-editor's words
// reach it as a Yjs change, which y-prosemirror applies as ONE replace of the
// whole doc (sync-plugin _typeChanged: tr.replace(0, doc.content.size, …)).
// Mapped through that step, every place inside the doc met its ends: the form
// closed on any co-editor's change, and what was typed into it was lost. Two
// editors on two synced Y.Docs here, so the change is a real remote one.

let mine: Editor
let theirs: Editor
let pane: HTMLDivElement

function editorOn(doc: Y.Doc, element: HTMLElement) {
  return new Editor({
    element,
    extensions: [StarterKit.configure({ history: false }), Link.configure({ openOnClick: false }), Collaboration.configure({ document: doc })],
  })
}

beforeEach(() => {
  const a = new Y.Doc()
  const b = new Y.Doc()
  a.on("update", (u: Uint8Array, o: unknown) => o !== "net" && Y.applyUpdate(b, u, "net"))
  b.on("update", (u: Uint8Array, o: unknown) => o !== "net" && Y.applyUpdate(a, u, "net"))
  pane = document.createElement("div")
  pane.style.overflowY = "auto"
  pane.getBoundingClientRect = () => ({ top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600, x: 0, y: 0, toJSON: () => ({}) })
  const host = document.createElement("div")
  pane.appendChild(host)
  document.body.appendChild(pane)
  mine = editorOn(a, host)
  theirs = editorOn(b, document.createElement("div"))
  mine.view.coordsAtPos = () => ({ left: 20, right: 20, top: 100, bottom: 120 })
  mine.commands.setContent("<p>Intro</p><p>Read the launch plan today</p>")
})

afterEach(() => {
  cleanup()
  mine.destroy()
  theirs.destroy()
  pane.remove()
})

function rangeOf(editor: Editor, words: string): { from: number; to: number } {
  let at = { from: -1, to: -1 }
  editor.state.doc.descendants((node, pos) => {
    const i = node.isText ? node.text!.indexOf(words) : -1
    if (i >= 0 && at.from < 0) at = { from: pos + i, to: pos + i + words.length }
  })
  return at
}

/** Each linked run of text in `editor`'s doc, as "text=href". */
function links(editor: Editor): string[] {
  const out: string[] = []
  editor.state.doc.descendants((node) => {
    const mark = node.marks.find((m) => m.type.name === "link")
    if (node.isText && mark) out.push(`${node.text}=${mark.attrs.href}`)
  })
  return out
}

function openFormOn(words: string) {
  render(<LinkBar editor={mine} openEdit={{ current: false }} />)
  act(() => {
    mine.commands.setTextSelection(rangeOf(mine, words))
    mine.view.dom.dispatchEvent(new Event("onecamp:link-selection", { cancelable: true }))
  })
  expect(screen.queryByLabelText("Link")).not.toBeNull()
}

const save = () =>
  act(() => {
    fireEvent.submit(document.querySelector("[data-link-bar] form")!)
  })

describe("the link form in a shared doc", () => {
  it("keeps a place a whole-doc replace leaves where it was, and moves one the replace moved", () => {
    const t = { ...rangeOf(mine, "launch plan"), href: "" }
    const same = mine.state.tr.replace(0, mine.state.doc.content.size, new Slice(mine.state.doc.content, 0, 0))
    expect(mapTarget(t, same)).toBe(t)
    const doc = mine.state.doc
    const moved = mine.state.tr.replace(0, doc.content.size, new Slice(doc.content.replaceChild(0, doc.child(0).copy(doc.child(0).content.append(doc.child(0).content))), 0, 0))
    expect(mapTarget(t, moved)).toEqual({ ...t, from: t.from + 5, to: t.to + 5 })
  })

  // Words repeated around a change let its two ends run back past its start
  // (findDiffEnd). A caret where a co-editor types such words (the form's
  // place on no selection, ⌘K) keeps its place before them, as it does
  // through one's own typing there.
  it("keeps a caret before the words a co-editor types at it, even words repeated around it", () => {
    mine.commands.setContent("<p>Read the plan today</p>")
    const at = rangeOf(mine, "today").from
    const caret = { from: at, to: at, href: "" }
    const local = mine.state.tr.insertText("plan ", at)
    expect(mapTarget(caret, local)).toBe(caret)
    const remote = mine.state.tr.replace(0, mine.state.doc.content.size, new Slice(local.doc.content, 0, 0))
    expect(remote.doc.textContent).toBe("Read the plan plan today")
    expect(mapTarget(caret, remote)).toBe(caret)
  })

  it("stays open on its words while a co-editor types in another paragraph, and keeps what was typed", () => {
    openFormOn("launch plan")
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "onecamp.dev/launch" } })
    act(() => {
      theirs.commands.insertContentAt(1, "Hello, ")
    })
    expect(mine.getText()).toBe("Hello, Intro\n\nRead the launch plan today")
    expect(screen.queryByLabelText("Link"), "the form is still open").not.toBeNull()
    expect((screen.getByLabelText("Link") as HTMLInputElement).value, "what was typed is still there").toBe("onecamp.dev/launch")
    save()
    expect(links(mine)).toEqual(["launch plan=https://onecamp.dev/launch"])
    expect(links(theirs), "the co-editor's doc has the link too").toEqual(["launch plan=https://onecamp.dev/launch"])
  })

  it("follows its words when a co-editor types just before them in their own paragraph", () => {
    openFormOn("launch plan")
    fireEvent.change(screen.getByLabelText("Link"), { target: { value: "https://onecamp.dev/plan" } })
    act(() => {
      theirs.commands.insertContentAt(rangeOf(theirs, "launch plan").from, "new ")
    })
    expect(mine.getText()).toBe("Intro\n\nRead the new launch plan today")
    expect((screen.getByLabelText("Link") as HTMLInputElement).value).toBe("https://onecamp.dev/plan")
    save()
    expect(links(mine)).toEqual(["launch plan=https://onecamp.dev/plan"])
  })

  it("closes when a co-editor deletes its words", () => {
    openFormOn("launch plan")
    act(() => {
      const r = rangeOf(theirs, "launch plan")
      theirs.commands.deleteRange(r)
    })
    expect(mine.getText()).toBe("Intro\n\nRead the  today")
    expect(document.querySelector("[data-link-bar]")).toBeNull()
  })
})
