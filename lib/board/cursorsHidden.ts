"use client"

import * as React from "react"

/**
 * Whether this viewer hides everyone else's cursor on a board (miro-20 1): the
 * viewer's own choice, kept in this browser beside the board's other view
 * choices of a person's own (snapping, a note's colour), never with the board,
 * so no one else's board changes. One value for every board and every tab of
 * this page: the board's menu, its key (components/board/boardLive) and the
 * cursors drawn (components/board/boardCursors) all read and write it here.
 */
const KEPT = "onecamp:board:cursors"

let hidden: boolean | null = null
const told = new Set<() => void>()

function read(): boolean {
  if (hidden === null) {
    try {
      hidden = localStorage.getItem(KEPT) === "hidden"
    } catch {
      hidden = false
    }
  }
  return hidden
}

/** Hides everyone else's cursor, or shows them again, on every board this browser opens. */
export function setCursorsHidden(on: boolean): void {
  hidden = on
  try {
    if (on) localStorage.setItem(KEPT, "hidden")
    else localStorage.removeItem(KEPT)
  } catch {
    // A browser that keeps nothing hides them as chosen until the page goes.
  }
  told.forEach((tell) => tell())
}

const listen = (tell: () => void) => {
  told.add(tell)
  return () => {
    told.delete(tell)
  }
}

/** Whether everyone else's cursor is hidden here, live. */
export function useCursorsHidden(): boolean {
  return React.useSyncExternalStore(listen, read, () => false)
}
