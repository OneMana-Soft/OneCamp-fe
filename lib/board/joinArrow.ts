// An arrow made by convertToExcalidrawElements binds only to what was made with it. Its end on an element already on
// the board is bound here, as Excalidraw binds the other: the arrow takes the binding (the other end's focus and gap),
// and the element takes the arrow, bumped so undo and the board's binding see it. Nothing else changes, and nothing
// is deleted. A mind map's new node (components/board/mindMapBar) and a kept AI step (Ask AI's "What's missing?").

import { bumped } from "@/lib/board/binding"

type Joinable = {
  id: string
  version?: number
  startBinding?: object | null
  endBinding?: object | null
  boundElements?: readonly { id: string; type: string }[] | null
}

/** `made` with `arrowId`'s `end` bound to `targetId`, and `all` with that element holding the arrow. */
export function joinExisting<T extends Joinable>(all: readonly T[], made: readonly T[], arrowId: string, end: "start" | "end", targetId: string): { all: T[]; made: T[] } {
  const other = end === "start" ? "endBinding" : "startBinding"
  const key = end === "start" ? "startBinding" : "endBinding"
  return {
    made: made.map((e) => (e.id === arrowId ? ({ ...e, [key]: { ...(e[other] ?? { focus: 0, gap: 4 }), elementId: targetId } } as T) : e)),
    all: all.map((e) => (e.id === targetId ? bumped(e, { boundElements: [...(e.boundElements ?? []), { id: arrowId, type: "arrow" }] } as unknown as Partial<T>) : e)),
  }
}
