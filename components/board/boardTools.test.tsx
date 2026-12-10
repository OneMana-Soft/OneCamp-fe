import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const asked: string[] = []
let answer: unknown = { data: undefined, isLoading: false }
vi.mock("@/hooks/useFetch", () => ({ useFetch: (key: string) => (key && asked.push(key), answer) }))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn() }) }))
vi.mock("@/hooks/useTaskUpdate", () => ({ useTaskUpdate: () => ({ revalidateTaskKeys: vi.fn() }) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))

import BoardTools, { NotesToTasksDialog } from "./boardTools"
import { privateViews } from "@/lib/board/privateMode"

const BOARD = "b0a10000-0000-4000-8000-000000000001"
type Listener = (elements: readonly unknown[], appState: { selectedElementIds: Record<string, boolean>; activeTool?: { type: string } }) => void

function fakeApi(elements: readonly unknown[] = []) {
  const listeners: Listener[] = []
  const api = {
    getSceneElements: () => elements,
    getAppState: () => ({ selectedElementIds: {} }),
    onChange: (cb: Listener) => {
      listeners.push(cb)
      return () => {}
    },
  }
  // `tool`: the one in hand, as Excalidraw's appState.activeTool has it (the select tool when left out).
  const emit = (els: readonly unknown[], sel: Record<string, boolean>, tool = "selection") => listeners.forEach((l) => l(els, { selectedElementIds: sel, activeTool: { type: tool } }))
  return { api: api as never, emit }
}

afterEach(() => {
  cleanup()
})

describe("a board's tools", () => {
  it("on an empty canvas, offer the five templates drawn small on a pop card, the rest a press away, and the note key", async () => {
    const { api } = fakeApi()
    const more = vi.fn()
    render(<BoardTools api={api} editable boardId={BOARD} onMoreTemplates={more} />)
    expect(await screen.findByText("Start with a template")).toBeTruthy()
    const card = document.querySelector("[data-empty-canvas]")!
    expect(card.className).toMatch(/bg-pop/)
    expect(card.querySelectorAll("[data-template-preview]")).toHaveLength(5)
    fireEvent.click(screen.getByRole("button", { name: "See all templates" }))
    expect(more).toHaveBeenCalledTimes(1)
    expect(card.textContent).toMatch(/or press N for a note/)
  })

  // A full board opened on "Start with a template" for as long as its
  // drawing took to arrive: the card waits for the sync.
  it("wait for the board's drawing before calling it empty", async () => {
    const { api } = fakeApi()
    const view = render(<BoardTools api={api} editable boardId={BOARD} synced={false} />)
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
    view.rerender(<BoardTools api={api} editable boardId={BOARD} synced />)
    expect(await screen.findByText("Start with a template")).toBeTruthy()
  })

  it("step the empty card aside while the AI composer is open", async () => {
    const { api } = fakeApi()
    render(<BoardTools api={api} editable boardId={BOARD} quiet />)
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
  })

  it("step the empty card aside for a drag, so what is let go on it lands on the board; a drag let go elsewhere brings it back", async () => {
    const { api } = fakeApi()
    render(<BoardTools api={api} editable boardId={BOARD} />)
    await screen.findByText("Start with a template")
    const card = document.querySelector("[data-empty-canvas]")!
    expect(card.className).toContain("pointer-events-auto")
    // A drag comes over the page: at once the card takes no pointer, so a drop goes through it; then it goes.
    act(() => {
      fireEvent.dragEnter(document.body)
    })
    expect(card.className).toContain("pointer-events-none")
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
    // Let go somewhere that lays nothing: the board is still empty, so its templates are offered again.
    act(() => {
      fireEvent.drop(document.body)
    })
    expect(await screen.findByText("Start with a template")).toBeTruthy()
  })

  // A first shape on an empty board: the rectangle picked, a drag from the canvas's middle began on the card and drew
  // nothing. A drawing tool in hand, the card takes no pointer at once and goes; it comes back only on the select tool,
  // the board still empty.
  it("step the empty card aside while a drawing tool is in hand, so a drag from the middle draws; the select tool brings it back", async () => {
    const shapes: unknown[] = []
    const { api, emit } = fakeApi(shapes)
    render(<BoardTools api={api} editable boardId={BOARD} />)
    await screen.findByText("Start with a template")
    const card = document.querySelector("[data-empty-canvas]")!
    expect(card.className).toContain("pointer-events-auto")
    // The rectangle picked: the scene is the same, only the tool changed.
    act(() => emit(shapes, {}, "rectangle"))
    expect(card.className).toContain("pointer-events-none")
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
    // Any tool but the select tool keeps it away: the pen, the hand.
    act(() => emit(shapes, {}, "freedraw"))
    act(() => emit(shapes, {}, "hand"))
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
    // Put down (Escape, or the select tool) with nothing drawn: the templates are offered again.
    act(() => emit(shapes, {}, "selection"))
    expect(await screen.findByText("Start with a template")).toBeTruthy()
    // A shape drawn, and the tool back to select as Excalidraw leaves it: the card stays away.
    act(() => emit(shapes, {}, "rectangle"))
    act(() => emit([{ id: "r", type: "rectangle", isDeleted: false }], {}, "selection"))
    await act(() => new Promise((r) => setTimeout(r, 400)))
    expect(screen.queryByText("Start with a template")).toBeNull()
  })

  it("read the scene only when its shapes change, not on each frame of a pan", async () => {
    const { api, emit } = fakeApi([{ id: "a", type: "rectangle", isDeleted: false }])
    render(<BoardTools api={api} editable boardId={BOARD} />)
    const shapes: unknown[] = []
    // An empty scene, the same array 60 times: the card comes once.
    act(() => {
      for (let frame = 0; frame < 60; frame++) emit(shapes, {})
    })
    expect(await screen.findByText("Start with a template")).toBeTruthy()
    // A shape arrives: the card goes (after its fade).
    act(() => emit([{ id: "b", type: "rectangle", isDeleted: false }], {}))
    await waitFor(() => expect(screen.queryByText("Start with a template")).toBeNull())
  })
})

describe("making notes into tasks", () => {
  it("leaves out a note held in private mode, and says it waits for the round to end (miro-25)", () => {
    const { api } = fakeApi([
      { id: "open", type: "rectangle", customData: { kind: "note" } },
      { id: "held", type: "rectangle", customData: { kind: "note" } },
    ])
    const veil = (e: { id: string }) => (e.id === "held" ? { ...e, customData: { kind: "note", privateBy: "u-sam", privateName: "Sam" } } : e)
    privateViews.set(api, { holds: () => false, handle: { current: { outward: (scene: { id: string }[]) => scene.map(veil) } } })
    render(<NotesToTasksDialog open onOpenChange={vi.fn()} api={api} notes={[{ noteId: "open", text: "Ship it" }, { noteId: "held", text: "Secret plan" }]} />)
    expect(screen.getByText("Ship it")).toBeTruthy()
    expect(screen.queryByText("Secret plan")).toBeNull()
    expect(screen.getByText(/1 private note waits for the round to end\./)).toBeTruthy()
  })

  it("offers the projects the reader may add tasks to, a member's too, and says why when there are none or the read failed (UX-PROJECTS-H2)", () => {
    asked.length = 0
    const notes = [{ noteId: "open", text: "Ship it" }]
    answer = { data: { data: [{ project_uuid: "p1", project_name: "Launch" }] }, isLoading: false, mutate: () => {} }
    render(<NotesToTasksDialog open onOpenChange={vi.fn()} api={fakeApi([{ id: "open", type: "rectangle", customData: { kind: "note" } }]).api} notes={notes} />)
    expect(asked).toContain("/project/forNewTask")
    expect(asked).not.toContain("/project/projectListByAdminUID")
    expect(screen.getByRole("combobox", { name: "Project" })).toBeTruthy()
    cleanup()
    answer = { data: { data: [] }, isLoading: false, mutate: () => {} }
    render(<NotesToTasksDialog open onOpenChange={vi.fn()} api={fakeApi([{ id: "open", type: "rectangle", customData: { kind: "note" } }]).api} notes={notes} />)
    expect(screen.getByText("No project you can add tasks to yet. Ask a project's admin to add you.")).toBeTruthy()
    cleanup()
    answer = { data: undefined, isError: new Error("503"), isLoading: false, mutate: () => {} }
    render(<NotesToTasksDialog open onOpenChange={vi.fn()} api={fakeApi([{ id: "open", type: "rectangle", customData: { kind: "note" } }]).api} notes={notes} />)
    expect(screen.getByRole("button", { name: /Couldn't load your projects\. Try again/ })).toBeTruthy()
    answer = { data: undefined, isLoading: false }
  })
})
