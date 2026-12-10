import { describe, expect, it } from "vitest"
import { ROW_EDGE, ROW_GAP, placeBottomRow, type BottomRowIn } from "./bottomRow"

// The board's bottom row on a computer (DB-34's H8 M1): the pill, Excalidraw's
// tool row and its zoom cluster keep ROW_GAP apart at every width, and the
// facilitation bar keeps it from whatever rises into its band. The sizes are
// the board's own at 1280 (h8g): a 550 px tool row, a 103 px pill and a 225 px
// cluster with the map's button, 16 px in from the board's right.

const TOOLS = { width: 550, top: 792, height: 44 }
const PILL = { width: 103, height: 40 }
const BAR = { width: 251, top: 736, height: 44 }
const MAP = { width: 216, height: 150 }

/** The board `width` wide, its cluster `cluster` wide in the corner; the map open when `map`. */
function board(width: number, o: { cluster?: number; map?: boolean; pill?: boolean; bar?: boolean; tools?: number } = {}): BottomRowIn {
  const cw = o.cluster ?? 225
  const cluster = { left: width - 16 - cw, top: 798, width: cw, height: 36 }
  return {
    width,
    height: 852,
    tools: { ...TOOLS, left: (width - (o.tools ?? TOOLS.width)) / 2, width: o.tools ?? TOOLS.width },
    cluster,
    map: o.map ? { left: cluster.left + cw - MAP.width + 2, top: cluster.top - 12 - MAP.height, ...MAP } : null,
    pill: o.pill === false ? null : PILL,
    bar: o.bar === false ? null : BAR,
  }
}

/** The row's left and right ends. */
const ends = (i: BottomRowIn, centre: number) => [centre - i.tools.width / 2, centre + i.tools.width / 2] as const

describe("placeBottomRow", () => {
  it("on a wide board keeps the row on the middle, the pill beside it, the cluster on the row and the bar over it", () => {
    const i = board(1192)
    const r = placeBottomRow(i)
    expect(r.centre).toBe(596)
    expect(r.lift).toBe(0)
    const [left] = ends(i, r.centre)
    expect(r.pill).toEqual({ left: left - ROW_GAP - PILL.width, top: 794, risen: false })
    expect(r.bar).toEqual({ centre: 596, max: 1192 - 2 * ROW_EDGE, lift: 0 })
  })

  it("at 1280 with the sidebar open (1024 wide) moves the row off the middle only as far as the cluster needs", () => {
    const i = board(1024)
    const r = placeBottomRow(i)
    expect(r.lift).toBe(0)
    const [left, right] = ends(i, r.centre)
    // It was on the middle (512), and its end ran under the cluster's start.
    expect(r.centre).toBeLessThan(512)
    expect(i.cluster!.left - right).toBe(ROW_GAP)
    expect(left - (r.pill!.left + PILL.width)).toBe(ROW_GAP)
    // The bar stays on the row's middle: the cluster isn't in its band.
    expect(r.bar!.centre).toBe(r.centre)
  })

  it("at 1024 with the sidebar open (768 wide) raises the cluster over the row's end, and the bar keeps clear of it", () => {
    const i = board(768)
    const r = placeBottomRow(i)
    // The pill, the row and the cluster need 12 + 103 + 8 + 550 + 8 + 225 + 16: more than 768.
    expect(r.lift).toBeGreaterThan(0)
    // Risen, the cluster shared the bar's bottom line, the upper tier's one bottom (DB-35), 12 px over the row. With a
    // bar it now stands over the bar's band, GAP above the bar (miro-01, MAIN's Option A, 3 Dec): the bar keeps the row.
    expect(i.cluster!.top + i.cluster!.height - r.lift).toBe(BAR.top - ROW_GAP)
    // The row keeps the pill beside it, the pill at the board's edge, and the row inside the board.
    expect(r.pill).toEqual({ left: ROW_EDGE, top: 794, risen: false })
    const [left, right] = ends(i, r.centre)
    expect(left - (ROW_EDGE + PILL.width)).toBe(ROW_GAP)
    expect(right).toBeLessThanOrEqual(768 - ROW_EDGE)
    // The risen cluster keeps clear of the bar: it shared the bar's band and the bar ended 8 px or more before it; now
    // it stands over the band, so the bar keeps the board's whole width and the row's middle.
    expect(r.bar!.centre).toBe(r.centre)
    expect(r.bar!.max).toBe(768 - 2 * ROW_EDGE)
  })

  it("keeps the bar clear of the open map too, risen with its cluster", () => {
    const i = board(768, { map: true })
    const r = placeBottomRow(i)
    const map = i.map!
    // The open map rises with its cluster, over the bar's band: the bar ended before them, now they stand above it.
    expect(i.cluster!.top + i.cluster!.height - r.lift).toBeLessThanOrEqual(BAR.top - ROW_GAP)
    expect(map.top + map.height - r.lift).toBeLessThanOrEqual(BAR.top - ROW_GAP)
    expect(r.bar!.max).toBe(768 - 2 * ROW_EDGE)
    expect(r.bar!.centre).toBe(r.centre)
    // A bar as wide as the board narrowed to the room left of them; now it keeps the board's whole width.
    const wide = placeBottomRow({ ...i, bar: { ...BAR, width: 900 } })
    expect(wide.bar!.max).toBe(768 - 2 * ROW_EDGE)
    expect(wide.bar!.centre - wide.bar!.max / 2).toBeGreaterThanOrEqual(ROW_EDGE)
  })

  it("on a wide board leaves the bar on the row's middle with the map open: the map is beside it, not in its way", () => {
    const i = board(1192, { map: true })
    expect(placeBottomRow(i).bar!.centre).toBe(596)
  })

  it("narrower still, raises the pill over the row's other end, and the bar keeps clear of both", () => {
    const i = board(600)
    const r = placeBottomRow(i)
    expect(r.lift).toBeGreaterThan(0)
    const [left, right] = ends(i, r.centre)
    expect(left).toBeGreaterThanOrEqual(ROW_EDGE)
    expect(right).toBeLessThanOrEqual(600 - ROW_EDGE)
    // Risen, the pill shares the upper tier's bottom line too: the bar's.
    expect(r.pill).toEqual({ left: Math.round(left), top: BAR.top + BAR.height - PILL.height, risen: true })
    const bar = r.bar!
    const w = Math.min(BAR.width, bar.max)
    expect(bar.centre - w / 2).toBeGreaterThanOrEqual(r.pill!.left + PILL.width + ROW_GAP)
    // The bar ended 8 px before the risen cluster; now the cluster stands over the bar's band, and the bar's room is
    // from the risen pill to the board's edge.
    expect(i.cluster!.top + i.cluster!.height - r.lift).toBe(BAR.top - ROW_GAP)
    expect(bar.max).toBe(600 - ROW_EDGE - (r.pill!.left + PILL.width + ROW_GAP))
    expect(bar.centre + w / 2).toBeLessThanOrEqual(600 - ROW_EDGE)
    // The bar keeps its whole width and the row's middle.
    expect(w).toBe(BAR.width)
    expect(bar.centre).toBe(r.centre)
  })

  it("lays out a viewer's row (no pill, no bar) by the same rules: the middle, off it for the cluster, the cluster risen", () => {
    expect(placeBottomRow(board(1192, { pill: false, bar: false }))).toEqual({ centre: 596, lift: 0, pill: null, bar: null })
    const level = placeBottomRow(board(1024, { pill: false, bar: false }))
    expect(level).toEqual({ centre: 500, lift: 0, pill: null, bar: null })
    expect(1024 - 16 - 225 - (level.centre + 275)).toBe(ROW_GAP)
    const narrow = placeBottomRow(board(768, { pill: false, bar: false, cluster: 195 }))
    expect(narrow.centre).toBe(384)
    expect(narrow.lift).toBeGreaterThan(0)
    // With no bar, the risen cluster's bottom is 8 px over the row.
    expect(798 + 36 - narrow.lift).toBe(TOOLS.top - ROW_GAP)
  })

  it("never rounds a gap below 8 px: a row of a fractional width keeps its ends whole pixels or more away", () => {
    const i = board(1024, { tools: 549.6 })
    const r = placeBottomRow(i)
    const [left, right] = ends(i, r.centre)
    expect(i.cluster!.left - right).toBeGreaterThanOrEqual(ROW_GAP)
    expect(left - (r.pill!.left + PILL.width)).toBeGreaterThanOrEqual(ROW_GAP)
  })

  // miro-01 2 and 3: the cluster gains Fit board and Fit selection (two 32 px keys), and Back after a jump (about 72 px
  // with its word). Every gap holds at every width Excalidraw draws the cluster at (730 up; 640 with the sidebar's room).
  it("keeps every gap at every width with the fit keys and Back in the cluster", () => {
    for (const cw of [225 + 64, 225 + 64 + 72]) {
      for (let width = 640; width <= 1920; width += 8) {
        const i = board(width, { cluster: cw })
        const r = placeBottomRow(i)
        const [left, right] = ends(i, r.centre)
        const at = `cluster ${cw} at ${width}`
        expect(right, at).toBeLessThanOrEqual(width - ROW_EDGE)
        // Risen with a bar, the cluster stands GAP over the bar's band (it shared the bar's bottom line before Option A).
        if (r.lift === 0) expect(i.cluster!.left - right, at).toBeGreaterThanOrEqual(ROW_GAP)
        else expect(i.cluster!.top + i.cluster!.height - r.lift, at).toBe(BAR.top - ROW_GAP)
        if (r.pill && !r.pill.risen) {
          expect(r.pill.left, at).toBeGreaterThanOrEqual(ROW_EDGE)
          expect(left - (r.pill.left + PILL.width), at).toBeGreaterThanOrEqual(ROW_GAP)
        }
        // The bar ended GAP before the risen cluster; over its band, the cluster leaves it the board's edge.
        if (r.bar && r.lift > 0) {
          expect(r.bar.centre + Math.min(BAR.width, r.bar.max) / 2, at).toBeLessThanOrEqual(width - ROW_EDGE + 0.5)
          // The bar keeps its whole width and the row's middle.
          expect(r.bar.max, at).toBeGreaterThanOrEqual(BAR.width)
          expect(r.bar.centre, at).toBe(r.centre)
        }
        if (r.bar) expect(r.bar.max, at).toBeGreaterThan(0)
      }
    }
  })

  // miro-01, MAIN's Option A (3 Dec): at 1280 with the sidebar (a 1024 px board), the fit keys widen the cluster past
  // the row's room, so it rises. A presenting bar (913 px) narrowed to the room left of the risen cluster and scrolled;
  // the cluster now stands over the bar's band, the open map with it, and the bar keeps its whole width and the middle.
  it("at 1024 with a 913 px bar and the fit keys in the cluster, the bar keeps its whole width and the middle; the cluster stands over it", () => {
    // The tool row as drawn at 1280 with the sidebar (about 590 px: m01's e2e), and the cluster with the fit keys.
    const i = { ...board(1024, { cluster: 225 + 64, tools: 590, map: true }), bar: { ...BAR, width: 913 } }
    const r = placeBottomRow(i)
    expect(r.lift).toBeGreaterThan(0)
    expect(i.cluster!.top + i.cluster!.height - r.lift).toBe(BAR.top - ROW_GAP)
    expect(i.map!.top + i.map!.height - r.lift).toBeLessThanOrEqual(BAR.top - ROW_GAP)
    const bar = r.bar!
    expect(bar.max).toBe(1024 - 2 * ROW_EDGE)
    expect(bar.max).toBeGreaterThanOrEqual(913)
    expect(bar.centre).toBe(r.centre)
    expect(bar.centre - 913 / 2).toBeGreaterThanOrEqual(ROW_EDGE)
    expect(bar.centre + 913 / 2).toBeLessThanOrEqual(1024 - ROW_EDGE)
  })

  // miro-01 condition (1): Back to where you were comes after a jump, at the cluster's start. The layout counts its
  // room before it comes (the cluster's `room`), so its coming moves nothing: not the row, the cluster's rise, the
  // pill, nor the bar. At 1024 one row fits with the fit keys (289 px) and not with Back too (361 px).
  it("counts Back's room before it comes: the row, the cluster's rise, the pill and the bar are where Back puts them", () => {
    const BACK = 72
    const counted = (width: number) => {
      const i = board(width, { cluster: 225 + 64, map: true })
      return { ...i, cluster: { ...i.cluster!, room: BACK } }
    }
    // Shown, Back widens the cluster at its start: its end, and the map over it, stay where they were.
    const shown = (width: number) => board(width, { cluster: 225 + 64 + BACK, map: true })
    expect(placeBottomRow(board(1024, { cluster: 225 + 64, map: true })).lift).toBe(0)
    expect(placeBottomRow(shown(1024)).lift).toBeGreaterThan(0)
    expect(placeBottomRow(counted(1024))).toEqual(placeBottomRow(shown(1024)))
    for (let width = 640; width <= 1920; width += 8) expect(placeBottomRow(counted(width)), `at ${width}`).toEqual(placeBottomRow(shown(width)))
  })

  // Excalidraw switches to its MobileMenu on its own box (under 730 px wide, or under 500 tall and 1000 wide) while
  // the app keeps its computer chrome from 640 px: its tool row is then at the board's top, with no zoom cluster
  // (CR-85, H8 M1: the pill was never placed there, so it stayed hidden). The same rule places it.
  describe("with no zoom cluster (Excalidraw's MobileMenu)", () => {
    const top = (width: number, left: number, o: { bar?: boolean; height?: number; rowTop?: number } = {}): BottomRowIn => ({
      width,
      height: o.height ?? 812,
      tools: { left, top: o.rowTop ?? 64, width: 360, height: 44 },
      cluster: null,
      map: null,
      pill: PILL,
      bar: o.bar === false ? null : { ...BAR, top: (o.height ?? 812) - 72 - BAR.height },
    })

    it("keeps the row where Excalidraw draws it, and the pill beside its start", () => {
      const r = placeBottomRow(top(704, 172))
      expect(r.centre).toBe(352)
      expect(r.lift).toBe(0)
      expect(r.pill).toEqual({ left: 172 - ROW_GAP - PILL.width, top: 66, risen: false })
      // The bar, far below the row, stays on the row's middle.
      expect(r.bar!.centre).toBe(352)
    })

    it("with no room beside the row's start, puts the pill under it, never above a row at the board's top", () => {
      const r = placeBottomRow(top(444, 42))
      expect(r.pill).toEqual({ left: 42, top: 64 + 44 + ROW_GAP, risen: true })
    })

    it("with a row at the board's foot (a board under 500 px tall), puts the pill over it", () => {
      const r = placeBottomRow(top(900, 42, { height: 480, rowTop: 420, bar: false }))
      expect(r.pill).toEqual({ left: 42, top: 420 - ROW_GAP - PILL.height, risen: true })
    })

    it("raises the bar to stand 8 px over Excalidraw's phone footer, which is taller than the computer's row", () => {
      // The bar rests 72 px over the board's foot (812 - 72 = 740), the footer's island tops out 74 px over it (738).
      const r = placeBottomRow({ ...top(704, 172), foot: { top: 738 } })
      expect(r.bar!.lift).toBe(740 + ROW_GAP - 738)
      // Where it already stands clear, it stays.
      expect(placeBottomRow({ ...top(704, 172), foot: { top: 760 } }).bar!.lift).toBe(0)
      expect(placeBottomRow(top(704, 172)).bar!.lift).toBe(0)
    })

    it("never puts the pill off the board's edge", () => {
      const r = placeBottomRow(top(300, 4))
      expect(r.pill!.left).toBeGreaterThanOrEqual(ROW_EDGE)
      expect(r.pill!.left + PILL.width).toBeLessThanOrEqual(300 - ROW_EDGE)
    })
  })
})
