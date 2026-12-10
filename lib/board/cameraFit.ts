/**
 * Fit board and Fit selection (miro-01 item 2): a jump (lib/board/cameraJump) that fits what's drawn, or what's selected,
 * in the room the board's bars and side panels leave. Only the camera keys import this (components/board/boardCamera,
 * boardCameraItems): the bars' geometry (lib/board/canvasRoom) stays off cameraJump, which every camera move imports.
 */
import { BOARD_BARS, BOARD_SCREEN, BOARD_SIDES, canvasInsets, type CanvasInsets } from "@/lib/board/canvasRoom"
import { drawnBox, type Box } from "@/lib/board/scene"
import { jumpToContent, type CameraState, type Scrolls } from "@/lib/board/cameraJump"

/** Room kept round what a fit shows, as Excalidraw's own fit keeps (its getEditorUIOffsets' PADDING). */
export const FIT_MARGIN = 16
/** The zooms a fit keeps to: Excalidraw's fit never goes past 100%, and its camera never under 10% (its MIN_ZOOM). */
const FIT_ZOOMS = { min: 0.1, max: 1 }

type Drawn = { id: string; isDeleted?: boolean; x: number; y: number; width: number; height: number; angle?: number; points?: readonly (readonly [number, number])[] }
/** What a fit reads and writes. */
export type Fits = Scrolls & { getAppState(): CameraState & { width: number; height: number; selectedElementIds?: Readonly<Record<string, boolean>>; viewModeEnabled?: boolean }; getSceneElements(): readonly Drawn[] }

/** The offsets a fit keeps: the bars' insets and FIT_MARGIN; null when that leaves no room (or the canvas has none). */
export function fitRoom(insets: CanvasInsets, view: { width: number; height: number }, margin = FIT_MARGIN): CanvasInsets | null {
  const o = { top: insets.top + margin, right: insets.right + margin, bottom: insets.bottom + margin, left: insets.left + margin }
  const w = view.width - o.left - o.right
  const h = view.height - o.top - o.bottom
  return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? o : null
}

/**
 * The zoom at which `box` just fits the room `room` leaves on a `view`-sized canvas, as presentFrame works out a slide's:
 * Excalidraw's fit rounds its zoom down to a tenth, so a board that fits at 19% was drawn at 10%, half the size the
 * room has (CODE-REVIEWER-833, FIX 1). A box with no width (or height) is fitted by its other side.
 */
export function fitZoom(box: Box, view: { width: number; height: number }, room: CanvasInsets): number {
  const z = Math.min((view.width - room.left - room.right) / box.width, (view.height - room.top - room.bottom) / box.height)
  return Math.min(FIT_ZOOMS.max, Math.max(FIT_ZOOMS.min, z))
}

/**
 * The box a turned element takes up, as Excalidraw's own bounds count it: drawnBox (the box rule the map, a paste and the
 * notes bar share) reads a shape unturned, but Excalidraw turns each shape (a line's points too) round the centre of its
 * box and centres a fit on the turned bounds, so a fit's pinned zoom read from the unturned box let a long bar stood
 * upright at the drawing's edge run past the margin and off the canvas. The box round the turned box: |w cos a| + |h sin a|
 * wide, |w sin a| + |h cos a| tall, round the same centre; never smaller than Excalidraw's bounds (an ellipse's are
 * tighter), so what a fit shows always fits. An unturned element is its own box.
 */
function turnedBox(el: Drawn): Drawn {
  if (!el.angle) return el
  const box = drawnBox([el])
  if (!box) return el
  const cos = Math.abs(Math.cos(el.angle))
  const sin = Math.abs(Math.sin(el.angle))
  const width = box.width * cos + box.height * sin
  const height = box.width * sin + box.height * cos
  return { id: el.id, x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height }
}

// ---- Fit board and Fit selection (Shift+1, Shift+2) ----

const NO_ROOM: CanvasInsets = { top: 0, right: 0, bottom: 0, left: 0 }

/**
 * Fits `targets` in the room the board's bars leave, never past 100% (Excalidraw's fit), without animating, at the
 * exact zoom that fits (fitZoom) the box of the targets as turned (turnedBox), pinned. The room is measured on the board
 * `host` belongs to (its screen, a member's page or a share link's guest's board): in a doc with two whiteboard embeds,
 * each embed's own (CODE-REVIEWER-833, N2).
 */
function fitTo(api: Fits, targets: readonly Drawn[], host: Element | null): boolean {
  const s = api.getAppState()
  const box = drawnBox(targets.map(turnedBox))
  if (!box || !(s.width > 0 && s.height > 0)) return false
  const room = fitRoom(canvasInsets(host?.closest(BOARD_SCREEN) ?? null, BOARD_BARS, BOARD_SIDES), s)
  const zoom = fitZoom(box, s, room ?? NO_ROOM)
  jumpToContent(api, targets, { fitToContent: true, animate: false, minZoom: zoom, maxZoom: zoom, ...(room ? { canvasOffsets: room } : {}) })
  return true
}

const live = (api: Fits) => api.getSceneElements().filter((e) => !e.isDeleted)

/** Fit board: everything drawn; false on an empty board. `host`: any element of the board's own screen. */
export const fitBoard = (api: Fits, host: Element | null): boolean => fitTo(api, live(api), host)

/** Fit selection: what's selected; false with nothing selected. */
export function fitSelection(api: Fits, host: Element | null): boolean {
  const picked = api.getAppState().selectedElementIds
  return fitTo(api, live(api).filter((e) => picked?.[e.id]), host)
}

/** Whether the board can select (Fit selection has a use): Excalidraw's view mode, a board only viewed, selects nothing. */
export const canSelect = (state: { viewModeEnabled?: boolean }): boolean => !state.viewModeEnabled
