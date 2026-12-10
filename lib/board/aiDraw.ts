// What the board's AI draws, one look for all of it: a generated diagram's nodes and arrows (Ask AI's panel), and a
// step kept from "What's missing?", which goes beside the steps it joins, clear of what is already there. Skeletons
// for convertToExcalidrawElements; the panel puts them on the board by its one way in.

// - DIAGRAM_FONT 2 is Excalidraw's sans; the editor's default hand-drawn font makes generated output look like a rough
//   sketch.
// - Graph nodes take a soft fill and a darker stroke, shaped by flowchart convention (green start/end, amber decision,
//   blue step), solid, with roughness 0 and rounded corners for a clean look.
import type { edgeBetween, Facing } from "@/lib/board/mindMap"
import { drawnBox } from "@/lib/board/scene"
import { nextNoteSpot, overlaps } from "@/lib/board/sticky"
import { FRAME_PAD, placeInFrame } from "@/lib/board/frames"
import { isFrame } from "@/lib/board/frameKind"

export const DIAGRAM_FONT = 2
export const GRAPH_STYLE: Record<string, { fill: string; stroke: string }> = {
  ellipse: { fill: "#d3f9d8", stroke: "#2f9e44" },
  diamond: { fill: "#ffec99", stroke: "#f08c00" },
  rectangle: { fill: "#d0ebff", stroke: "#1c7ed6" },
}
export const EDGE_STROKE = "#868e96"

type Pt = { x: number; y: number }
type Skeleton = Record<string, unknown>

/** A node: a container in its shape's colours, its label inside. */
export function nodeSkeleton(n: { shape: string; label: string; x: number; y: number; w: number; h: number }, id: string): Skeleton {
  const style = GRAPH_STYLE[n.shape] || GRAPH_STYLE.rectangle
  return {
    type: n.shape,
    id,
    x: n.x,
    y: n.y,
    width: n.w,
    height: n.h,
    backgroundColor: style.fill,
    strokeColor: style.stroke,
    fillStyle: "solid",
    roughness: 0,
    strokeWidth: 1.5,
    roundness: n.shape === "rectangle" ? { type: 3 } : null,
    label: { text: n.label, fontSize: 16, fontFamily: DIAGRAM_FONT, strokeColor: "#1f2933" },
  }
}

/** An arrow, straight from one point to the other when both are known. */
export function edgeSkeleton(id: string, from?: Pt, to?: Pt): Skeleton {
  const at = from && to ? { x: from.x, y: from.y, points: [[0, 0], [to.x - from.x, to.y - from.y]] } : { x: 0, y: 0 }
  return { type: "arrow", id, ...at, strokeColor: EDGE_STROKE, strokeWidth: 1.5, roughness: 0 }
}

/** A step "What's missing?" drafted: its words, and the steps (their texts' ids) it goes after and before. */
/** A step to keep; `frame` is the frame a frame-scoped What's missing? read, which the kept step lands in (V-1527). */
export type DraftStep = { text: string; after_id?: string; before_id?: string; frame?: string }

type Box = { id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; containerId?: string | null }
type Join = { arrow: string; end: "start" | "end"; target: string }

const STEP = { w: 200, h: 80, gap: 80 }
// What a step may sit over: a connector's box, a frame's or a note's words are not in its way.
const AIRY = new Set(["arrow", "line", "frame", "magicframe", "freedraw"])
const mid = (e: Box): Pt => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 })
type Rect = { x: number; y: number; w: number; h: number }
const rectOf = (e: Box): Rect => ({ x: e.x, y: e.y, w: e.width, h: e.height })
// The side an arrow leaves `from` by toward `to`: right or left when they stand clear side by side, else bottom or top.
const facing = (from: Rect, to: Rect): Facing => (to.x >= from.x + from.w ? "r" : to.x + to.w <= from.x ? "l" : to.y >= from.y + from.h ? "b" : "t")
// An arrow whose two ends sit on the boxes' borders, side to facing side (the mind map's edgeBetween), never over words.
const joining = (edge: typeof edgeBetween, id: string, from: Rect, to: Rect): Skeleton => {
  const e = edge(from, to, facing(from, to))
  return edgeSkeleton(id, { x: e.x, y: e.y }, { x: e.x + e.points[1][0], y: e.y + e.points[1][1] })
}

/**
 * A kept step: its note between the steps it joins (after the one it follows, before the one it leads to, else right
 * of the board), moved down a row while it would sit on something, and an arrow from the step before and one to the
 * step after, each from a box's side to the other's facing side (on their borders, clear of their words), whose ends
 * on the board are bound by joinExisting (lib/board/joinArrow). `edge` is lib/board/mindMap's edgeBetween, which the
 * caller loads with import() (lib/board/mindMapChunkGuard: no file imports that module statically). A step a text or its note
 * names is found by either; one deleted or gone is not joined.
 */
export function stepSkeletons(
  step: DraftStep,
  scene: readonly Box[],
  ids: { node: string; into: string; out: string },
  edge: typeof edgeBetween,
): { skeletons: Skeleton[]; joins: Join[]; frame?: { id: string; grown: { width: number; height: number } | null } } {
  const live = scene.filter((e) => !e.isDeleted)
  const byId = new Map(live.map((e) => [e.id, e]))
  const anchor = (textId?: string): Box | undefined => {
    const t = textId ? byId.get(textId) : undefined
    return (t?.containerId && byId.get(t.containerId)) || t
  }
  // A frame-scoped answer's step goes in its frame (placeInFrame: moved in from its left and top, the frame grown to
  // hold it past its right and foot), so the next What's missing? on that frame reads it (V-1527).
  const frameEl = step.frame ? byId.get(step.frame) : undefined
  const into = frameEl && isFrame(frameEl) ? frameEl : undefined
  const a = anchor(step.after_id)
  const b = anchor(step.before_id)
  const { w, h, gap } = STEP
  let x: number
  let y: number
  if (a && b) {
    x = (mid(a).x + mid(b).x) / 2 - w / 2
    y = Math.max(a.y + a.height, b.y + b.height) + gap
  } else if (a || b) {
    const o = (a || b) as Box
    x = a ? o.x + o.width + gap : o.x - gap - w
    y = mid(o).y - h / 2
  } else if (into) {
    x = into.x + FRAME_PAD
    y = into.y + FRAME_PAD
  } else {
    const board = drawnBox(live.filter((e) => !AIRY.has(e.type)))
    x = board ? board.x + board.width + 120 : 0
    y = board ? board.y : 0
  }
  const taken = live.filter((e) => !AIRY.has(e.type) && !e.containerId)
  if (taken.some((t) => overlaps({ x, y, width: w, height: h }, t))) ({ x, y } = nextNoteSpot({ x, y, width: w, height: h }, taken, "below", { width: w, height: h }))

  const placed = into ? placeInFrame(live, { x, y, width: w, height: h }, FRAME_PAD, into) : null
  if (placed) ({ x, y } = placed.box)
  const node = { x, y, w, h }
  const skeletons: Skeleton[] = [nodeSkeleton({ shape: "rectangle", label: step.text, x, y, w, h }, ids.node)]
  const joins: Join[] = []
  if (a) {
    skeletons.push({ ...joining(edge, ids.into, rectOf(a), node), end: { id: ids.node } })
    joins.push({ arrow: ids.into, end: "start", target: a.id })
  }
  if (b) {
    skeletons.push({ ...joining(edge, ids.out, node, rectOf(b)), start: { id: ids.node } })
    joins.push({ arrow: ids.out, end: "end", target: b.id })
  }
  return { skeletons, joins, ...(into ? { frame: { id: into.id, grown: placed?.grown ?? null } } : {}) }
}
