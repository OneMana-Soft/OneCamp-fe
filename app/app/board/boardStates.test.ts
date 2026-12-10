import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

// content.md B11: a board that is opening, gone, or couldn't be loaded says
// so in the product's own states. The page said "Board not found or access
// denied." in grey text for all three (a dropped connection included), with
// no way back and nothing to retry, and opened on a bare spinner.
const src = readFileSync("app/app/board/[board-id]/page.tsx", "utf8")

describe("a board's own states", () => {
  it("opens on the dot ground with a line, not a lone spinner", () => {
    expect(src).toMatch(/data-board-opening=""/)
    expect(src).toMatch(/Opening the board…/)
  })

  it("says a board that isn't the reader's, or is gone, or didn't load, as every screen does, with the way back", () => {
    expect(src).not.toMatch(/Board not found or access denied/)
    // components/ui/load-failure-state draws the three (its own test holds the words).
    expect(src).toMatch(/<LoadFailureState\s+error=\{boardError\}\s+noun="board"\s+onRetry=/)
    expect(src).toMatch(/Back to boards/)
  })

  it("keeps the global toast quiet, since the board says it in place", () => {
    expect(src).toMatch(/OWN_ERRORS/)
  })

  // The AI edition also quiets it while its AI composer is open; this edition
  // has none.
  it("lets the template card wait for the drawing", () => {
    // The board's tools come in one lazy chunk (components/board/boardWorkbench), which hands both on.
    expect(src).toMatch(/<BoardWorkbench [^>]*synced=\{synced\}[^>]*quiet=\{false\}/)
    expect(src).not.toMatch(/aiOpen/)
    const workbench = readFileSync("components/board/boardWorkbench.tsx", "utf8")
    expect(workbench).toMatch(/<BoardTools [^>]*synced=\{synced\}[^>]*quiet=\{quiet \|\| pickerOpen\}/)
  })

  it("shows the board's own grid, which only someone who can edit it sets (miro-02 1)", () => {
    expect(src).toMatch(/useBoardGrid\(excalApi, provider \?\? null, synced, hasEditAccess\)/)
    expect(src).toMatch(/<DropdownMenuCheckboxItem checked=\{gridOn === true\} disabled=\{!hasEditAccess \|\| gridOn === null\} onCheckedChange=\{setGrid\}>/)
    expect(src).not.toMatch(/gridModeEnabled/)
  })
})

// M6: opening a board clears its Inbox items on the server. The page records
// its view with the doc's hook (hooks/useRecordView: once per open, then the
// Inbox badge reads the server's count), and still lists the board in recent
// places once the view is recorded.
describe("a board's view", () => {
  it("is recorded with the doc's hook, then the board joins recent places", () => {
    expect(src).toMatch(/useRecordView\(BoardsPost\.RecordBoardView, "board_uuid", boardId, !!boardInfo, recentBoards\)/)
    expect(src).toMatch(/^const recentBoards = \(\) => void appMutate\(recentPlacesKey\("board"\)\);?$/m)
    expect(src).not.toMatch(/apiEndpoint: BoardsPost\.RecordBoardView/)
  })
})
