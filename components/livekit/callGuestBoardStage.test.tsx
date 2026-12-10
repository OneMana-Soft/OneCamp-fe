// The board on a call's stage, for a guest (calls package B): opened with the
// guest's own call token, never a member's session; drawn on only while its
// presenter lets everyone draw and "Guests can draw" is on (the collaboration
// server has the last word); named for its presenter.
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, render, screen } from "@testing-library/react"
import * as Y from "yjs"

const viewer: Record<string, unknown>[] = []
vi.mock("@/components/guest/GuestBoardViewer", () => ({
  GuestBoardViewer: (p: Record<string, unknown>) => (viewer.push(p), <div data-guest-canvas={String(p.boardId)} />),
}))
const publicCall = vi.fn()
vi.mock("@/services/publicApi", () => ({ publicCall: (...a: unknown[]) => publicCall(...a) }))

const { default: CallGuestBoardStage } = await import("./CallGuestBoardStage")

const BOARD = { uuid: "b1", by: "maya", draw: "everyone" as const, guests: true }
const stage = (board: typeof BOARD | { uuid: string; by: string; draw: "everyone" | "presenter"; guests: boolean } = BOARD) => (
  <CallGuestBoardStage board={board} presenter="Maya Chen" callToken="lk-token" me={{ identity: "guest-p1", name: "Guest: Priya" }} />
)

afterEach(() => {
  cleanup()
  viewer.length = 0
  vi.clearAllMocks()
})

describe("the board on a call's stage, for a guest", () => {
  it("opens it with the guest's own call token, its pictures with the board's token, and names the guest as one", async () => {
    publicCall.mockResolvedValue({ ok: true, data: { collab_token: "collab-1", document_name: "board:b1", board: "b1" } })
    render(stage())
    expect(screen.getByText("Maya Chen's board")).toBeTruthy()
    const p = viewer.at(-1)!
    expect(p).toMatchObject({ documentName: "board:b1", boardId: "b1", user: { id: "guest-p1", name: "Priya (guest)" } })
    await expect((p.tokenFetcher as () => Promise<string>)()).resolves.toBe("collab-1")
    expect(publicCall).toHaveBeenCalledWith("/guest/calls/board-token", expect.objectContaining({ method: "POST", headers: { Authorization: "Bearer lk-token" } }))
    await vi.waitFor(() => expect(viewer.at(-1)?.token).toBe("collab-1"))
  })

  it("gives the canvas no token the server refused, in the server's words", async () => {
    publicCall.mockResolvedValue({ ok: false, status: 409, msg: "There's no board on the stage.", code: "no_board" })
    render(stage())
    await expect((viewer.at(-1)!.tokenFetcher as () => Promise<string>)()).rejects.toThrow("There's no board on the stage.")
  })

  it("lets the guest draw only while everyone draws and guests may, and says so", () => {
    for (const [board, can] of [
      [BOARD, true],
      [{ ...BOARD, guests: false }, false],
      [{ ...BOARD, draw: "presenter" as const }, false],
    ] as const) {
      render(stage(board))
      expect(viewer.at(-1)?.canDraw).toBe(can)
      expect(!!screen.queryByText("You can draw")).toBe(can)
      // No toolbar while the guest can't draw (the canvas's empty bar on a phone).
      expect(document.querySelector("[data-call-board]")?.hasAttribute("data-board-view-only")).toBe(!can)
      cleanup()
    }
  })

  it("draws the board in the stage's dark, with the pills in a row of their own while its tools take the top row", () => {
    const size = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect")
    for (const [w, h, bar] of [
      [1040, 710, "overlay"],
      [374, 640, "row"],
    ] as const) {
      size.mockReturnValue({ width: w, height: h, top: 0, left: 0, right: w, bottom: h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect)
      render(stage())
      expect(viewer.at(-1)?.theme).toBe("dark")
      expect(document.querySelector("[data-board-bar]"), `${w}x${h}`).toHaveAttribute("data-board-bar", bar)
      cleanup()
    }
    size.mockRestore()
  })

  // DESIGN-BUILD-24 on a phone, CR-68's MF2: a drawing guest's tool row scrolls
  // inside the frame and fades as every strip does, as the member's does.
  // Slides control (meet-14): a guest's camera follows the room's slide, and they see which it is.
  it("opens the board at the room's slide and says which it is, with nothing to move it", () => {
    render(<CallGuestBoardStage board={{ ...BOARD, slide: "f2" }} presenter="Maya Chen" callToken="lk-token" me={{ identity: "guest-p1", name: "Guest: Priya" }} />)
    const asked = viewer.at(-1)!
    expect(asked.opensAt).toBe("f2")
    const frames = ["f1", "f2"].map((id, i) => ({ id, type: "frame", x: i * 500, y: 0, width: 400, height: 300, name: i ? "Q4 numbers" : null }))
    const scrollToContent = vi.fn()
    const api = { getSceneElements: () => frames, onChange: () => () => {}, scrollToContent, getAppState: () => ({ selectedElementIds: {}, width: 1000, height: 600 }) }
    act(() => (asked.onApiReady as (a: unknown, d: Y.Doc) => void)(api, new Y.Doc()))
    // Shown as a slide: fitted both ways, the zoom pinned (components/board/presentFrame).
    expect(scrollToContent).toHaveBeenCalledWith(expect.objectContaining({ id: "f2" }), expect.objectContaining({ fitToViewport: true, animate: false, minZoom: 1.84, maxZoom: 1.84 }))
    expect(screen.getByRole("button", { name: "Slide 2 of 2, Q4 numbers: show it again" })).toBeTruthy()
    expect(screen.queryByRole("button", { name: "Next slide" })).toBeNull()
  })

  // The canvas's phone tool row scrolls and fades on a guest's stage as on
  // every board: the canvas every board draws through marks it
  // (components/board/toolRow.test.tsx).
})

// The call's recording draws the same stage (UXA6-2, item 26a): its recorder
// holds a board token of its own, which it never fetches, and only looks.
describe("the board on a call's stage, for its recording", () => {
  it("opens it with the recorder's own token, never asks the server for one, and never draws, whatever guests may do", async () => {
    render(<CallGuestBoardStage board={BOARD} presenter="Maya Chen" recorderToken="board-token" me={{ identity: "recorder-r1", name: "Recording" }} />)
    expect(screen.getByText("Maya Chen's board")).toBeTruthy()
    const p = viewer.at(-1)!
    expect(p).toMatchObject({ documentName: "board:b1", boardId: "b1", canDraw: false, theme: "dark" })
    await expect((p.tokenFetcher as () => Promise<string>)()).resolves.toBe("board-token")
    // Its pictures load through the same token.
    await vi.waitFor(() => expect(viewer.at(-1)?.token).toBe("board-token"))
    expect(publicCall).not.toHaveBeenCalled()
    expect(screen.queryByText("You can draw")).toBeNull()
    expect(document.querySelector("[data-call-board]")).toHaveAttribute("data-board-view-only")
  })

  // DESIGN-REVIEWER-8: the recording frames the board as a member's canvas does (the call's), and draws the people
  // for a board that doesn't open rather than an empty frame.
  it("frames the drawing as the call does, and says which board didn't open", () => {
    const gone = vi.fn()
    render(<CallGuestBoardStage board={BOARD} presenter="Maya Chen" recorderToken="board-token" onUnavailable={gone} me={{ identity: "recorder-r1", name: "Recording" }} />)
    const p = viewer.at(-1)!
    expect(p.fit).toBe("drawing")
    ;(p.onUnavailable as () => void)()
    expect(gone).toHaveBeenCalledWith("b1")
  })

  it("leaves a guest's framing and connection as they were", () => {
    publicCall.mockResolvedValue({ ok: true, data: { collab_token: "collab-1", document_name: "board:b1", board: "b1" } })
    render(stage())
    expect(viewer.at(-1)?.fit).toBeUndefined()
    expect(viewer.at(-1)?.onUnavailable).toBeUndefined()
  })
})
