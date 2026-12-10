// The board as it may leave this tab (miro-25). Every path but the frame's own sync that sends a board's words
// anywhere (AI's clustering, a saved template, Make tasks) reads the scene here, never raw: while private mode
// runs, each note its author holds goes veiled (privateNotesHost's `outward`), and while a round runs and that
// code is still coming, nothing goes. Its callers load it as they send, so it is never on a board's first load
// (lib/board/sceneOut.test.ts guards every board file that reads the scene and sends).

import { privateViews } from "@/lib/board/privateMode"

type SceneReader = { getSceneElements(): readonly unknown[] }
type Outward = { outward<T>(scene: readonly T[]): T[] }

/** The scene as it may leave this tab now; null while a round runs and private mode's code is still coming. */
export function outwardNow<T>(api: SceneReader): T[] | null {
  const view = privateViews.get(api)
  if (view?.holds()) return null
  const scene = api.getSceneElements() as readonly T[]
  const handle = view?.handle.current as Outward | null | undefined
  return handle ? handle.outward(scene) : [...scene]
}

/** outwardNow, once private mode's code is in: it waits up to `waitMs`, then throws, and nothing is sent. */
export async function outwardScene<T>(api: SceneReader, waitMs = 10_000): Promise<T[]> {
  for (const start = Date.now(); ; ) {
    const scene = outwardNow<T>(api)
    if (scene) return scene
    if (Date.now() - start >= waitMs) throw new Error("Private mode's code didn't come, so the board stays in this tab")
    await new Promise((r) => setTimeout(r, 100))
  }
}

type Words = {
  id: string
  type: string
  text?: string
  isDeleted?: boolean
  containerId?: string | null
  frameId?: string | null
  startBinding?: { elementId: string } | null
  endBinding?: { elementId: string } | null
}

/** What a read takes: the elements whose own id, whose container's or whose frame's is in it (a selection, a frame's id). */
export type Scope = ReadonlySet<string>

/** A flow as it may leave this tab: its texts' words and the arrows between them, by the texts' ids. */
export type Flow = { items: { id: string; text: string }[]; links: { from: string; to: string }[] }

/**
 * Each text's words, once, up to `max`, and the arrows joining two of them (bound at both ends to a text or to the
 * note that holds it), from a scene as it may leave this tab; with `scope`, only what is in it (a note's words come
 * with their note, a frame's children with their frame). A veiled note's words are blank, so neither it nor an
 * arrow to it is ever read.
 */
export function flowOf(scene: readonly Words[], max: number, scope?: Scope): Flow {
  const byId = new Map(scene.map((e) => [e.id, e]))
  const inScope = (e: Words): boolean => {
    if (!scope || scope.has(e.id) || (e.frameId && scope.has(e.frameId))) return true
    const holder = e.containerId ? byId.get(e.containerId) : undefined
    return !!holder && (scope.has(holder.id) || (!!holder.frameId && scope.has(holder.frameId)))
  }
  const items: Flow["items"] = []
  const itemOf = new Map<string, string>() // a text's id, or its note's, to the text's
  for (const e of scene) {
    if (e.isDeleted || e.type !== "text") continue
    const text = (e.text || "").trim()
    if (!text || itemOf.has(e.id) || !inScope(e)) continue
    itemOf.set(e.id, e.id)
    if (e.containerId) itemOf.set(e.containerId, e.id)
    items.push({ id: e.id, text })
    if (items.length >= max) break
  }
  const links: Flow["links"] = []
  const seen = new Set<string>()
  for (const e of scene) {
    if (e.isDeleted || e.type !== "arrow") continue
    const from = e.startBinding && itemOf.get(e.startBinding.elementId)
    const to = e.endBinding && itemOf.get(e.endBinding.elementId)
    if (!from || !to || from === to || seen.has(`${from}>${to}`)) continue
    seen.add(`${from}>${to}`)
    links.push({ from, to })
  }
  return { items, links }
}

/** Each text's words, once, up to `max`, as they may leave this tab: a note's are its bound text. AI's clustering and asking. */
export async function outwardTexts(api: SceneReader, max: number, scope?: Scope): Promise<{ id: string; text: string }[]> {
  return flowOf(await outwardScene<Words>(api), max, scope).items
}

/** flowOf the scene as it may leave this tab: what Ask AI's "What's missing?" sends. */
export async function outwardFlow(api: SceneReader, max: number, scope?: Scope): Promise<Flow> {
  return flowOf(await outwardScene<Words>(api), max, scope)
}
