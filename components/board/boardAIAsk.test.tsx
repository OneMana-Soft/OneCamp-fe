import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { privateViews } from "@/lib/board/privateMode"
import { AskBody, ScopeChips, ScopeRead, selectionScope, themeDraft, useAskBoard, useBoardScope, type AskSource, type ScopeKind } from "./boardAIAsk"

// Ask AI on a selection or a frame (claude-boards-03, claude-boards-02 3): the scope chip, "Ask about this" and
// "What's missing?" read only what is in scope as the board may leave the tab (a held note never goes), and a
// drafted step stays in the panel, nothing written, until Keep.

type El = { id: string; type: string; text?: string; containerId?: string | null; frameId?: string | null; startBinding?: { elementId: string } | null; endBinding?: { elementId: string } | null; customData?: Record<string, unknown>; version?: number; isDeleted?: boolean }
const note = (id: string, words: string, frameId: string | null = null): El[] => [
  { id, type: "rectangle", frameId, version: 1 },
  { id: `${id}-t`, type: "text", text: words, containerId: id, frameId, version: 1 },
]
const SCENE = (): El[] => [
  ...note("n1", "Sign up", "f1"),
  ...note("n2", "Pay", "f1"),
  ...note("held", "My secret step", "f1"),
  ...note("n3", "Ship"),
  { id: "a1", type: "arrow", startBinding: { elementId: "n1" }, endBinding: { elementId: "n2" }, version: 1 },
  { id: "f1", type: "frame", version: 1 },
]

function fakeApi(selected: string[] = [], scene = SCENE()) {
  // Where the board looks, as Excalidraw's appState has it, which updateScene merges into.
  const view = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1280, height: 860, offsetLeft: 0, offsetTop: 0 }
  let state = { ...view, selectedElementIds: Object.fromEntries(selected.map((id) => [id, true])) as Record<string, boolean> }
  const listeners = new Set<(els: readonly unknown[], s: typeof state) => void>()
  const api = {
    getAppState: () => state,
    getSceneElements: () => scene,
    onChange: (l: (els: readonly unknown[], s: typeof state) => void) => (listeners.add(l), () => listeners.delete(l)),
    updateScene: vi.fn(({ appState }: { appState: Partial<typeof state> }) => {
      state = { ...state, ...appState }
      listeners.forEach((l) => l(scene, state))
    }),
    scrollToContent: vi.fn(),
    // Drawing on the board: Excalidraw hands its listeners a new elements array.
    draw: (els: El[]) => {
      scene = els
      listeners.forEach((l) => l(scene, state))
    },
    // Excalidraw binds a hand-drawn arrow at pointer up IN PLACE: the same array, the arrow's version bumped.
    bindInPlace: (id: string, from: string, to: string) => {
      const arrow = scene.find((e) => e.id === id)!
      Object.assign(arrow, { startBinding: { elementId: from }, endBinding: { elementId: to }, version: (arrow.version ?? 0) + 1 })
      listeners.forEach((l) => l(scene, state))
    },
    // A pan: the same array and versions, only the view moves.
    pan: () => {
      state = { ...state, scrollX: 40 } as typeof state
      listeners.forEach((l) => l(scene, state))
    },
  }
  // Private mode runs, and the held note is veiled as it may leave this tab.
  privateViews.set(api, { holds: () => false, handle: { current: { outward: <T,>(s: readonly T[]) => s.map((e) => ((e as El).id.startsWith("held") ? { ...e, text: "" } : e)) } } })
  return api
}

function Harness({ api, makeRequest, keep, close }: { api: AskSource; makeRequest: ReturnType<typeof vi.fn>; keep: ReturnType<typeof vi.fn>; close: () => void }) {
  const scope = useBoardScope(api, true)
  const board = useAskBoard({ api, boardId: "b-1", makeRequest: makeRequest as never, scope, keep: keep as never, open: true })
  return (
    <>
      <ScopeChips scope={scope} />
      <AskBody board={board} sheet={false} disabled={false} close={close} />
    </>
  )
}

const setup = (selected: string[], reply: unknown | ((body: unknown) => unknown), scene?: El[]) => {
  const api = fakeApi(selected, scene)
  const makeRequest = vi.fn(async ({ payload }: { payload: unknown }) => (typeof reply === "function" ? (reply as (b: unknown) => unknown)(payload) : reply))
  const keep = vi.fn(async () => true)
  const close = vi.fn()
  render(<Harness api={api as never} makeRequest={makeRequest} keep={keep} close={close} />)
  return { api, makeRequest, keep, close }
}
const chip = (name: string) => screen.getByRole("radio", { name })
const askAbout = async (q: string) => {
  fireEvent.change(screen.getByRole("textbox", { name: "Ask about this" }), { target: { value: q } })
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Ask" })))
}

afterEach(cleanup)
// One animation frame, as the scope reads a drawing once a frame.
const nextFrame = () => act(async () => new Promise<void>((done) => requestAnimationFrame(() => done())))

describe("the scope", () => {
  it("is the selection's ids and the frame it is or sits in", () => {
    const scene = SCENE()
    expect(selectionScope({ n3: true }, scene)).toEqual({ ids: ["n3"], frame: null })
    expect(selectionScope({ n1: true }, scene)).toEqual({ ids: ["n1"], frame: "f1" })
    expect(selectionScope({ n3: true, f1: true }, scene)).toEqual({ ids: ["n3", "f1"], frame: "f1" })
    expect(selectionScope({}, scene)).toEqual({ ids: [], frame: null })
  })

  it("offers Selection first when there is one, This frame when it sits in one, and Whole board always", () => {
    setup(["n1"], {})
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Selection", "This frame", "Whole board"])
    expect(chip("Selection")).toHaveAttribute("aria-checked", "true")
    cleanup()
    setup([], {})
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["Whole board"])
    expect(chip("Whole board")).toHaveAttribute("aria-checked", "true")
  })
})

describe("the scope's chips", () => {
  it("move the pick with the arrow keys, one tab stop, as every radiogroup does", () => {
    setup(["n1"], {})
    expect(chip("Selection")).toHaveAttribute("aria-checked", "true")
    expect(chip("This frame")).toHaveAttribute("tabindex", "-1")
    fireEvent.keyDown(chip("Selection"), { key: "ArrowRight" })
    expect(chip("This frame")).toHaveAttribute("aria-checked", "true")
  })
})

describe("what a result read (V-1498)", () => {
  // Cluster's themes say which scope they came from, in the words of the chip that chose it (one copy of the words).
  it.each<[ScopeKind, number, string, string]>([
    ["selection", 3, "Selection", "From Selection · 3 notes"],
    ["frame", 3, "This frame", "From This frame · 3 notes"],
    ["board", 24, "Whole board", "From Whole board · 24 notes"],
    ["selection", 1, "Selection", "From Selection · 1 note"],
  ])("names its scope (%s, %i read) in its chip's own words", (kind, read, label, says) => {
    render(
      <>
        <ScopeChips scope={{ kind, options: [kind], ids: undefined, scene: 0, choose: vi.fn() }} />
        <ScopeRead kind={kind} read={read} />
      </>,
    )
    expect(chip(label)).toHaveAttribute("aria-checked", "true")
    expect(document.querySelector("[data-board-ai-read]")?.textContent).toBe(says)
  })
})

describe("Ask about this", () => {
  it("sends only the selection's words, with the question, quietly (the panel says a refusal itself)", async () => {
    const { makeRequest } = setup(["n3"], { answer: "Ship it Friday.", cites: ["n3-t"] })
    await askAbout("When do we ship?")
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(makeRequest.mock.calls[0][0]).toEqual({
      apiEndpoint: "/board/aiAsk",
      payload: { board_uuid: "b-1", mode: "ask", question: "When do we ship?", items: [{ id: "n3-t", text: "Ship" }] },
      quiet: true,
    })
  })

  it("reads a frame's children when This frame is chosen, and a held note among them never", async () => {
    const { makeRequest } = setup(["n1", "held"], { answer: "Two steps.", cites: [] })
    fireEvent.click(chip("This frame"))
    await askAbout("What is here?")
    expect((makeRequest.mock.calls[0][0] as { payload: { items: unknown } }).payload.items).toEqual([
      { id: "n1-t", text: "Sign up" },
      { id: "n2-t", text: "Pay" },
    ])
  })

  it("never sends a held note, even when it alone is selected: it says there is nothing to read", async () => {
    const { makeRequest } = setup(["held"], { answer: "x", cites: [] })
    await askAbout("What does it say?")
    expect(makeRequest).not.toHaveBeenCalled()
    expect(screen.getByRole("alert")).toHaveTextContent("The selection has no words to read")
  })

  it("shows the answer with the notes it used; a press on one selects it and brings it into view", async () => {
    const { api } = setup([], { answer: "Paying comes after signing up.", cites: ["n2-t", "gone", "n1-t"] })
    await askAbout("What order?")
    expect(screen.getByText("Paying comes after signing up.")).toBeInTheDocument()
    // A cited id it did not send is not shown.
    const cites = screen.getAllByTitle("Select it on the board")
    expect(cites.map((c) => c.textContent)).toEqual(["Pay", "Sign up"])
    fireEvent.click(cites[0])
    expect(api.updateScene).toHaveBeenLastCalledWith({ appState: { selectedElementIds: { n2: true } } })
    expect(api.scrollToContent).toHaveBeenCalledWith([expect.objectContaining({ id: "n2" })], expect.anything())
  })

  it("brings a cited note into what the panel leaves in view, at the board's zoom (V-1525)", async () => {
    const { api } = setup([], { answer: "Paying comes after signing up.", cites: ["n2-t"] })
    Object.assign(api.getAppState(), { scrollX: 0, scrollY: 0, zoom: { value: 1.5 }, width: 1280, height: 860, offsetLeft: 0, offsetTop: 0 })
    // The panel floats over the board's foot, in the middle: the room above it is the larger.
    const panel = document.body.appendChild(document.createElement("div"))
    panel.setAttribute("data-board-ai", "")
    panel.getBoundingClientRect = () => ({ left: 380, right: 900, top: 420, bottom: 736, width: 520, height: 316, x: 380, y: 420, toJSON: () => ({}) })
    await askAbout("What order?")
    fireEvent.click(screen.getByTitle("Select it on the board"))
    expect(api.scrollToContent).toHaveBeenLastCalledWith([expect.objectContaining({ id: "n2" })], {
      fitToViewport: true,
      maxZoom: 1.5,
      canvasOffsets: { top: 0, left: 0, right: 0, bottom: 440 },
      animate: expect.any(Boolean),
    })
    panel.remove()
  })

  it("says calmly, in one line, when this server has no such endpoint yet", async () => {
    setup([], () => Promise.reject({ response: { status: 404, data: "404 page not found" } }))
    await askAbout("Anything?")
    expect(screen.getByRole("status")).toHaveTextContent("Ask about this isn't available on this server yet.")
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("says it is offline and sends nothing while offline", async () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false)
    const { makeRequest } = setup([], { answer: "x", cites: [] })
    await askAbout("Anything?")
    expect(makeRequest).not.toHaveBeenCalled()
    expect(screen.getByRole("alert")).toHaveTextContent("You're offline")
    online.mockRestore()
  })

  it("closes the panel on Escape in the question, as the prompt does, and asks nothing", () => {
    const { makeRequest, close } = setup([], { answer: "x", cites: [] })
    const question = screen.getByRole("textbox", { name: "Ask about this" })
    fireEvent.change(question, { target: { value: "Anything?" } })
    fireEvent.keyDown(question, { key: "Escape" })
    expect(close).toHaveBeenCalledTimes(1)
    expect(makeRequest).not.toHaveBeenCalled()
  })
})

// V-1687 (claude-boards-03 clause 1): a decline for a fact the sent notes lack names the notes it read ("Checked"), as
// chips made by the cites' own code, so a reader sees the answer read only what was in scope.
const DECLINE = "The notes don't say what the print vendor costs."
const notesRow = (label: string) => document.querySelector<HTMLElement>(`[data-board-ai-notes="${label}"]`)
const chipsOf = (label: string) => [...(notesRow(label)?.querySelectorAll("button") ?? [])].map((b) => b.textContent)
const GONE = "That note is no longer on the board."

describe("a decline names the notes it checked (V-1687)", () => {
  it("shows the notes a decline read as Checked chips, once each, in the order they were sent; a press selects one", async () => {
    // checked as a careless server might write it: out of order, repeated, an id never sent, and the held note's.
    const { api, makeRequest } = setup([], { answer: DECLINE, cites: [], checked: ["n3-t", "n1-t", "gone", "n3-t", "held-t", "n2-t"] })
    await askAbout("How much is the print vendor?")
    expect((makeRequest.mock.calls[0][0] as { payload: { items: { id: string }[] } }).payload.items.map((i) => i.id)).toEqual(["n1-t", "n2-t", "n3-t"])
    expect(screen.getByText(DECLINE)).toBeInTheDocument()
    expect(chipsOf("Checked")).toEqual(["Sign up", "Pay", "Ship"])
    expect(notesRow("Checked")?.textContent).toMatch(/^Checked/)
    expect(notesRow("From")).toBeNull()
    // The cites' own chips: one touch group, each a touch target, the same title and press.
    expect(notesRow("Checked")).toHaveAttribute("data-touch-group", "24")
    const checked = screen.getAllByTitle("Select it on the board")
    for (const c of checked) expect(c).toHaveAttribute("data-touch-target")
    fireEvent.click(checked[1])
    expect(api.updateScene).toHaveBeenLastCalledWith({ appState: { selectedElementIds: { n2: true } } })
    expect(api.scrollToContent).toHaveBeenCalledWith([expect.objectContaining({ id: "n2" })], expect.anything())
    // V-1207: a press only selects; nothing is written to the board's elements.
    for (const [scene] of api.updateScene.mock.calls) expect(Object.keys(scene)).toEqual(["appState"])
  })

  it("is the From row's own code: the same chips under another label", async () => {
    const replies = [{ answer: "Pay comes second.", cites: ["n2-t"] }, { answer: DECLINE, cites: [], checked: ["n2-t"] }]
    setup([], () => replies.shift())
    await askAbout("What comes second?")
    const from = notesRow("From")?.outerHTML ?? ""
    expect(from).toContain("Pay")
    await askAbout("How much is the print vendor?")
    expect(notesRow("Checked")?.outerHTML).toBe(from.replaceAll("From", "Checked"))
  })

  it("beside an answer that cites shows From only, never Checked; a reply whose every cite is unknown shows Checked", async () => {
    const replies = [
      { answer: "Pay comes second.", cites: ["n2-t"], checked: ["n1-t"] },
      { answer: DECLINE, cites: ["invented"], checked: ["n1-t"] },
    ]
    setup([], () => replies.shift())
    await askAbout("What comes second?")
    expect(chipsOf("From")).toEqual(["Pay"])
    expect(notesRow("Checked")).toBeNull()
    await askAbout("How much is the print vendor?")
    expect(notesRow("From")).toBeNull()
    expect(chipsOf("Checked")).toEqual(["Sign up"])
  })

  it.each<[string, unknown]>([
    ["an older server sends no checked", { answer: DECLINE, cites: [] }],
    ["checked is empty", { answer: DECLINE, cites: [], checked: [] }],
    ["every checked id is one it did not send", { answer: DECLINE, cites: [], checked: ["gone", "held-t"] }],
    ["checked is not a list", { answer: DECLINE, cites: [], checked: "n1-t" }],
  ])("shows the decline alone, no row, when %s", async (_, reply) => {
    setup([], reply)
    await askAbout("How much is the print vendor?")
    expect(screen.getByText(DECLINE)).toBeInTheDocument()
    expect(notesRow("Checked")).toBeNull()
    expect(screen.queryAllByTitle("Select it on the board")).toEqual([])
  })

  it("on a selection with no words asks nothing and leaves no row from the last decline: its one line says so", async () => {
    const { api, makeRequest } = setup([], { answer: DECLINE, cites: [], checked: ["n1-t"] })
    await askAbout("How much is the print vendor?")
    expect(chipsOf("Checked")).toEqual(["Sign up"])
    // Only the held note selected: the scope is the selection, which has no words that may leave the tab.
    act(() => api.updateScene({ appState: { selectedElementIds: { held: true } } }))
    await askAbout("And now?")
    expect(makeRequest).toHaveBeenCalledTimes(1)
    expect(screen.getByRole("alert")).toHaveTextContent("The selection has no words to read. Select notes or text, or choose Whole board.")
    expect(notesRow("Checked")).toBeNull()
    expect(screen.queryByText(DECLINE)).toBeNull()
  })

  it.each([
    ["it is offline", "alert", "You're offline. Connect, then ask again."],
    ["this server has no such endpoint", "status", "Ask about this isn't available on this server yet."],
    ["the AI fails", "alert", "The AI couldn't answer just now. Try again in a moment."],
    ["nothing answers", "alert", "Couldn't reach the server. Try again in a moment."],
  ] as const)("clears the last decline's Checked row when the next ask fails because %s: its one line alone", async (why, role, says) => {
    const fail = why === "this server has no such endpoint" ? { response: { status: 404, data: "404 page not found" } } : why === "the AI fails" ? { response: { status: 500, data: { msg: "boom" } } } : new Error("network")
    let n = 0
    setup([], () => (n++ === 0 ? { answer: DECLINE, cites: [], checked: ["n1-t"] } : Promise.reject(fail)))
    await askAbout("How much is the print vendor?")
    expect(chipsOf("Checked")).toEqual(["Sign up"])
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(why !== "it is offline")
    await askAbout("And the venue?")
    online.mockRestore()
    expect(screen.getByRole(role)).toHaveTextContent(says)
    expect(notesRow("Checked")).toBeNull()
    expect(screen.queryByText(DECLINE)).toBeNull()
  })

  it.each<[string, string, unknown]>([
    ["deleted", "From", { answer: "Pay comes second.", cites: ["n2-t", "n1-t"] }],
    ["deleted", "Checked", { answer: DECLINE, cites: [], checked: ["n1-t", "n2-t"] }],
    ["soft-deleted (isDeleted)", "From", { answer: "Pay comes second.", cites: ["n2-t", "n1-t"] }],
    ["soft-deleted (isDeleted)", "Checked", { answer: DECLINE, cites: [], checked: ["n1-t", "n2-t"] }],
  ])("a press on a note %s since the reply, in its %s row, selects nothing and says so in one calm line", async (how, label, reply) => {
    const { api } = setup([], reply)
    await askAbout("What comes second?")
    expect(chipsOf(label)).toContain("Pay")
    // Excalidraw's getSceneElements leaves a deleted note out; a stand-in may still hand it over, marked isDeleted.
    act(() => api.draw(how === "deleted" ? SCENE().filter((e) => !e.id.startsWith("n2")) : SCENE().map((e) => (e.id.startsWith("n2") ? { ...e, isDeleted: true } : e))))
    fireEvent.click(screen.getByRole("button", { name: "Pay" }))
    expect(api.updateScene).not.toHaveBeenCalled()
    expect(api.scrollToContent).not.toHaveBeenCalled()
    expect(screen.getByRole("status")).toHaveTextContent(GONE)
    expect(screen.queryByRole("alert")).toBeNull()
    // The answer and its row stay; a note still there selects, and the line goes.
    expect(chipsOf(label)).toContain("Sign up")
    fireEvent.click(screen.getByRole("button", { name: "Sign up" }))
    expect(api.updateScene).toHaveBeenLastCalledWith({ appState: { selectedElementIds: { n1: true } } })
    expect(screen.queryByText(GONE)).toBeNull()
  })
})

describe("What's missing?", () => {
  it("is off, with its reason, when the scope holds no flow", () => {
    setup(["n3"], {})
    expect(screen.getByRole("button", { name: "What's missing?" })).toBeDisabled()
    expect(screen.getByText("Join two or more notes with an arrow to make a flow first.")).toBeInTheDocument()
  })

  it("sends the flow's words and arrows, and lists the steps as drafts: nothing is on the board until Keep", async () => {
    const reply = { steps: [{ text: "Verify email", after_id: "n1-t", before_id: "n2-t" }, { text: "Send receipt", after_id: "n2-t" }] }
    const { api, makeRequest, keep } = setup([], reply)
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "What's missing?" })))
    expect((makeRequest.mock.calls[0][0] as { payload: unknown }).payload).toEqual({
      board_uuid: "b-1",
      mode: "missing",
      items: [
        { id: "n1-t", text: "Sign up" },
        { id: "n2-t", text: "Pay" },
        { id: "n3-t", text: "Ship" },
      ],
      links: [{ from: "n1-t", to: "n2-t" }],
    })
    expect(screen.getByText("Verify email")).toBeInTheDocument()
    expect(screen.getByText("Send receipt")).toBeInTheDocument()
    // Drafts only: no element written, nothing kept.
    expect(api.updateScene).not.toHaveBeenCalled()
    expect(keep).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: 'Drop "Send receipt"' }))
    expect(screen.queryByText("Send receipt")).toBeNull()
    expect(keep).not.toHaveBeenCalled()

    await act(async () => fireEvent.click(screen.getByRole("button", { name: 'Keep "Verify email"' })))
    expect(keep).toHaveBeenCalledTimes(1)
    expect(keep).toHaveBeenCalledWith([{ text: "Verify email", after_id: "n1-t", before_id: "n2-t" }])
    await waitFor(() => expect(screen.queryByText("Verify email")).toBeNull())
  })

  it("keeps a step from This frame's flow in that frame (V-1527)", async () => {
    const { keep } = setup(["n1"], { steps: [{ text: "Verify email", after_id: "n1-t", before_id: "n2-t" }] })
    fireEvent.click(chip("This frame"))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "What's missing?" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: 'Keep "Verify email"' })))
    expect(keep).toHaveBeenCalledWith([{ text: "Verify email", after_id: "n1-t", before_id: "n2-t", frame: "f1" }])
  })

  it("turns on once an arrow joins two notes in scope, with the panel still open", async () => {
    const scene = [...note("n3", "Ship"), ...note("n4", "Tell support")]
    const { api } = setup([], {}, scene)
    expect(screen.getByRole("button", { name: "What's missing?" })).toBeDisabled()
    act(() => api.draw([...scene, { id: "a2", type: "arrow", startBinding: { elementId: "n3" }, endBinding: { elementId: "n4" }, version: 1 }]))
    await waitFor(() => expect(screen.getByRole("button", { name: "What's missing?" })).toBeEnabled())
    expect(screen.queryByText("Join two or more notes with an arrow to make a flow first.")).toBeNull()
  })

  it("turns on when a hand-drawn arrow is bound at pointer up in place (the same array, its version bumped)", async () => {
    const scene = [...note("n3", "Ship"), ...note("n4", "Tell support")]
    const { api } = setup([], {}, scene)
    act(() => api.draw([...scene, { id: "a2", type: "arrow", startBinding: null, endBinding: null, version: 1 }]))
    await nextFrame()
    expect(screen.getByRole("button", { name: "What's missing?" })).toBeDisabled()
    act(() => api.bindInPlace("a2", "n3", "n4"))
    await waitFor(() => expect(screen.getByRole("button", { name: "What's missing?" })).toBeEnabled())
    expect(screen.queryByText("Join two or more notes with an arrow to make a flow first.")).toBeNull()
  })

  it("reads the board again on a drawing only: a pan (the view alone moves) reads nothing", async () => {
    const { api } = setup([], {})
    await nextFrame()
    const reads = vi.spyOn(api, "getSceneElements")
    act(() => {
      api.pan()
      api.pan()
    })
    await nextFrame()
    expect(reads).not.toHaveBeenCalled()
  })

  it("keeps a draft once, however fast Keep is pressed twice, and says calmly when nothing is missing", async () => {
    let release = () => {}
    const { keep } = setup([], { steps: [{ text: "A", after_id: "n1-t" }] })
    keep.mockImplementation(() => new Promise<boolean>((done) => (release = () => done(true))))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "What's missing?" })))
    fireEvent.click(screen.getByRole("button", { name: 'Keep "A"' }))
    fireEvent.click(screen.getByRole("button", { name: 'Keep "A"' }))
    fireEvent.click(screen.getByRole("button", { name: "Keep all" }))
    expect(screen.getByRole("button", { name: "Keep all" })).toBeDisabled()
    await act(async () => release())
    expect(keep).toHaveBeenCalledTimes(1)
    cleanup()
    setup([], { steps: [] })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "What's missing?" })))
    expect(screen.getByRole("status")).toHaveTextContent("Nothing seems to be missing from this flow.")
  })

  it("keeps all the drafts in one go, and an id it did not send never reaches the board", async () => {
    const { keep } = setup([], { steps: [{ text: "A", after_id: "n1-t" }, { text: "B", before_id: "held-t" }] })
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "What's missing?" })))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Keep all" })))
    expect(keep).toHaveBeenCalledWith([
      { text: "A", after_id: "n1-t", before_id: undefined },
      { text: "B", after_id: undefined, before_id: undefined },
    ])
  })
})

describe("Draft tasks from Cluster's themes (claude-boards-02 1-2)", () => {
  it("sends the themed notes' words as they may leave this tab: a held note's never, even when a theme names it", async () => {
    const api = fakeApi()
    const themes = [{ theme: "Checkout", item_ids: ["n1-t", "held-t", "n2-t"] }]
    const text = await themeDraft(api as unknown as AskSource, themes, new Set(["n1-t", "n2-t", "held-t", "n3-t"]))
    expect(text).toBe("## Checkout\n- Sign up\n- Pay\n## Other notes\n- Ship")
    expect(text).not.toContain("secret")
  })

  it("reads only what Cluster read: a note outside it stays out", async () => {
    const text = await themeDraft(fakeApi() as unknown as AskSource, [{ theme: "Checkout", item_ids: ["n1-t"] }], new Set(["n1-t"]))
    expect(text).toBe("## Checkout\n- Sign up")
  })
})
