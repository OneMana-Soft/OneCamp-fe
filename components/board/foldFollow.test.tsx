import { describe, expect, it, vi } from "vitest"
import { act, renderHook } from "@testing-library/react"
import * as Y from "yjs"
import { useBranchFollow, useFoldFollow } from "./foldFollow"

// V-1207: the watcher that makes a folded node's hidden branch follow it (lib/board/mindMapFollow) lives from the first
// fold seen, for an editor only, until the board or its edit rights go: a deleted last fold can still come back by undo.
describe("useFoldFollow (V-1207)", () => {
  const harness = (initialProps: { folded: boolean; editable: boolean }) => {
    const doc = new Y.Doc()
    const stop = vi.fn()
    const follow = vi.fn((_: Y.Doc) => stop)
    const hook = renderHook((p: { folded: boolean; editable: boolean }) => useFoldFollow(p.folded, p.editable, doc, () => Promise.resolve(follow)), { initialProps })
    return { ...hook, doc, stop, follow, settle: () => act(async () => {}) }
  }

  it("never starts on a viewer's or a guest's tab, nor on an editor's before a fold; starts once on a board opened folded", async () => {
    const viewer = harness({ folded: true, editable: false })
    await viewer.settle()
    expect(viewer.follow).not.toHaveBeenCalled()
    const unfolded = harness({ folded: false, editable: true })
    await unfolded.settle()
    expect(unfolded.follow).not.toHaveBeenCalled()
    const opened = harness({ folded: true, editable: true })
    await opened.settle()
    opened.rerender({ folded: true, editable: true })
    await opened.settle()
    expect(opened.follow.mock.calls).toEqual([[opened.doc]])
  })

  it("keeps hearing after the last fold goes, stops with edit rights and with the board, and starts again on rights back", async () => {
    const h = harness({ folded: false, editable: true })
    h.rerender({ folded: true, editable: true })
    await h.settle()
    h.rerender({ folded: false, editable: true })
    await h.settle()
    expect([h.follow.mock.calls.length, h.stop.mock.calls.length]).toEqual([1, 0])
    h.rerender({ folded: false, editable: false })
    expect(h.stop).toHaveBeenCalledTimes(1)
    h.rerender({ folded: true, editable: true })
    await h.settle()
    h.unmount()
    expect([h.follow.mock.calls.length, h.stop.mock.calls.length]).toEqual([2, 2])
  })

  it("a board left while the chunk loads never starts hearing (no listener left behind)", async () => {
    const h = harness({ folded: true, editable: true })
    h.unmount()
    await h.settle()
    expect(h.follow).not.toHaveBeenCalled()
  })
})

// MAIN 19 Nov: only a member's editor surface hears the board (the board page's workbench, a call's stage); a guest's
// tab, an edit link's included, has the scene's rule alone. It starts on any folded node, a deleted one too, or a node
// marked under one, so an editor opening a board whose folded node was deleted elsewhere marks its branch.
describe("useBranchFollow (V-1207)", () => {
  type Seen = { id: string; isDeleted?: boolean; customData?: Record<string, unknown> }
  const folded = (isDeleted = false): Seen => ({ id: "a", isDeleted, customData: { mindMap: { map: "m", parent: "r", folded: true } } })
  const harness = (scene: Seen[], editable: boolean) => {
    const heard = new Set<(els: readonly Seen[]) => void>()
    const api = {
      getSceneElementsIncludingDeleted: () => scene,
      onChange: (f: (els: readonly Seen[]) => void) => (heard.add(f), () => void heard.delete(f)),
    }
    const doc = new Y.Doc()
    const follow = vi.fn((_: Y.Doc) => () => {})
    const load = vi.fn(() => Promise.resolve(follow))
    const hook = renderHook((p: { editable: boolean }) => useBranchFollow(api as never, p.editable, doc, load), { initialProps: { editable } })
    const change = (els: Seen[]) => act(() => heard.forEach((f) => f(els)))
    return { ...hook, doc, follow, load, change, settle: () => act(async () => {}) }
  }

  it("starts on an editor's tab for a deleted folded node, or a node marked under one, with no live fold on the board", async () => {
    const gone = harness([folded(true)], true)
    await gone.settle()
    expect(gone.follow.mock.calls).toEqual([[gone.doc]])
    const marked = harness([{ id: "a1", customData: { mindMap: { map: "m", parent: "a" }, mindHidden: "a" } }], true)
    await marked.settle()
    expect(marked.follow.mock.calls).toEqual([[marked.doc]])
  })

  it("waits for a fold to come onto the board, and never starts without edit rights", async () => {
    const plain = harness([{ id: "r", customData: { mindMap: { map: "m", parent: null } } }], true)
    await plain.settle()
    expect(plain.follow).not.toHaveBeenCalled()
    plain.change([folded()])
    await plain.settle()
    expect(plain.follow).toHaveBeenCalledTimes(1)
    const viewer = harness([folded(true)], false)
    await viewer.settle()
    viewer.change([folded()])
    await viewer.settle()
    expect([viewer.load.mock.calls.length, viewer.follow.mock.calls.length]).toEqual([0, 0])
  })

  it("CR-469 N4: a chunk that fails to load is caught, and edit rights back try again", async () => {
    const h = harness([folded()], false)
    h.load.mockRejectedValueOnce(new Error("chunk"))
    h.rerender({ editable: true })
    await h.settle()
    expect(h.follow).not.toHaveBeenCalled()
    h.rerender({ editable: false })
    h.rerender({ editable: true })
    await h.settle()
    expect([h.load.mock.calls.length, h.follow.mock.calls.length]).toEqual([2, 1])
  })
})
