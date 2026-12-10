/**
 * The one place a board's camera moves (miro-01 items 2 and 3). A jump (a press on the map, Find, Frames, Fit board,
 * Ask AI's cite, someone's Jump to, following's start...) remembers where the camera was first, so "Back to where you
 * were" can return there; Back walks those places, newest first, BACK_STEPS deep. A move that isn't a jump says so by
 * its name (moveCamera, moveToContent): the camera put back as a board opens, a follow's or a slide's next frame, a
 * drag on the map after its press. A person's own pan, wheel or pinch is Excalidraw's and passes nothing here.
 * components/board/boardCameraGuard.test.ts fails a camera written anywhere else.
 *
 * This screen's only: nothing is written to the board or the server, and lib/board/camera's kept camera still follows
 * the camera wherever it goes. The rules are pure; the store holds one list per Excalidraw API (a member's board, a
 * guest's, a call's stage each have their own).
 *
 * A leaf: its ~20 importers sit in many chunk groups, and whatever it imported would join them all. Fit board and Fit
 * selection, which read the bars' geometry, are lib/board/cameraFit's, for the camera keys only.
 */
import * as React from "react"
import { prefersReducedMotion } from "@/lib/reducedMotion"

/** A camera: Excalidraw's scroll and zoom. */
export interface Camera {
  scrollX: number
  scrollY: number
  zoom: number
}
/** A camera as Excalidraw's appState writes it (centreOn's, followScene's: the zoom left out stays). */
export type CameraPatch = { scrollX?: number; scrollY?: number; zoom?: { value: number } }

/** How many places Back remembers. */
export const BACK_STEPS = 10

export type CameraState = { scrollX: number; scrollY: number; zoom: { value: number } }
/** What remembering reads of Excalidraw's API. */
type Seen = { getAppState(): CameraState }
/** What a move to a camera writes. */
type Writes = { updateScene(scene: never): void }
/** What a move to content asks of Excalidraw. */
export type Scrolls = { scrollToContent(target: never, opts?: never): void }
/** Excalidraw's scrollToContent options, as the board passes them. */
export type ContentOpts = Record<string, unknown> & { animate?: boolean }

// ---- the rules (pure) ----

export const cameraOf = (s: CameraState): Camera => ({ scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value })

/** The same place on the screen: within half a pixel at that zoom, and a thousandth of zoom. */
export function sameCamera(a: Camera, b: Camera): boolean {
  return Math.abs(a.zoom - b.zoom) < 0.001 && Math.abs(a.scrollX - b.scrollX) * a.zoom < 0.5 && Math.abs(a.scrollY - b.scrollY) * a.zoom < 0.5
}

/** `stack` with `at` on top: never a repeat of the top, the newest `cap` kept. */
export function pushCamera(stack: readonly Camera[], at: Camera, cap = BACK_STEPS): Camera[] {
  const top = stack[stack.length - 1]
  if (top && sameCamera(top, at)) return [...stack]
  return [...stack, at].slice(-cap)
}

/** Where Back goes from `now`: the newest place that isn't where the camera is, and what's left under it. */
export function stepBack(stack: readonly Camera[], now: Camera): { to: Camera | null; stack: Camera[] } {
  const rest = [...stack]
  while (rest.length > 0) {
    const to = rest.pop()!
    if (!sameCamera(to, now)) return { to, stack: rest }
  }
  return { to: null, stack: rest }
}


// ---- the store: one list per board's API ----

const stacks = new WeakMap<object, readonly Camera[]>()
const heard = new WeakMap<object, Set<() => void>>()
const NONE: readonly Camera[] = []

/** The places Back would go, oldest first. */
export const backSteps = (api: object): readonly Camera[] => stacks.get(api) ?? NONE

function setSteps(api: object, next: readonly Camera[]) {
  if (next.length === backSteps(api).length && next.every((c, i) => c === backSteps(api)[i])) return
  stacks.set(api, next)
  heard.get(api)?.forEach((f) => f())
}

/** Hears each change to `api`'s places; returns the stop. */
export function subscribeBack(api: object, f: () => void): () => void {
  const set = heard.get(api) ?? new Set()
  heard.set(api, set)
  set.add(f)
  return () => void set.delete(f)
}

// ---- moves ----

/** Remembers where the camera is, for Back; returns it. A follow and a presentation call it once, as they start. */
export function rememberCamera(api: Seen): Camera {
  const now = cameraOf(api.getAppState())
  setSteps(api, pushCamera(backSteps(api), now))
  return now
}

/** Excalidraw's glide, unless the person asks for less motion. */
const motion = (opts: ContentOpts): ContentOpts => (opts.animate && prefersReducedMotion() ? { ...opts, animate: false } : opts)

/** A move that isn't a jump to `targets` (Excalidraw's scrollToContent): nothing is remembered, and its glide is the
 *  caller's (a slide's or a follow's own reduced-motion choice). */
export function moveToContent(api: Scrolls, targets: unknown, opts: ContentOpts = {}): void {
  api.scrollToContent(targets as never, opts as never)
}

/** A move that isn't a jump to the camera `to`: nothing is remembered. */
export function moveCamera(api: Writes, to: CameraPatch): void {
  api.updateScene({ appState: to } as never)
}

/** A jump to `targets`: remembered, then moved. */
export function jumpToContent(api: Seen & Scrolls, targets: unknown, opts: ContentOpts = {}): void {
  rememberCamera(api)
  moveToContent(api, targets, motion(opts))
}

/** A jump to the camera `to`: remembered, then moved. */
export function jumpToCamera(api: Seen & Writes, to: CameraPatch): void {
  rememberCamera(api)
  moveCamera(api, to)
}

/**
 * Back to the camera `at` that a presentation remembered as it began (End slides from a slide): a move, and that step
 * is used up while it's still Back's newest, so Back isn't left showing with nowhere to go (CODE-REVIEWER-833, FIX 2).
 * A jump made since (Go to canvas, then a press on the map) keeps its own step: Back goes there after.
 */
export function returnToCamera(api: Seen & Writes, at: Camera): void {
  moveCamera(api, { scrollX: at.scrollX, scrollY: at.scrollY, zoom: { value: at.zoom } })
  const steps = backSteps(api)
  const top = steps[steps.length - 1]
  if (top && sameCamera(top, at)) setSteps(api, steps.slice(0, -1))
}

/** Back to where the camera was before the last jump; false with nowhere to go. Back itself is no jump. */
export function cameraBack(api: Seen & Writes): boolean {
  const { to, stack } = stepBack(backSteps(api), cameraOf(api.getAppState()))
  setSteps(api, stack)
  if (!to) return false
  moveCamera(api, { scrollX: to.scrollX, scrollY: to.scrollY, zoom: { value: to.zoom } })
  return true
}


// ---- the hook ----

const never = () => () => {}

/** Whether Back has somewhere to go, kept current, and Back itself. */
export function useCameraBack(api: (Seen & Writes) | null): { canGoBack: boolean; back: () => void } {
  const subscribe = React.useCallback((f: () => void) => (api ? subscribeBack(api, f) : never()), [api])
  const canGoBack = React.useSyncExternalStore(subscribe, () => !!api && backSteps(api).length > 0, () => false)
  const back = React.useCallback(() => void (api && cameraBack(api)), [api])
  return { canGoBack, back }
}
