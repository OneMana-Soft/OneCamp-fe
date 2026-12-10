/**
 * The room a board's canvas leaves clear of what's drawn over it: Excalidraw's parts and the board's own bars, read
 * from the page (V-1525: Ask AI's cite press and Find's sheet read it without presentFrame's slides).
 */
import { CONTAINER, PHONE_FOOTER, TOOL_ROW, ZOOM_CLUSTER } from "@/components/board/excalidrawPart"

/** Room to keep clear at each edge of a board's canvas, in CSS px from that edge (Excalidraw's canvasOffsets). */
export interface CanvasInsets {
  top: number
  right: number
  bottom: number
  left: number
}

/**
 * What's drawn over the canvas inside `host`, at its top and at its foot:
 * Excalidraw's tool row, its phone footer and its zoom cluster (the one
 * registry, ./excalidrawPart), and whatever `over` matches (a caller's own
 * bar on the board), each taken off the edge it sits nearer. Measured from
 * the canvas, which needn't start at the top of `host`. A part that isn't
 * drawn takes nothing, and one outside the canvas (a phone's row of pills
 * above it) reaches no further than its edge, so it takes nothing either.
 * At the sides only what `beside` matches is taken (a panel open over the
 * canvas, as a board's side panels on a computer), off the side it sits
 * nearer; elsewhere a slide keeps its own margin there.
 */
export function canvasInsets(host: Element | null | undefined, over?: string, beside?: string): CanvasInsets {
  const insets = { top: 0, right: 0, bottom: 0, left: 0 }
  const canvas = host?.querySelector(CONTAINER)?.getBoundingClientRect()
  if (!host || !canvas || canvas.height === 0) return insets
  const drawn = (selector: string) => Array.from(host.querySelectorAll(selector), (part) => part.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
  for (const r of drawn([TOOL_ROW, PHONE_FOOTER, ZOOM_CLUSTER, over].filter(Boolean).join(", "))) {
    if (r.top + r.height / 2 < canvas.top + canvas.height / 2) insets.top = Math.max(insets.top, r.bottom - canvas.top)
    else insets.bottom = Math.max(insets.bottom, canvas.bottom - r.top)
  }
  for (const r of beside ? drawn(beside) : []) {
    if (r.left + r.width / 2 > canvas.left + canvas.width / 2) insets.right = Math.max(insets.right, canvas.right - r.left)
    else insets.left = Math.max(insets.left, r.right - canvas.left)
  }
  return insets
}

/** A board's screen, a member's or a share link's guest's: a slide's room on it is measured in it. */
export const BOARD_SCREEN = "[data-board-page], [data-guest-board]"
/**
 * What a board draws over its canvas at its top and its foot, besides Excalidraw's parts: a computer's top row of
 * clusters (a viewer has no tool row there), the facilitation bar, and the slides' bar or a follower's chip.
 */
export const BOARD_BARS = "[data-board-top], [data-facilitation], [data-board-slides]"
/** A board's side panel open over its canvas on a computer (the outline, Frames, Find): a slide or a fit moves beside it. */
export const BOARD_SIDES = "[data-board-side]"
/**
 * Where what's drawn over a board's canvas at its top ends, on the page (canvasInsets' top, with BOARD_BARS): on a
 * phone the board's cluster, since its tool row went to the foot (design-22 4). A phone's Find opens the board under
 * it (V-1110). Undefined without a board's canvas.
 */
export function boardTopFoot(): number | undefined {
  const canvas = document.querySelector(CONTAINER)
  const host = canvas?.closest(BOARD_SCREEN)
  if (!canvas || !host) return undefined
  return canvas.getBoundingClientRect().top + canvasInsets(host, BOARD_BARS).top
}
