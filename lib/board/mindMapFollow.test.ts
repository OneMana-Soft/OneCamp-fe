import { describe, expect, it } from "vitest"
import * as Y from "yjs"
import { LOCAL_ORIGIN } from "./binding"
import { FOLLOW_ORIGIN, followFolds } from "./mindMapFollow"
import { foldedAway } from "./mindMapTree"

// V-1207: a folded node's hidden branch follows Excalidraw's own delete of the node (its menu, select all) and comes
// back with it. Nothing is ever deleted: the branch's nodes carry the deleted node's id (customData.mindHidden), and
// the scene's one rule (./mindMapTree foldedAway) keeps them out of the drawing while that node is absent or deleted.
// An editor's tab writes the marks for a change heard from anyone, so the service's tombstone prune
// (collaboration-service storeBoard.js persistBoard) can never take a branch.

const HIDDEN = "mindHidden"
const PRUNE_AGE_MS = 10 * 60 * 1000
type Rec = { id: string; version: number; versionNonce: number; updated?: number; isDeleted?: boolean; x?: number; containerId?: string; customData?: Record<string, unknown> }
const node = (id: string, parent: string | null, folded = false): Rec => ({ id, version: 1, versionNonce: 1, customData: { mindMap: { map: "m", parent, ...(folded ? { folded } : {}) } } })
const words = (id: string, of: string): Rec => ({ id, version: 1, versionNonce: 1, containerId: of })
const MAP = () => [node("root", null), node("a", "root", true), words("a-t", "a"), node("a1", "a"), words("a1-t", "a1"), node("b", "root")]

/** A board's document as the service holds it, for tabs that start from the same state. */
const seed = (elements: readonly Rec[]) => {
  const doc = new Y.Doc()
  for (const e of elements) doc.getMap<Rec>("elements").set(e.id, e)
  return Y.encodeStateAsUpdate(doc)
}
function board(from: readonly Rec[] | Uint8Array = MAP(), clientID?: number) {
  const doc = new Y.Doc()
  if (clientID !== undefined) doc.clientID = clientID
  const els = doc.getMap<Rec>("elements")
  if (from instanceof Uint8Array) Y.applyUpdate(doc, from)
  else for (const e of from) els.set(e.id, e)
  const origins: unknown[] = []
  els.observe((_, tr) => origins.push(tr.origin))
  // A write as the canvas's store makes it (this tab's: LOCAL_ORIGIN), or a teammate's through the provider.
  const write = (id: string, change: Partial<Rec>, origin: unknown = LOCAL_ORIGIN) =>
    doc.transact(() => els.set(id, { ...els.get(id)!, ...change, version: els.get(id)!.version + 1, updated: Date.now() }), origin)
  const state = (ids: readonly string[]) => ids.map((id) => [els.get(id)?.isDeleted ?? false, els.get(id)?.customData?.[HIDDEN] ?? null])
  const drawn = (ids: readonly string[]) => {
    const away = foldedAway([...els.values()])
    return ids.map((id) => els.has(id) && !els.get(id)!.isDeleted && !away.has(id))
  }
  const unfold = (id: string, origin: unknown = LOCAL_ORIGIN) => write(id, { customData: { mindMap: { ...(els.get(id)!.customData!.mindMap as object), folded: false } } }, origin)
  // The service's save, as persistBoard prunes: every tombstone older than its window goes, in a "prune" change.
  const prune = (now = Date.now() + PRUNE_AGE_MS + 1) =>
    doc.transact(() => {
      const stale: string[] = []
      els.forEach((v, k) => {
        if (v && v.isDeleted === true && typeof v.updated === "number" && now - v.updated > PRUNE_AGE_MS) stale.push(k)
      })
      for (const k of stale) els.delete(k)
    }, "prune")
  return { doc, els, write, state, drawn, unfold, prune, origins }
}
const settled = () => new Promise((r) => setTimeout(r, 0))
const exchange = (one: Y.Doc, two: Y.Doc) => {
  const toTwo = Y.encodeStateAsUpdate(one, Y.encodeStateVector(two))
  const toOne = Y.encodeStateAsUpdate(two, Y.encodeStateVector(one))
  Y.applyUpdate(two, toTwo, "provider")
  Y.applyUpdate(one, toOne, "provider")
}
const BRANCH = ["a1", "a1-t"]
const marked = (by: string): Partial<Rec> => ({ customData: { ...node("a1", "a").customData, [HIDDEN]: by } })

describe("followFolds (V-1207)", () => {
  it("this tab's delete of a folded node marks its branch's nodes in a write of its own, deleting nothing; its undo drops the marks", async () => {
    const { doc, write, state, drawn, origins } = board()
    const stop = followFolds(doc)
    write("a", { isDeleted: true })
    await settled()
    expect(state(BRANCH)).toEqual([[false, "a"], [false, null]])
    expect(drawn(BRANCH)).toEqual([false, false])
    expect(origins.slice(-2)).toEqual([LOCAL_ORIGIN, FOLLOW_ORIGIN])
    write("a", { isDeleted: false })
    await settled()
    expect(state(BRANCH)).toEqual([[false, null], [false, null]])
    expect(origins.slice(-2)).toEqual([LOCAL_ORIGIN, FOLLOW_ORIGIN])
    stop()
  })

  it("a teammate's delete, heard from the provider, is marked by this member's tab too; their undo drops the marks", async () => {
    const { doc, write, state, origins } = board()
    const stop = followFolds(doc)
    write("a", { isDeleted: true }, "provider")
    await settled()
    expect(state(BRANCH)).toEqual([[false, "a"], [false, null]])
    expect(origins).toEqual(["provider", FOLLOW_ORIGIN])
    write("a", { isDeleted: false }, "provider")
    await settled()
    expect(state(BRANCH)).toEqual([[false, null], [false, null]])
    stop()
  })

  it("CR-468 P1: the service prunes the deleted node, and undo brings it back as an add: the branch is all there, unmarked, under its fold", async () => {
    const { doc, els, write, state, drawn, unfold, prune } = board()
    const stop = followFolds(doc)
    const before = els.get("a")!
    write("a", { isDeleted: true })
    await settled()
    prune()
    expect([els.has("a"), els.has("a1"), els.has("a1-t")]).toEqual([false, true, true])
    expect(drawn(BRANCH)).toEqual([false, false])
    // Excalidraw's undo: the node it still holds goes back as a new element (lib/board/binding mergeChanged).
    doc.transact(() => els.set("a", { ...before, version: before.version + 2 }), LOCAL_ORIGIN)
    await settled()
    expect(state(BRANCH)).toEqual([[false, null], [false, null]])
    expect(drawn(BRANCH)).toEqual([false, false])
    unfold("a")
    expect(drawn(BRANCH)).toEqual([true, true])
    stop()
  })

  it("CR-468 P2: a teammate's live write of the node wins over this tab's delete: nothing is deleted, and the marks go", async () => {
    const base = seed(MAP())
    const one = board(base, 1)
    const two = board(base, 2)
    const stop = followFolds(one.doc)
    one.write("a", { isDeleted: true })
    two.write("a", { x: 40 })
    await settled()
    exchange(one.doc, two.doc)
    expect([one.els.get("a")!.isDeleted ?? false, two.els.get("a")!.isDeleted ?? false]).toEqual([false, false])
    await settled()
    exchange(one.doc, two.doc)
    for (const b of [one, two]) {
      expect(b.state(BRANCH)).toEqual([[false, null], [false, null]])
      b.unfold("a")
      expect(b.drawn(BRANCH)).toEqual([true, true])
    }
    stop()
  })

  it("CR-469 N1: the deleting tab closes after its marks, and with no tab hearing, a teammate brings the node back: the rule alone draws the branch", async () => {
    const one = board()
    const stop = followFolds(one.doc)
    one.write("a", { isDeleted: true })
    await settled()
    stop()
    one.prune()
    expect(one.drawn(BRANCH)).toEqual([false, false])
    one.doc.transact(() => one.els.set("a", { ...node("a", "root"), version: 9 }), "provider")
    await settled()
    expect(one.state(BRANCH)).toEqual([[false, "a"], [false, null]])
    expect(one.drawn(BRANCH)).toEqual([true, true])
  })

  it("a member's tab opened on a board already holding a deleted folded node marks its branch at once; a live node's marks go", async () => {
    const stale = MAP().map((e) => (e.id === "a" ? { ...e, isDeleted: true } : e.id === "b" ? { ...e, customData: { ...e.customData, [HIDDEN]: "root" } } : e))
    const { doc, state, origins } = board(stale)
    const stop = followFolds(doc)
    await settled()
    expect(state([...BRANCH, "b"])).toEqual([[false, "a"], [false, null], [false, null]])
    expect(origins).toEqual([FOLLOW_ORIGIN])
    stop()
  })

  it("MAIN's stale mark: one tab drops the marks as the node comes back while another marks from where it was deleted; the node live, its branch is drawn", async () => {
    const base = seed([...MAP().map((e) => (e.id === "a" ? { ...e, isDeleted: true } : e.id === "a1" ? { ...e, ...marked("a") } : e)), node("a11", "a1")])
    const one = board(base, 1)
    const two = board(base, 2)
    // The first tab has the node back and open, and drops the marks naming it as it starts hearing.
    one.write("a", { isDeleted: false })
    one.unfold("a")
    const stopOne = followFolds(one.doc)
    expect(one.state(["a1", "a11"])).toEqual([[false, null], [false, null]])
    // The second tab opens on what it last had (a deleted), marks a11 from there, and closes.
    followFolds(two.doc)()
    expect(two.state(["a11"])).toEqual([[false, "a"]])
    exchange(one.doc, two.doc)
    for (const b of [one, two]) expect(b.drawn([...BRANCH, "a11"])).toEqual([true, true, true])
    await settled()
    exchange(one.doc, two.doc)
    for (const b of [one, two]) expect(b.state([...BRANCH, "a11"])).toEqual([[false, null], [false, null], [false, null]])
    stopOne()
  })

  it("CR-469 N3: a stop between a heard write and its microtask writes nothing", async () => {
    const { doc, write, state, origins } = board()
    const stop = followFolds(doc)
    write("a", { isDeleted: true })
    stop()
    await settled()
    expect(state(BRANCH)).toEqual([[false, null], [false, null]])
    expect(origins).toEqual([LOCAL_ORIGIN])
  })

  it("a drag or the words of a node, this tab's or a teammate's (no deletion flipped), write nothing", async () => {
    const { doc, write, origins } = board()
    const stop = followFolds(doc)
    write("a", { x: 40 })
    write("a-t", { isDeleted: true }, "provider")
    await settled()
    expect(origins).toEqual([LOCAL_ORIGIN, "provider"])
    stop()
  })

  it("stops hearing the document when stopped (the board or its edit rights gone): nothing written after", async () => {
    const { doc, write, state, origins } = board()
    followFolds(doc)()
    write("a", { isDeleted: true })
    await settled()
    expect(state(BRANCH)).toEqual([[false, null], [false, null]])
    expect(origins).toEqual([LOCAL_ORIGIN])
  })
})
