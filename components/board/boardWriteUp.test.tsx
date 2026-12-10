import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { apiErrorStatus, refusalReason } from "@/lib/utils/apiError"
import { ScopeChips, useBoardScope, type AskSource } from "./boardAIAsk"
import { useBoardWriteUp, type WriteUpOutline } from "./useBoardWriteUp"
import { WriteUpActions, WriteUpBody } from "./boardWriteUp"
import { pinTestClock, TEST_TODAY } from "@/lib/testing/testClock"
import { privateViews } from "@/lib/board/privateMode"

// "Write this up" (claude-boards-09 1, miro-30 2): the scope chip's scope (Whole board, This frame, Selection) becomes a
// preview of its themes, decisions and actions, each naming the notes it came from; Create doc makes ONE doc of it and
// opens it, and the actions go to the shared Make tasks list. Refusals read through refusalReason: a label's own words,
// an empty scope in plain words, offline and a model that is off as one calm line with Try again.

const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))
let sheet = false
vi.mock("@/components/ui/overlayMode", async (real) => ({ ...(await real<object>()), useSheetMode: () => sheet }))
vi.mock("@/components/ai/AiModelPicker", () => ({ default: () => null }))
vi.mock("@/components/board/boardUIStudio", () => ({ default: () => null }))
pinTestClock()

type El = { id: string; type: string; text?: string; containerId?: string | null; frameId?: string | null; version: number }
const note = (id: string, words: string, frameId: string | null = null): El[] => [
  { id, type: "rectangle", frameId, version: 1 },
  { id: `${id}-t`, type: "text", text: words, containerId: id, frameId, version: 1 },
]
const SCENE = (): El[] => [...note("n1", "Ship the site", "f1"), ...note("n2", "Price at 49", "f1"), ...note("n3", "Hire a designer"), { id: "f1", type: "frame", version: 1 }]

function fakeApi(selected: string[] = [], scene = SCENE()) {
  const state = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1280, height: 860, offsetLeft: 0, offsetTop: 0, selectedElementIds: Object.fromEntries(selected.map((id) => [id, true])) }
  return {
    getAppState: () => state,
    getSceneElements: () => scene,
    getFiles: () => ({}),
    onChange: () => () => {},
    updateScene: vi.fn(),
    scrollToContent: vi.fn(),
  }
}

const OUTLINE: WriteUpOutline = {
  title: "Launch",
  themes: [{ title: "The site", points: ["Ship it first"], itemIds: ["n1"] }],
  decisions: [{ text: "Price at 49", itemIds: ["n2-t"] }],
  actions: [{ text: "Hire a designer", owner: { uuid: "u-lee", name: "Lee" }, due: "2026-12-04", itemIds: ["n3"] }],
}
const PROJECT = { kind: "project", id: "p-1", name: "Launch plan" } as const
const PRIVATE = { kind: "private", id: "", name: "Your private docs" } as const
const refused = (status: number, data?: unknown) => Object.assign(new Error(`status ${status}`), { response: { status, data } })
const offline = () => Object.assign(new Error("Network Error"), { request: {} })
const REFUSAL = { status: apiErrorStatus, reason: refusalReason }

function Harness({ api, makeRequest, draftTasks, done }: { api: AskSource; makeRequest: ReturnType<typeof vi.fn>; draftTasks?: (text: string) => void; done?: (said?: string) => void }) {
  const scope = useBoardScope(api, true)
  const w = useBoardWriteUp({ api, boardId: "b-1", makeRequest, scope, refusal: REFUSAL, open: true, draftTasks, done: done ?? (() => {}) })
  return (
    <div>
      <ScopeChips scope={scope} action={<button onClick={w.start}>Write this up</button>} />
      {w.on && (
        <>
          <WriteUpBody w={w} show={vi.fn()} />
          <WriteUpActions w={w} />
        </>
      )}
    </div>
  )
}
const writeUp = () => fireEvent.click(screen.getByRole("button", { name: "Write this up" }))

afterEach(() => {
  cleanup()
  sheet = false
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe("Write this up: the preview", () => {
  it("writes up the whole board: themes, decisions and actions, each with the notes it came from", async () => {
    const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await screen.findByText("The site")
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ apiEndpoint: "/board/aiWriteUp", payload: { boardId: "b-1", scope: "board" }, quiet: true }))
    const preview = document.querySelector("[data-board-writeup]") as HTMLElement
    expect(within(preview).getByText("Ship it first")).toBeTruthy()
    expect(within(preview).getByText("Price at 49", { selector: "p, li" })).toBeTruthy()
    expect(within(preview).getByText(/Hire a designer/, { selector: "p, li" })).toBeTruthy()
    expect(within(preview).getByText(/Lee/)).toBeTruthy()
    // Each row's cited notes, by their words on the board (a note's id or its text's).
    const cites = [...preview.querySelectorAll("[data-board-cite]")].map((c) => c.textContent)
    expect(cites).toEqual(["Ship the site", "Price at 49", "Hire a designer"])
    // Where the doc will go, before anything is written (ADDENDUM 1): the board's project, or the writer's private docs.
    expect(within(preview).getByText("Goes to Launch plan")).toBeTruthy()
  })

  it("says a board no project links goes to the writer's private docs", async () => {
    const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PRIVATE }))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText("Goes to Your private docs")).toBeTruthy()
  })

  it("sends This frame's id, or the selection's ids, as the chip chose", async () => {
    const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    const { unmount } = render(<Harness api={fakeApi(["f1"]) as unknown as AskSource} makeRequest={makeRequest} />)
    fireEvent.click(screen.getByRole("radio", { name: "This frame" }))
    writeUp()
    await waitFor(() => expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ payload: { boardId: "b-1", scope: "frame", frameId: "f1" } })))
    unmount()
    render(<Harness api={fakeApi(["n1", "n3"]) as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await waitFor(() => expect(makeRequest).toHaveBeenLastCalledWith(expect.objectContaining({ payload: { boardId: "b-1", scope: "selection", elementIds: ["n1", "n3"] } })))
  })

  it("says an empty scope in plain words, with nothing to create", async () => {
    const makeRequest = vi.fn(async () => ({ title: "", themes: [], decisions: [], actions: [], empty: true }))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText(/Nothing to write up here yet/)).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Create doc" })).toBeNull()
  })

  it("shows a label's refusal in the label's own words, with no Try again", async () => {
    const words = "Labelled Confidential: what it holds stays on this board."
    const makeRequest = vi.fn(async () => Promise.reject(refused(403, { code: "label_forbids", msg: words })))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect((await screen.findByRole("alert")).textContent).toBe(words)
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
  })

  it("says a model that is off (503) in one calm line, and Try again asks again", async () => {
    const makeRequest = vi.fn(async (): Promise<unknown> => Promise.reject(refused(503, { msg: "The AI is off" })))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText("The AI can't write this up just now. Try again in a moment.")).toBeTruthy()
    makeRequest.mockImplementationOnce(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await screen.findByText("The site")
    expect(makeRequest).toHaveBeenCalledTimes(2)
  })

  it("says offline in one calm line, before and after a send", async () => {
    const makeRequest = vi.fn(async () => Promise.reject(offline()))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    vi.stubGlobal("navigator", { ...navigator, onLine: false })
    writeUp()
    expect(await screen.findByText("You're offline. Connect, then try again.")).toBeTruthy()
    expect(makeRequest).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
  })

  it("a server without the route (404/405) says so, with no Try again", async () => {
    const makeRequest = vi.fn(async (): Promise<unknown> => Promise.reject(refused(404)))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText("Write this up isn't available on this server yet.")).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull()
    expect(screen.queryByRole("alert")).toBeNull()
  })

  it("an unreached server (online, no answer) is one calm line with Try again", async () => {
    const makeRequest = vi.fn(async () => Promise.reject(offline()))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText("Couldn't reach the server. Try again in a moment.")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy()
  })

  it("says what it is writing up while it waits", async () => {
    const makeRequest = vi.fn(() => new Promise(() => {}))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect((await screen.findByRole("status")).textContent).toContain("Writing up the whole board")
  })

  // The cites go only as they may leave this tab: while private mode's code is late, outwardScene gives up after 10 s.
  // A good preview stays: its outline, without cites, and no error line.
  it("keeps a good outline when its cites run late: no cites, no error line", async () => {
    // Fake timers instead of the file's pinned clock (vitest refuses them once the date is mocked), from the same day.
    vi.useRealTimers()
    vi.useFakeTimers({ now: TEST_TODAY })
    try {
      const api = fakeApi()
      privateViews.set(api, { holds: () => true, handle: { current: null } })
      const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
      render(<Harness api={api as unknown as AskSource} makeRequest={makeRequest} />)
      writeUp()
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000 + 200)
      })
      expect(screen.queryByText("Couldn't reach the server. Try again in a moment.")).toBeNull()
      expect(screen.queryByRole("alert")).toBeNull()
      const preview = document.querySelector("[data-board-writeup]") as HTMLElement
      expect(preview).toBeTruthy()
      expect(within(preview).getByText("The site")).toBeTruthy()
      expect(within(preview).getByText("Price at 49", { selector: "p, li" })).toBeTruthy()
      expect(preview.querySelectorAll("[data-board-cite]")).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe("Write this up: the doc and the tasks", () => {
  it("Create doc sends the previewed outline and opens the doc", async () => {
    const done = vi.fn()
    const makeRequest = vi.fn(async (r: { apiEndpoint: string }) => (r.apiEndpoint === "/board/aiWriteUp" ? { ...OUTLINE, empty: false, destination: PROJECT } : { docId: "d-9", url: "/app/doc/d-9", destination: PROJECT }))
    render(<Harness api={fakeApi(["f1"]) as unknown as AskSource} makeRequest={makeRequest} done={done} />)
    fireEvent.click(screen.getByRole("radio", { name: "This frame" }))
    writeUp()
    await screen.findByText("The site")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create doc" })))
    expect(makeRequest).toHaveBeenLastCalledWith(expect.objectContaining({ apiEndpoint: "/board/aiWriteUpDoc", payload: { boardId: "b-1", scope: "frame", frameId: "f1", outline: OUTLINE }, quiet: true }))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/doc/d-9"))
    // The success line names where it went.
    expect(done).toHaveBeenCalledWith("Written up in Launch plan.")
  })

  it("Create doc for a selection sends its ids, as the preview did (ADDENDUM 2)", async () => {
    const makeRequest = vi.fn(async (r: { apiEndpoint: string }) => (r.apiEndpoint === "/board/aiWriteUp" ? { ...OUTLINE, empty: false, destination: PROJECT } : { docId: "d-9", url: "/app/doc/d-9", destination: PROJECT }))
    render(<Harness api={fakeApi(["n1", "n3"]) as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await screen.findByText("The site")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create doc" })))
    expect(makeRequest).toHaveBeenLastCalledWith(expect.objectContaining({ apiEndpoint: "/board/aiWriteUpDoc", payload: { boardId: "b-1", scope: "selection", elementIds: ["n1", "n3"], outline: OUTLINE } }))
  })

  it("a note drawn just now, not yet saved (400), is one calm line with Try again", async () => {
    const makeRequest = vi.fn(async (): Promise<unknown> => Promise.reject(refused(400, { msg: "element n9 is not on this board" })))
    render(<Harness api={fakeApi(["n1"]) as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    expect(await screen.findByText("What you just drew hasn't saved yet. Try again in a moment.")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    makeRequest.mockImplementationOnce(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
    await screen.findByText("The site")
  })

  it("never opens a url off the app: the doc's own route instead", async () => {
    const makeRequest = vi.fn(async (r: { apiEndpoint: string }) => (r.apiEndpoint === "/board/aiWriteUp" ? { ...OUTLINE, empty: false, destination: PROJECT } : { docId: "d-9", url: "https://elsewhere.example/x", destination: PRIVATE }))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await screen.findByText("The site")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create doc" })))
    await waitFor(() => expect(push).toHaveBeenCalledWith("/app/doc/d-9"))
  })

  it("a refused Create doc keeps the preview and says why", async () => {
    const makeRequest = vi.fn(async (r: { apiEndpoint: string }) => {
      if (r.apiEndpoint === "/board/aiWriteUp") return { ...OUTLINE, empty: false, destination: PROJECT }
      throw refused(403, { code: "forbidden", msg: "Only board editors who can add docs to Launch can write this up." })
    })
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await screen.findByText("The site")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create doc" })))
    expect((await screen.findByRole("alert")).textContent).toBe("Only board editors who can add docs to Launch can write this up.")
    expect(screen.getByText("The site")).toBeTruthy()
    expect(push).not.toHaveBeenCalled()
  })

  it("a server without Create doc's route (405) says so calmly, and keeps the preview", async () => {
    const makeRequest = vi.fn(async (r: { apiEndpoint: string }) => {
      if (r.apiEndpoint === "/board/aiWriteUp") return { ...OUTLINE, empty: false, destination: PROJECT }
      throw refused(405)
    })
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} />)
    writeUp()
    await screen.findByText("The site")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Create doc" })))
    expect(await screen.findByText("Write this up isn't available on this server yet.")).toBeTruthy()
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.getByText("The site")).toBeTruthy()
  })

  it("the actions go to the shared Make tasks list, each with its owner and date", async () => {
    const draftTasks = vi.fn()
    const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    render(<Harness api={fakeApi() as unknown as AskSource} makeRequest={makeRequest} draftTasks={draftTasks} />)
    writeUp()
    await screen.findByText("The site")
    fireEvent.click(screen.getByRole("button", { name: "Make a task" }))
    expect(draftTasks).toHaveBeenCalledWith("## Actions\n- Hire a designer (Lee, due 2026-12-04)")
  })
})

describe("Write this up in the AI panel", () => {
  async function panel(o: { disabled?: boolean } = {}) {
    const { default: BoardAIPanel } = await import("./boardAIPanel")
    const makeRequest = vi.fn(async () => ({ ...OUTLINE, empty: false, destination: PROJECT }))
    const hands = { post: { makeRequest, isSubmitting: false }, toast: vi.fn(), stream: vi.fn(), models: {}, draftTasks: vi.fn(), refusal: REFUSAL }
    render(<BoardAIPanel boardId="b-1" api={fakeApi() as never} disabled={o.disabled} open onOpenChange={() => {}} hands={hands as never} />)
    return { makeRequest }
  }

  it("is a board editor's: a viewer, a commenter or a guest has no panel, so no Write this up", async () => {
    await panel({ disabled: true })
    expect(screen.queryByRole("button", { name: "Write this up" })).toBeNull()
  })

  it("sits on the scope chip's row for an editor", async () => {
    await panel()
    const chips = screen.getByRole("radiogroup", { name: "What the AI reads" })
    expect(chips.parentElement?.parentElement?.querySelector("button[data-board-writeup-open]")?.textContent).toContain("Write this up")
  })

  it("at phone width previews in the panel's drawer, Create doc and Make tasks pinned at its foot", async () => {
    sheet = true
    await panel()
    fireEvent.click(await screen.findByRole("button", { name: "Write this up" }))
    await screen.findByText("The site")
    const foot = document.querySelector("[data-sheet-footer]") as HTMLElement
    expect(within(foot).getByRole("button", { name: "Create doc" })).toBeTruthy()
    expect(within(foot).getByRole("button", { name: "Make a task" })).toBeTruthy()
    expect(document.querySelector("[data-sheet-footer] [data-board-writeup]")).toBeNull()
  })
})
