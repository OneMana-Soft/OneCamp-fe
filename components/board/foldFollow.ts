// V-1207: a folded mind map node's hidden branch follows Excalidraw's own delete of the node (lib/board/mindMapFollow).
// Heard on a member's editor surface only (MAIN, 19 Nov): the board page's (./boardWorkbench) and a call's stage
// (components/livekit/CallBoardStage), with edit rights. A guest's tab, an edit link's or a call guest's included, never
// writes it: the scene's one rule (lib/board/mindMapTree foldedAway) draws the marks for every reader.
import * as React from "react"
import type * as Y from "yjs"
import { hidesBranch } from "@/lib/board/mindMapTree"

type Seen = { isDeleted?: boolean; customData?: Record<string, unknown> | null }
/** As much of Excalidraw's API as a scene watch reads. */
export interface SceneWatch {
  getSceneElementsIncludingDeleted(): readonly unknown[]
  onChange(f: (elements: readonly unknown[]) => void): () => void
}

/** Whether any element on Excalidraw's scene, deleted ones included, passes `test`, as the scene changes. */
export function useSceneAny(api: SceneWatch | null, test: (el: Seen) => boolean): boolean {
  const [any, setAny] = React.useState(false)
  React.useEffect(() => {
    if (!api) return
    let last: readonly unknown[] | null = null
    const read = (elements: readonly unknown[]) => {
      if (elements === last) return
      last = elements
      setAny((elements as Seen[]).some(test))
    }
    read(api.getSceneElementsIncludingDeleted())
    return api.onChange(read)
  }, [api, test])
  return any
}

type Follow = (doc: Y.Doc) => () => void
// The watcher's own small chunk (lib/board/mindMapFollow and its leaves: binding, mindMapTree), the same one for the
// member canvas and the call stage. Never the bar's chunk: a second ~44 KB gz copy of it for the call (V-1207 fix 1).
const loadFollow = () => import("@/lib/board/mindMapFollow").then((m) => m.followFolds as Follow)

/**
 * Hears the board's document for the marks (lib/board/mindMapFollow followFolds) from the first `seen` until the
 * board or its edit rights go, so an undo after the last fold went still finds its marks dropped. A board that never
 * folds loads nothing for it; a tab without edit rights never hears it. A chunk that fails to load leaves it to the
 * next start.
 */
export function useFoldFollow(seen: boolean, editable: boolean, doc: Y.Doc | undefined, load: () => Promise<Follow> = loadFollow): void {
  const live = React.useRef<{ stop?: () => void } | null>(null)
  React.useEffect(() => {
    if (!seen || !editable || !doc || live.current) return
    const held: { stop?: () => void } = {}
    live.current = held
    load().then(
      (follow) => {
        if (live.current === held) held.stop = follow(doc)
      },
      () => {
        if (live.current === held) live.current = null
      },
    )
  }, [seen, editable, doc, load])
  React.useEffect(
    () => () => {
      live.current?.stop?.()
      live.current = null
    },
    [editable, doc],
  )
}

/** A member's editor surface: hears the board once a folded node, a deleted one too, or a node marked under one is on it. */
export function useBranchFollow(api: SceneWatch | null, editable: boolean, doc: Y.Doc | undefined, load?: () => Promise<Follow>): void {
  useFoldFollow(useSceneAny(api, hidesBranch), editable, doc, load)
}
