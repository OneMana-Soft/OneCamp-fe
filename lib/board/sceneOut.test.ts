import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { privateViews } from "./privateMode"
import { flowOf, outwardFlow, outwardNow, outwardScene, outwardTexts } from "./sceneOut"

// The board as it may leave this tab (miro-25): every path but the frame's own sync that sends a board's words
// anywhere reads the scene through lib/board/sceneOut, so private mode's held words never go, and nothing goes
// while a round runs and private mode's code is still coming.

type El = {
  id: string
  type: string
  text?: string
  isDeleted?: boolean
  customData?: Record<string, unknown>
  containerId?: string | null
  frameId?: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
}
const text = (id: string, words: string, more: Partial<El> = {}): El => ({ id, type: "text", text: words, ...more })
const sceneApi = (scene: El[]) => ({ getSceneElements: () => scene.filter((e) => !e.isDeleted) })
const veiled = (e: El): El => (e.id.startsWith("held") ? { ...e, text: "", customData: { privateBy: "u-sam" } } : e)
const view = (holds: boolean, outward: ((s: readonly El[]) => El[]) | null) => ({
  holds: () => holds,
  handle: { current: outward ? { outward } : null },
})

afterEach(() => vi.useRealTimers())

describe("the board as it may leave this tab", () => {
  it("is the scene as it is on a canvas private mode never came to", () => {
    const api = sceneApi([text("a", "Ship it")])
    expect(outwardNow(api)).toEqual([text("a", "Ship it")])
  })

  it("is the handle's outward view while private mode runs: a held note goes veiled", () => {
    const api = sceneApi([text("a", "Ship it"), text("held-1", "My secret")])
    privateViews.set(api, view(false, (s) => s.map(veiled)))
    expect(outwardNow<El>(api)?.map((e) => e.text)).toEqual(["Ship it", ""])
  })

  it("is nothing while a round runs and private mode's code is still coming; then the outward view, read afresh", async () => {
    vi.useFakeTimers()
    const scene = [text("held-1", "My secret")]
    const api = sceneApi(scene)
    const gate = { holding: true, outward: null as ((s: readonly El[]) => El[]) | null }
    privateViews.set(api, { holds: () => gate.holding, handle: { get current() { return gate.outward ? { outward: gate.outward } : null } } })
    expect(outwardNow(api)).toBeNull()
    let sent: El[] | null = null
    void outwardScene<El>(api).then((s) => (sent = s))
    await vi.advanceTimersByTimeAsync(500)
    expect(sent).toBeNull()
    scene.push(text("held-2", "Another"))
    gate.holding = false
    gate.outward = (s) => s.map(veiled)
    await vi.advanceTimersByTimeAsync(150)
    expect(sent).toEqual([veiled(text("held-1", "My secret")), veiled(text("held-2", "Another"))])
  })

  it("gives up after its wait, so its caller says so and sends nothing", async () => {
    vi.useFakeTimers()
    const api = sceneApi([text("held-1", "My secret")])
    privateViews.set(api, view(true, null))
    const out = outwardScene(api, 1_000)
    const caught = out.catch((e: Error) => e)
    await vi.advanceTimersByTimeAsync(1_200)
    expect(await caught).toBeInstanceOf(Error)
  })

  it("gives AI each text's words once, as they may leave: none deleted, none blank, at most `max`", async () => {
    const api = sceneApi([
      text("a", "  Ship it  "),
      text("held-1", "My secret"),
      text("gone", "Old", { isDeleted: true }),
      { id: "box", type: "rectangle" },
      text("b", "Hire"),
      text("c", "Plan"),
    ])
    privateViews.set(api, view(false, (s) => s.map(veiled)))
    expect(await outwardTexts(api, 120)).toEqual([
      { id: "a", text: "Ship it" },
      { id: "b", text: "Hire" },
      { id: "c", text: "Plan" },
    ])
    expect(await outwardTexts(api, 2)).toEqual([
      { id: "a", text: "Ship it" },
      { id: "b", text: "Hire" },
    ])
  })
})

// Ask AI on a selection or a frame (claude-boards-03, claude-boards-02 3): the same read, of only what is in scope,
// and for "What's missing?" the arrows between what it read. A held note never goes, whatever the scope.
describe("a scoped read, as the board may leave this tab", () => {
  // Three notes (a box and its words), two joined by an arrow, one of them in a frame, a held note in the same frame
  // joined to the first, and a loose text.
  const box = (id: string, more: Partial<El> = {}): El => ({ id, type: "rectangle", ...more })
  const scene = (): El[] => [
    box("n1", { frameId: "f1" }),
    text("n1-t", "Sign up", { containerId: "n1", frameId: "f1" }),
    box("n2"),
    text("n2-t", "Pay", { containerId: "n2" }),
    box("held-n", { frameId: "f1" }),
    text("held-t", "My secret step", { containerId: "held-n", frameId: "f1" }),
    { id: "a1", type: "arrow", startBinding: { elementId: "n1" }, endBinding: { elementId: "n2" } },
    { id: "a2", type: "arrow", startBinding: { elementId: "n1" }, endBinding: { elementId: "held-n" } },
    { id: "f1", type: "frame" },
    text("loose", "Ship by Friday"),
  ]
  const held = () => {
    const api = sceneApi(scene())
    privateViews.set(api, view(false, (s) => s.map(veiled)))
    return api
  }

  it("reads only the selection: a note's words come with their note", async () => {
    expect(await outwardTexts(held(), 120, new Set(["n2", "loose"]))).toEqual([
      { id: "n2-t", text: "Pay" },
      { id: "loose", text: "Ship by Friday" },
    ])
  })

  it("reads a frame's children when the scope is the frame, and a held note among them never", async () => {
    expect(await outwardTexts(held(), 120, new Set(["f1"]))).toEqual([{ id: "n1-t", text: "Sign up" }])
  })

  it("reads the whole board without a scope, the held note veiled", async () => {
    expect((await outwardTexts(held(), 120)).map((i) => i.id)).toEqual(["n1-t", "n2-t", "loose"])
  })

  it("never reads a held note even when it is selected itself", async () => {
    expect(await outwardTexts(held(), 120, new Set(["held-n", "held-t"]))).toEqual([])
  })

  it("gives a flow's arrows between what it read, by the texts' ids; none to a held note or out of scope", async () => {
    expect(await outwardFlow(held(), 120)).toEqual({
      items: [
        { id: "n1-t", text: "Sign up" },
        { id: "n2-t", text: "Pay" },
        { id: "loose", text: "Ship by Friday" },
      ],
      links: [{ from: "n1-t", to: "n2-t" }],
    })
    expect((await outwardFlow(held(), 120, new Set(["f1"]))).links).toEqual([])
    // Without private mode the held note is a note like any other, and its arrow comes.
    expect(flowOf(scene(), 120, new Set(["n1", "held-n"])).links).toEqual([{ from: "n1-t", to: "held-t" }])
  })
})

// The guard: a board file that reads the scene and sends anything (a request, an upload, the shared document) is
// named here with how its scene goes. "sceneOut" files import lib/board/sceneOut; the canvas writes through the
// frame's writer and sends its thumbnail through the handle's outward view; the rest say why no scene goes.
const SENDS = /\b(makeRequest|axiosInstance\s*\.\s*(post|put|patch)|authedStreamFetch|publishTemplate|uploadBoardBlob|exportToBlob|exportToSvg|exportToCanvas|storeWithMakers|fetch)\s*[(<]/
const READS = /\bgetSceneElements(IncludingDeleted)?\s*\(|"@\/lib\/board\/sceneOut"/
const HOW: Record<string, string> = {
  "components/board/boardAIPanel.tsx": "sceneOut", // clustering sends the board's words; a generation sends the prompt, a refine the AI's own graph
  "components/board/boardAIAsk.tsx": "sceneOut", // Ask about this and What's missing send the words (and arrows) in scope
  "components/board/boardTools.tsx": "sceneOut", // Make tasks: a note held in private mode stays out
  "components/board/mindMapBar.tsx": "sceneOut", // Expand with AI and Make a doc send a branch's words
  "components/board/useBoardWriteUp.ts": "sceneOut", // Write this up sends ids only (boardId, scope, frameId, elementIds): the server reads its own stored scene, where a held note is only its veiled copy (tests/integration board_writeup_test.go); its cites read the outward scene
  "components/board/saveBoardTemplate.tsx": "sceneOut", // a saved template
  "components/board/boardCanvas.tsx": "writer", // the frame's sync writes through the writer; the thumbnail sends the outward view
  "components/board/privateNotesHost.tsx": "none: it writes the author's own notes only at the reveal, after the round",
  "components/board/exportRecord.ts": "none: it records an export's format; the file itself is saved on this device",
  "components/board/boardExport.tsx": "none: it saves the board as a file on this device, as its author sees it",
}
const HOW_CHECK: Record<string, RegExp> = {
  sceneOut: /from "@\/lib\/board\/sceneOut"|import\("@\/lib\/board\/sceneOut"\)/,
  writer: /\.writer\(/,
}

describe("every board path that sends the scene", () => {
  // Read from the disk, not from git's index, so the check holds in an archive copy (no .git) as in a checkout.
  const files = sourceFiles(["components/board", "lib/board", "app/app/board"], /\.(ts|tsx)$/)
  const sending = files.filter((f) => {
    const src = readFileSync(f, "utf8")
    return READS.test(src) && SENDS.test(src)
  })

  it("is named with how its scene goes, so private mode's held words never leave the tab", () => {
    expect(sending.length).toBeGreaterThan(3)
    for (const f of sending) expect(HOW[f], `${f} reads the scene and sends: read it through lib/board/sceneOut, or name it here with why no scene goes`).toBeDefined()
  })

  it("goes the way it says", () => {
    for (const [f, how] of Object.entries(HOW)) {
      expect(sending, `${f} no longer reads the scene and sends: take it off the list`).toContain(f)
      const check = HOW_CHECK[how]
      if (check) expect(readFileSync(f, "utf8"), `${f} should send its scene through ${how}`).toMatch(check)
      else expect(how).toMatch(/^none: \w/)
    }
    // The canvas's thumbnail too.
    expect(readFileSync("components/board/boardCanvas.tsx", "utf8")).toMatch(/exportToBlob\(\{\s*elements: privateRef\.current\?\.outward\(/)
  })
})
