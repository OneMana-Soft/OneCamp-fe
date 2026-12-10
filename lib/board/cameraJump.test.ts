import { afterEach, describe, expect, it, vi } from "vitest"
import {
  BACK_STEPS,
  backSteps,
  cameraBack,
  cameraOf,
  jumpToCamera,
  jumpToContent,
  moveCamera,
  moveToContent,
  pushCamera,
  rememberCamera,
  returnToCamera,
  sameCamera,
  stepBack,
  subscribeBack,
  type Camera,
} from "./cameraJump"
import { fitBoard, fitRoom, fitSelection } from "./cameraFit"

// miro-01 items 2 and 3: the one place that remembers the camera before a jump
// (a map press, Find, Frames, Fit board...) and takes it back. A person's own
// pan, wheel or pinch is no jump; a move that isn't one (the camera put back
// as a board opens, a follow's next frame) remembers nothing.

const at = (scrollX: number, scrollY: number, zoom = 1): Camera => ({ scrollX, scrollY, zoom })

type El = { id: string; x: number; y: number; width: number; height: number; angle?: number; isDeleted?: boolean }

/** A stand-in for Excalidraw's API: a camera, a scene, a selection; scrollToContent puts the camera on its targets. */
function board(els: El[] = [], selected: string[] = []) {
  const state = { scrollX: 0, scrollY: 0, zoom: { value: 1 }, width: 1000, height: 800, selectedElementIds: Object.fromEntries(selected.map((id) => [id, true])) }
  const api = {
    state,
    getAppState: () => state,
    getSceneElements: () => els,
    updateScene: vi.fn((scene: { appState?: Partial<typeof state> }) => Object.assign(state, scene.appState ?? {})),
    scrollToContent: vi.fn((targets: unknown, _opts?: Record<string, unknown>) => {
      const t = (Array.isArray(targets) ? targets : [targets]) as El[]
      state.scrollX = -(t[0]?.x ?? 0)
      state.scrollY = -(t[0]?.y ?? 0)
    }),
  }
  return api
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe("the pure rules", () => {
  it("reads a camera from Excalidraw's state", () => {
    expect(cameraOf({ scrollX: 3, scrollY: -4, zoom: { value: 0.5 } })).toEqual(at(3, -4, 0.5))
  })

  it("calls two cameras the same within half a screen pixel and a thousandth of zoom", () => {
    expect(sameCamera(at(10, 10, 2), at(10.2, 9.8, 2))).toBe(true)
    expect(sameCamera(at(10, 10, 2), at(10.3, 10, 2))).toBe(false)
    expect(sameCamera(at(0, 0, 1), at(0, 0, 1.0005))).toBe(true)
    expect(sameCamera(at(0, 0, 1), at(0, 0, 1.01))).toBe(false)
  })

  it("keeps the newest steps only, and never a repeat of the last", () => {
    let stack: Camera[] = []
    for (let i = 0; i < BACK_STEPS + 3; i++) stack = pushCamera(stack, at(i * 100, 0))
    expect(stack).toHaveLength(BACK_STEPS)
    expect(stack[0]).toEqual(at(300, 0))
    expect(pushCamera(stack, at((BACK_STEPS + 2) * 100, 0))).toHaveLength(BACK_STEPS)
    expect(pushCamera([at(1, 1)], at(1, 1))).toEqual([at(1, 1)])
    expect(BACK_STEPS).toBeGreaterThanOrEqual(5)
  })

  it("steps back to the newest camera that isn't the one shown, dropping those that are", () => {
    expect(stepBack([at(1, 1), at(2, 2)], at(9, 9))).toEqual({ to: at(2, 2), stack: [at(1, 1)] })
    expect(stepBack([at(1, 1), at(2, 2)], at(2, 2))).toEqual({ to: at(1, 1), stack: [] })
    expect(stepBack([at(2, 2)], at(2, 2))).toEqual({ to: null, stack: [] })
    expect(stepBack([], at(0, 0))).toEqual({ to: null, stack: [] })
  })

  it("fits in the room the board's bars leave, with a margin, and never in none", () => {
    expect(fitRoom({ top: 60, right: 0, bottom: 56, left: 0 }, { width: 1000, height: 800 })).toEqual({ top: 76, right: 16, bottom: 72, left: 16 })
    expect(fitRoom({ top: 400, right: 0, bottom: 400, left: 0 }, { width: 1000, height: 800 })).toBeNull()
    expect(fitRoom({ top: 0, right: 0, bottom: 0, left: 0 }, { width: 0, height: 0 })).toBeNull()
    expect(fitRoom({ top: Number.NaN, right: 0, bottom: 0, left: 0 }, { width: 1000, height: 800 })).toBeNull()
  })
})

describe("jumps and Back", () => {
  it("remembers the camera before a jump to content, and Back puts it back", () => {
    const api = board([{ id: "a", x: 500, y: 300, width: 10, height: 10 }])
    api.state.scrollX = 40
    api.state.scrollY = -20
    jumpToContent(api, api.getSceneElements(), { fitToContent: true })
    expect(api.scrollToContent).toHaveBeenCalledTimes(1)
    expect(backSteps(api)).toEqual([at(40, -20)])
    expect(cameraBack(api)).toBe(true)
    expect(cameraOf(api.state)).toEqual(at(40, -20))
    expect(backSteps(api)).toEqual([])
    expect(cameraBack(api)).toBe(false)
  })

  it("remembers before a jump to a camera, zoom included", () => {
    const api = board()
    api.state.zoom = { value: 0.7 }
    jumpToCamera(api, { scrollX: 9, scrollY: 9, zoom: { value: 2 } })
    expect(cameraOf(api.state)).toEqual(at(9, 9, 2))
    cameraBack(api)
    expect(cameraOf(api.state)).toEqual(at(0, 0, 0.7))
  })

  it("remembers nothing for a move that isn't a jump", () => {
    const api = board([{ id: "a", x: 5, y: 5, width: 1, height: 1 }])
    moveCamera(api, { scrollX: 100, scrollY: 100 })
    moveToContent(api, api.getSceneElements(), { fitToContent: true })
    expect(backSteps(api)).toEqual([])
  })

  it("walks back several jumps, one per press, and keeps one stack per board", () => {
    const api = board()
    const other = board()
    jumpToCamera(api, { scrollX: 1, scrollY: 0 })
    jumpToCamera(api, { scrollX: 2, scrollY: 0 })
    jumpToCamera(api, { scrollX: 3, scrollY: 0 })
    expect(backSteps(other)).toEqual([])
    cameraBack(api)
    expect(api.state.scrollX).toBe(2)
    cameraBack(api)
    expect(api.state.scrollX).toBe(1)
    cameraBack(api)
    expect(api.state.scrollX).toBe(0)
  })

  it("tells a listener when Back's steps change, and stops when asked", () => {
    const api = board()
    const heard = vi.fn()
    const stop = subscribeBack(api, heard)
    rememberCamera(api)
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    rememberCamera(api)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it("puts the camera back where a presentation began and uses up that step: End slides leaves no Back with nowhere to go", () => {
    const api = board()
    api.state.scrollX = 50
    const before = rememberCamera(api)
    // The slides move the camera (moves, not jumps), then End slides from a slide puts it back.
    moveCamera(api, { scrollX: -900, scrollY: -400, zoom: { value: 0.5 } })
    returnToCamera(api, before)
    expect(cameraOf(api.state)).toEqual(at(50, 0))
    expect(backSteps(api), "the presentation's one step is used up").toEqual([])
    expect(cameraBack(api)).toBe(false)
  })

  it("keeps the steps of jumps from before the presentation, and of one made during it", () => {
    const api = board()
    jumpToCamera(api, { scrollX: 10, scrollY: 0 })
    const before = rememberCamera(api)
    moveCamera(api, { scrollX: -900, scrollY: 0 })
    returnToCamera(api, before)
    expect(backSteps(api), "the jump before the slides keeps its step").toEqual([at(0, 0)])
    // A jump made during the slides (Go to canvas, then a press on the map): Back goes there after End slides.
    const again = rememberCamera(api)
    moveCamera(api, { scrollX: -900, scrollY: 0 })
    jumpToCamera(api, { scrollX: -2000, scrollY: 0 })
    returnToCamera(api, again)
    expect(cameraOf(api.state)).toEqual(at(10, 0))
    expect(backSteps(api)).toEqual([at(0, 0), at(10, 0), at(-900, 0)])
    expect(cameraBack(api)).toBe(true)
    expect(cameraOf(api.state)).toEqual(at(-900, 0))
  })

  it("glides a jump that asks to, and never for someone who asks for less motion", () => {
    const media = (reduce: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: reduce && q.includes("reduce"), media: q }))
    const api = board([{ id: "a", x: 5, y: 5, width: 1, height: 1 }])
    media(false)
    jumpToContent(api, api.getSceneElements(), { fitToContent: true, animate: true })
    media(true)
    jumpToContent(api, api.getSceneElements(), { fitToContent: true, animate: true })
    expect(api.scrollToContent.mock.calls.map((c) => c[1])).toMatchObject([{ animate: true }, { animate: false }])
  })
})

describe("Fit board and Fit selection", () => {
  const els = [
    { id: "a", x: 0, y: 0, width: 100, height: 100 },
    { id: "b", x: 2000, y: 900, width: 100, height: 100 },
  ]

  it("fits every drawn thing, without animating, and Back returns", () => {
    const api = board(els)
    api.state.scrollX = 77
    expect(fitBoard(api, null)).toBe(true)
    const [targets, opts] = api.scrollToContent.mock.calls[0]
    expect(targets).toEqual(els)
    expect(opts).toMatchObject({ fitToContent: true, animate: false })
    // At the exact zoom that fits, pinned: Excalidraw's fit rounds its zoom down to a tenth, so a board that fits at
    // 19% came out at 10%, half the size the room has (CODE-REVIEWER-833, FIX 1). The drawing is 2100 x 1000 board px;
    // the room, 1000 x 800 less the 16 px margin all round, is 968 x 768: the width binds.
    expect(opts?.minZoom).toBeCloseTo(968 / 2100, 9)
    expect(opts?.maxZoom).toBe(opts?.minZoom)
    cameraBack(api)
    expect(api.state.scrollX).toBe(77)
  })

  it("fits a small drawing at 100%, a huge one at Excalidraw's 10% floor, and a line with no width by its height", () => {
    const zoom = (drawn: El[]) => {
      const api = board(drawn)
      fitBoard(api, null)
      const opts = api.scrollToContent.mock.calls[0][1]
      expect(opts?.maxZoom).toBe(opts?.minZoom)
      return opts?.minZoom
    }
    expect(zoom([{ id: "s", x: 0, y: 0, width: 50, height: 40 }])).toBe(1)
    expect(zoom([{ id: "h", x: 0, y: 0, width: 90_000, height: 90_000 }])).toBe(0.1)
    expect(zoom([{ id: "l", x: 0, y: 0, width: 0, height: 1536 }])).toBeCloseTo(768 / 1536, 9)
  })

  it("fits a turned shape by the box it turns into, as Excalidraw centres it: an upright bar at the drawing's edge stays inside the margin", () => {
    // Excalidraw centres a fit on its own bounds, which turn with a shape (its getCommonBounds); the pinned zoom has to
    // come from the same turned box. A bar 1000 board px long stood upright at a note's right edge was fitted by its
    // unturned 1000 px width (zoom 96.8%), and Excalidraw drew it 968 px tall on an 800 px canvas: 84 px cut off at the
    // top and at the bottom. The room is 1000 x 800 less the 16 px margin all round: 968 x 768.
    const corners = (e: El) => {
      const cx = e.x + e.width / 2
      const cy = e.y + e.height / 2
      const [c, s] = [Math.cos(e.angle ?? 0), Math.sin(e.angle ?? 0)]
      return [[e.x, e.y], [e.x + e.width, e.y], [e.x, e.y + e.height], [e.x + e.width, e.y + e.height]].map(([px, py]) => [
        cx + (px - cx) * c - (py - cy) * s,
        cy + (px - cx) * s + (py - cy) * c,
      ])
    }
    /** Where Excalidraw draws `drawn` at the fit's pinned zoom: its own turned bounds, centred in the room, in screen px. */
    const shown = (drawn: El[]) => {
      const api = board(drawn)
      fitBoard(api, null)
      const zoom = api.scrollToContent.mock.calls[0][1]?.minZoom as number
      const pts = drawn.flatMap(corners)
      const w = (Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]))) * zoom
      const h = (Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1]))) * zoom
      return { zoom, left: 500 - w / 2, right: 500 + w / 2, top: 400 - h / 2, bottom: 400 + h / 2 }
    }
    const inside = (s: ReturnType<typeof shown>) => {
      expect(s.left).toBeGreaterThanOrEqual(16 - 1e-6)
      expect(s.right).toBeLessThanOrEqual(1000 - 16 + 1e-6)
      expect(s.top).toBeGreaterThanOrEqual(16 - 1e-6)
      expect(s.bottom).toBeLessThanOrEqual(800 - 16 + 1e-6)
    }
    const note = { id: "n", x: 0, y: 0, width: 200, height: 200 }
    // Turned a quarter round its centre (400, 100): it stands 1000 tall at x 380-420, from y -400 to 600.
    const bar = { id: "b", x: -100, y: 80, width: 1000, height: 40, angle: Math.PI / 2 }
    const upright = shown([note, bar])
    inside(upright)
    expect(upright.zoom).toBeCloseTo(768 / 1000, 9)
    // A square turned 225 degrees (a cosine and a sine both below zero) is 1000 * sqrt(2) across either way.
    const diamond = shown([{ id: "d", x: 0, y: 0, width: 1000, height: 1000, angle: (5 * Math.PI) / 4 }])
    inside(diamond)
    expect(diamond.zoom).toBeCloseTo(768 / (1000 * Math.SQRT2), 9)
    // An unturned drawing is fitted as before.
    expect(shown([note, { ...bar, angle: 0 }]).zoom).toBeCloseTo(968 / 1000, 9)
  })

  it("does nothing on an empty board: no move, nothing remembered", () => {
    const api = board([])
    expect(fitBoard(api, null)).toBe(false)
    expect(api.scrollToContent).not.toHaveBeenCalled()
    expect(backSteps(api)).toEqual([])
  })

  it("does nothing on a canvas not laid out yet (no NaN or zero zoom)", () => {
    const api = board(els)
    api.state.width = 0
    api.state.height = 0
    expect(fitBoard(api, null)).toBe(false)
    expect(api.scrollToContent).not.toHaveBeenCalled()
  })

  it("fits only what's selected, and nothing with nothing selected", () => {
    const api = board(els, ["b"])
    expect(fitSelection(api, null)).toBe(true)
    expect(api.scrollToContent.mock.calls[0][0]).toEqual([els[1]])
    const none = board(els)
    expect(fitSelection(none, null)).toBe(false)
    expect(none.scrollToContent).not.toHaveBeenCalled()
  })

  it("leaves deleted things out", () => {
    const api = board([...els, { id: "c", x: 9e6, y: 9e6, width: 1, height: 1, isDeleted: true }])
    fitBoard(api, null)
    expect(api.scrollToContent.mock.calls[0][0]).toEqual(els)
  })
})
