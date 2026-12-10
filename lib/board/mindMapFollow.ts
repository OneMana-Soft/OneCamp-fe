// A folded mind map node's branch follows the node (V-1207), loaded with the mind map's bar (components/board/
// mindMapBar) on a member's editor tab (components/board/foldFollow). Excalidraw's own delete (its menu Delete, select
// all + Delete) takes what is drawn, and a fold keeps its branch out of the drawing (./layers splitHidden), so the
// branch stays alive under a deleted node. Nothing here deletes it: its nodes carry the deleted node's id (./mindMapTree
// HIDDEN), and the scene's one rule (foldedAway) hides them while that node is absent or deleted, so the service's
// tombstone prune of the node (collaboration-service storeBoard.js persistBoard) never takes the branch, and whatever
// brings the node back (an undo, even after the prune; a teammate's write that wins) brings the branch with it. The
// keys' and the bar's Delete branch (deleteBranch) take a branch whole themselves.
import type * as Y from "yjs"
import { bumped, type BoardElement } from "./binding"
import { HIDDEN, below, hiddenBy, mindTag } from "./mindMapTree"

/** The marks' writes: this tab's canvas follows them as it follows a teammate's (./binding followShared), outside undo. */
export const FOLLOW_ORIGIN = "mind-map-follow"

type El = BoardElement & { containerId?: string | null; customData?: Record<string, unknown> | null }

const unmarked = (el: El) => {
  const rest = { ...(el.customData ?? {}) }
  delete rest[HIDDEN]
  return rest
}

/**
 * The marks to write for the map nodes `ids` as each now stands, as copies. One deleted and folded marks every live
 * node its fold hides (a nested fold's too) that has no mark yet: a node another deleted node marked keeps that mark,
 * the node still hiding it. One live, or deleted open, drops its id from every node marked with it: a mark holds only
 * under a deleted folded node, so an open node's delete leaves its children drawn. Words and connectors carry no mark
 * (they go with their node: ./mindMapTree withAttached), and nothing is ever deleted or brought back. Idempotent.
 */
export function followFold<T extends El>(elements: readonly T[], ids: Iterable<string>): T[] {
  const byId = new Map(elements.map((el) => [el.id, el]))
  const back = new Set<string>()
  const out: T[] = []
  for (const id of ids) {
    const node = byId.get(id)
    const tag = node && mindTag(node)
    if (!tag || tag.child) continue
    if (!node.isDeleted || !tag.folded) back.add(id)
    else
      for (const hid of below(elements, (p) => p === id)) {
        const el = byId.get(hid)!
        if (!el.isDeleted && hiddenBy(el) === undefined) out.push(bumped<El>(el, { customData: { ...(el.customData ?? {}), [HIDDEN]: id } }) as T)
      }
  }
  if (back.size)
    for (const el of elements) {
      const by = hiddenBy(el)
      if (by !== undefined && back.has(by)) out.push(bumped<El>(el, { customData: unmarked(el) }) as T)
    }
  return out
}

/**
 * Keeps the marks true to the board's document, for a change heard from anyone (this tab's delete, undo or redo; a
 * teammate's; an offline replay; the service's re-sync), never its own: a map node whose deletion flipped, or that
 * came in live (an undo after the prune adds it back), and the node a heard mark names (one written from an older
 * state). Once at start too: a board opened holding a deleted folded node gets its branch marked, a live node's marks
 * go. Each write is a change of its own, after the heard one is done. A drag or words typed cost a look at the keys
 * they changed. Returns stop.
 */
export function followFolds(doc: Y.Doc): () => void {
  const elements = doc.getMap<El>("elements")
  let stopped = false
  const follow = (ids: Iterable<string>) => {
    if (stopped) return
    const copies = followFold([...elements.values()], ids)
    if (copies.length) doc.transact(() => copies.forEach((el) => elements.set(el.id, el)), FOLLOW_ORIGIN)
  }
  const heard = (event: Y.YMapEvent<El>) => {
    if (event.transaction.origin === FOLLOW_ORIGIN) return
    const ids = new Set<string>()
    event.changes.keys.forEach((change, id) => {
      const now = elements.get(id)
      const tag = now && mindTag(now)
      if (!tag || tag.child) return
      if (change.action === "add" ? !now.isDeleted : !!(change.oldValue as El | undefined)?.isDeleted !== !!now.isDeleted) ids.add(id)
      const by = hiddenBy(now)
      if (by !== undefined) ids.add(by)
    })
    if (ids.size) queueMicrotask(() => follow(ids))
  }
  elements.observe(heard)
  follow(elements.keys())
  return () => {
    stopped = true
    elements.unobserve(heard)
  }
}
