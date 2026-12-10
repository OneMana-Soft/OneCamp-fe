import { describe, expect, it } from "vitest"
import { sourceFiles } from "@/lib/testing/sourceFiles"
import { chainOf, dynamicImportRe, importRe, resolve, routeEntries, sourceOf, walk } from "../../scripts/fluidity/reach.mjs"

// V-1254 (19 Nov 2026). The board's AI panel (Ask AI's composer) is a chunk of its own, fetched from the opener's
// first pointer, focus or open: the board page's first load held it, and through it lib/board/ids.ts, which nothing
// else on the page uses (31 KB gz of a first load that only an editor who asks the AI needs). And the panel reaches
// no canvas: a lazy chunk's group is what its target reaches beyond what the page holds, so a panel that read a
// constant from boardCanvas re-held the canvas's whole reach in its own group (127 modules copied, V-1167 (g)); the
// board's element limits live in lib/board/boardLimits, a leaf both read.
const PAGE = "app/app/board/[board-id]/page.tsx"
const PANEL = "components/board/boardAIPanel.tsx"
// Write this up's preview: a lazy piece of the panel's own (claude-boards-09 1), held to the panel's rule.
const WRITE_UP = "components/board/boardWriteUp.tsx"
const CANVASES = ["components/board/boardCanvas.tsx", "components/guest/GuestBoardViewer.tsx"]
// The shared core: a lazy chunk that reaches it re-cuts the chunks of every page that loads it (LEAD-RULES, 30 Oct 00:13).
const SHARED_CORE = ["hooks/useFetch.ts", "hooks/usePost.ts", "hooks/use-toast.ts", "lib/axiosInstance.ts"]

/** What `entries` reach by static imports, each named with the chain that brings it. */
function held(entries: string[], files: string[]): string[] {
  const reached = (walk(entries) as { files: Map<string, string | null> }).files
  return files.filter((file) => reached.has(file)).map((file) => chainOf(reached, file))
}

describe("the board's AI panel, a chunk of its own", () => {
  it("is not in the board page's first load, nor is the board's ids module it brought", () => {
    expect(held(routeEntries(PAGE), [PANEL, "lib/board/ids.ts"])).toEqual([])
  })

  it("comes by the board page's import()", () => {
    const targets = [...(sourceOf(PAGE) as string).matchAll(dynamicImportRe)].map((m) => resolve(m[1], PAGE))
    expect(targets).toContain(PANEL)
  })

  // Its openers are drawn for those who can edit alone, so a commenter's or viewer's tab never asks for it
  // (e2e/boardAIPanelLazy.spec.ts); a share link's guest page and a call's stage never import it at all.
  it("is imported by the board page alone, by import() or otherwise", () => {
    const importers = sourceFiles(["app", "components", "hooks", "lib"], /\.tsx?$/).filter((file) => {
      const src = sourceOf(file) as string
      return [...src.matchAll(importRe), ...src.matchAll(dynamicImportRe)].some((m) => resolve(m[1], file) === PANEL)
    })
    expect(importers).toEqual([PAGE])
  })

  it("fetches Write this up's preview by its own import(), at the first Write this up", () => {
    expect(held([PANEL], [WRITE_UP])).toEqual([])
    expect([...(sourceOf(PANEL) as string).matchAll(dynamicImportRe)].map((m) => resolve(m[1], PANEL))).toContain(WRITE_UP)
  })

  // The size cut (e0cca8e40): the write-up's piece takes the cites from their leaf (boardCites), so its group holds no copy of Ask.
  it("Write this up's piece reaches its cites through the leaf, never through boardAIAsk", () => {
    expect(held([WRITE_UP], ["components/board/boardAIAsk.tsx"])).toEqual([])
  })

  it("reaches no canvas, so its group holds none of the canvas's reach", () => {
    expect(held([PANEL], CANVASES)).toEqual([])
  })

  // The board page holds the post, the stream and the toast on its first load, so it hands them to the panel (and the
  // panel to its UI studio), with the member's model choice, whose client comes by import() at the picker's first read.
  // ONE allowance, no wildcard (WB-187, 19 Nov): the model picker's AI gate (withAI, the edition gate every AI entry
  // point keeps: components/ai/aiEntryPointsGated) reads the client config through hooks/useClientConfig, which
  // imports axios. The board page's first load holds both files (its canvas reads the config), so that one path adds
  // no copy to the panel's chunk. Every other path in is refused.
  const GATE_CORE_PATH = { file: "hooks/useClientConfig.ts", importer: "components/common/withFeature.tsx" }
  it("reaches no shared core: its opener hands it the post, the stream and the toast", () => {
    const allowed = (file: string, importer: string) => file === GATE_CORE_PATH.file && importer === GATE_CORE_PATH.importer
    const reached = (walk([PANEL, WRITE_UP], { follow: (file: string, importer: string) => !allowed(file, importer) }) as { files: Map<string, string | null> }).files
    const core = [...reached.keys()].filter((file) => SHARED_CORE.includes(file) || file.startsWith("lib/http/"))
    expect(core.map((file) => chainOf(reached, file))).toEqual([])
    // The allowance is that one path, from the picker's gate, and lapses with it; the page holds both of its files.
    const whole = (walk([PANEL]) as { files: Map<string, string | null> }).files
    expect(chainOf(whole, GATE_CORE_PATH.file)).toBe(
      "hooks/useClientConfig.ts <- components/common/withFeature.tsx <- components/ai/AiModelPicker.tsx <- components/board/boardAIPanel.tsx",
    )
    expect(held(routeEntries(PAGE), [GATE_CORE_PATH.importer, GATE_CORE_PATH.file]).map((chain) => chain.split(" <- ")[0])).toEqual([
      GATE_CORE_PATH.importer,
      GATE_CORE_PATH.file,
    ])
  })

  // V-1525's cite press reads the board's bars (boardTopFoot) and a frame's kind (isFrame): through small modules of
  // their own, so the panel's chunk takes no copy of presentFrame's slides or of Find's whole module (+1.4 KB gz).
  it("reads the board's bars and frames through small modules, not presentFrame's nor findOnBoard's", () => {
    expect(held([PANEL], ["components/board/presentFrame.ts", "lib/board/findOnBoard.ts"])).toEqual([])
  })
})
