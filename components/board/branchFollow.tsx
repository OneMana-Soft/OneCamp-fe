"use client"

// V-1207 fix 2: the follow (./foldFollow useBranchFollow) as a piece of its own, for an editor surface that holds the
// canvas itself. The call's stage (components/livekit/CallBoardStage) draws it through lib/lazy/lazyPart, only for a
// member who may draw and only once the canvas has handed its API over, so the stage holds none of the drawing's mind
// map code (lib/board/mindMapTree) and the drawing is cut once under it too (V-1167, ./boardPiecesChunk.test.ts).
// Only ever loaded lazily: a lazy module has one way in (lib/lazy/lazyStaticGuard.test.ts).
import type * as Y from "yjs"
import { useBranchFollow, type SceneWatch } from "@/components/board/foldFollow"

/** Hears the board for a deleted folded node's branch while drawn; drawn only where its reader may draw. */
export default function BranchFollow({ api, doc }: { api: SceneWatch | null; doc: Y.Doc }): null {
  useBranchFollow(api, true, doc)
  return null
}
