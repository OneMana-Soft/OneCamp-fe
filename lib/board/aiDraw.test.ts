import { describe, expect, it } from "vitest"
import { edgeSkeleton, nodeSkeleton, stepSkeletons, type DraftStep } from "./aiDraw"
import { joinExisting } from "./joinArrow"
import { edgeBetween } from "./mindMap"

// A step kept from Ask AI's "What's missing?": its note between the steps it joins, clear of what is there, and
// arrows from the step before and to the step after, whose ends on the board are bound like a mind map's new node.

type Box = { id: string; type: string; x: number; y: number; width: number; height: number; isDeleted?: boolean; containerId?: string | null }
const box = (id: string, x: number, y: number, more: Partial<Box> = {}): Box => ({ id, type: "rectangle", x, y, width: 100, height: 60, ...more })
const words = (id: string, of: string): Box => ({ id, type: "text", x: 0, y: 0, width: 10, height: 10, containerId: of })
const IDS = { node: "s", into: "s-in", out: "s-out" }
type Pt = { x: number; y: number }
// An arrow skeleton's first and last points on the board.
const ends = (s: Record<string, unknown>): [Pt, Pt] => {
  const { x, y, points } = s as { x: number; y: number; points: [number, number][] }
  const last = points[points.length - 1]
  return [{ x: x + points[0][0], y: y + points[0][1] }, { x: x + last[0], y: y + last[1] }]
}
// On the box's outline, within 1 px: inside the box grown by 1 px, and within 1 px of one of its four sides.
const onBorder = (p: Pt, b: Box) =>
  p.x >= b.x - 1 && p.x <= b.x + b.width + 1 && p.y >= b.y - 1 && p.y <= b.y + b.height + 1 &&
  [p.x - b.x, p.x - b.x - b.width, p.y - b.y, p.y - b.y - b.height].some((d) => Math.abs(d) <= 1)

describe("a kept step", () => {
  it("goes below and between the steps it joins, with an arrow from the one before and one to the one after", () => {
    const scene = [box("a", 0, 0), words("a-t", "a"), box("b", 400, 0), words("b-t", "b")]
    const { skeletons, joins } = stepSkeletons({ text: "Verify email", after_id: "a-t", before_id: "b-t" }, scene, IDS, edgeBetween)
    expect(skeletons[0]).toMatchObject({ id: "s", type: "rectangle", x: 150, y: 140, width: 200, height: 80, label: { text: "Verify email" } })
    expect(skeletons[1]).toMatchObject({ id: "s-in", type: "arrow", x: 100, y: 30, points: [[0, 0], [50, 150]], end: { id: "s" } })
    expect(skeletons[2]).toMatchObject({ id: "s-out", type: "arrow", x: 350, y: 180, points: [[0, 0], [50, -150]], start: { id: "s" } })
    expect(joins).toEqual([
      { arrow: "s-in", end: "start", target: "a" },
      { arrow: "s-out", end: "end", target: "b" },
    ])
  })

  it("moves down a row while it would sit on something", () => {
    const scene = [box("a", 0, 0), box("c", 180, 0)]
    const { skeletons } = stepSkeletons({ text: "Next", after_id: "a" }, scene, IDS, edgeBetween)
    expect(skeletons[0]).toMatchObject({ x: 180, y: 94 })
  })

  it("goes right of the board when it names no step on it, and joins nothing deleted or gone", () => {
    const scene = [box("a", 0, 0), box("gone", 900, 0, { isDeleted: true })]
    const { skeletons, joins } = stepSkeletons({ text: "Loose", after_id: "gone", before_id: "nowhere" }, scene, IDS, edgeBetween)
    expect(skeletons).toHaveLength(1)
    expect(skeletons[0]).toMatchObject({ x: 220, y: 0 })
    expect(joins).toEqual([])
  })

  // CR-551 F5: an arrow drawn centre to centre runs over the words of both notes it joins.
  it("ends each arrow on the borders of the boxes it joins, within 1 px: between, beside, before and a row down", () => {
    const wide = { width: 240 }
    const cases: { scene: Box[]; step: DraftStep }[] = [
      { scene: [box("a", 0, 0), box("b", 400, 0)], step: { text: "Between", after_id: "a", before_id: "b" } },
      { scene: [box("a", 0, 0, wide), box("b", 280, 0, wide)], step: { text: "Below two wide notes", after_id: "a", before_id: "b" } },
      { scene: [box("a", 0, 0)], step: { text: "After", after_id: "a" } },
      { scene: [box("b", 400, 0)], step: { text: "Before", before_id: "b" } },
      { scene: [box("a", 0, 0), box("c", 180, 0)], step: { text: "A row down", after_id: "a" } },
    ]
    for (const { scene, step } of cases) {
      const { skeletons } = stepSkeletons(step, scene, IDS, edgeBetween)
      const node = skeletons[0] as unknown as Box
      const of = (id?: string) => scene.find((e) => e.id === id) as Box
      expect(skeletons, step.text).toHaveLength(1 + Number(!!step.after_id) + Number(!!step.before_id))
      for (const s of skeletons.slice(1)) {
        const [from, to] = s.id === IDS.into ? [of(step.after_id), node] : [node, of(step.before_id)]
        const [start, end] = ends(s)
        expect(onBorder(start, from), `${step.text}: ${s.id} starts at ${start.x},${start.y}, on its box's border`).toBe(true)
        expect(onBorder(end, to), `${step.text}: ${s.id} ends at ${end.x},${end.y}, on its box's border`).toBe(true)
      }
    }
  })

  it("is drawn in the diagrams' one look", () => {
    expect(nodeSkeleton({ shape: "diamond", label: "?", x: 1, y: 2, w: 3, h: 4 }, "d")).toMatchObject({ backgroundColor: "#ffec99", strokeColor: "#f08c00", roundness: null })
    expect(edgeSkeleton("e")).toEqual({ type: "arrow", id: "e", x: 0, y: 0, strokeColor: "#868e96", strokeWidth: 1.5, roughness: 0 })
  })
})

describe("a kept step from a frame's flow (V-1527)", () => {
  const frame = { id: "f", type: "frame", x: 0, y: 0, width: 600, height: 200 }
  const inFrame = { frameId: "f" } as Partial<Box>
  const scene = [frame, box("a", 40, 40, inFrame), words("a-t", "a"), box("b", 400, 40, inFrame), words("b-t", "b")]

  it("lands inside the frame, which grows down to hold it, and names the frame for its note", () => {
    const { skeletons, frame: into } = stepSkeletons({ text: "Verify email", after_id: "a-t", before_id: "b-t", frame: "f" }, scene, IDS, edgeBetween)
    expect(skeletons[0]).toMatchObject({ id: "s", x: 170, y: 180, width: 200, height: 80 })
    expect(into).toEqual({ id: "f", grown: { width: 600, height: 300 } })
  })

  it("with no step to follow, lands inside the frame's padding, clear of what is there", () => {
    const { skeletons, frame: into } = stepSkeletons({ text: "Pack it", frame: "f" }, scene, IDS, edgeBetween)
    const s = skeletons[0] as unknown as { x: number; y: number }
    expect(s.x).toBeGreaterThanOrEqual(40)
    expect(s.y).toBeGreaterThanOrEqual(40)
    expect(into?.id).toBe("f")
  })

  it("is outside any frame when its flow was not a frame's, or its frame is gone", () => {
    expect(stepSkeletons({ text: "Verify email", after_id: "a-t", before_id: "b-t" }, scene, IDS, edgeBetween).frame).toBeUndefined()
    expect(stepSkeletons({ text: "Verify email", after_id: "a-t", frame: "gone" }, scene, IDS, edgeBetween).frame).toBeUndefined()
  })
})

describe("an arrow's end on an element already on the board", () => {
  it("is bound with the other end's focus and gap, and the element holds the arrow, bumped; nothing else changes", () => {
    const all = [{ id: "a", version: 3, boundElements: [{ id: "t", type: "text" }] }, { id: "z", version: 1 }]
    const made = [{ id: "s-in", version: 1, endBinding: { elementId: "s", focus: 0.2, gap: 6 } }, { id: "s", version: 1 }]
    const joined = joinExisting(all, made, "s-in", "start", "a")
    expect(joined.made[0]).toMatchObject({ startBinding: { elementId: "a", focus: 0.2, gap: 6 }, endBinding: { elementId: "s" } })
    expect(joined.made[1]).toBe(made[1])
    expect(joined.all[0]).toMatchObject({ version: 4, boundElements: [{ id: "t", type: "text" }, { id: "s-in", type: "arrow" }] })
    expect(joined.all[1]).toBe(all[1])
    expect(joinExisting(all, [{ id: "o", version: 1 }], "o", "end", "z").made[0]).toMatchObject({ endBinding: { elementId: "z", focus: 0, gap: 4 } })
  })
})
