"use client"

import * as React from "react"
import type * as TooltipKit from "@/components/ui/tooltip"
import { useTableEdit } from "@/lib/tables/tableEdit"

const named = new Intl.ListFormat("en", { type: "conjunction" })

/**
 * The mark of an edit the server asked to have again (503: nothing of it
 * stored; useCellCommit's unsaved, V-583), a grid cell's and a phone list
 * row's alike: a still danger dot that is a Retry itself (V-640), a button
 * named for what it sends ("Retry saving Cost"), reached by Tab and pressed
 * by Enter, a click or a finger (44 px on a touch screen, table.css). Pressed,
 * it sends the kept edits again through useCellCommit's one retry (retryCell),
 * the toast's Retry too; a cell a range write kept (a paste) sends that whole
 * write, and its mark is named for it ("Retry saving the paste: 2 cells and 1
 * new row", RowEdits' named, V-617); nothing presses it but the person. A reader who may
 * only view the table (V-170) keeps no edit and gets no mark. Its words ("Not
 * saved · Retry saving Cost") are the shared tooltip's, so hover, keyboard
 * focus and a long press all show them (a long press's release sends nothing:
 * useLongPress swallows its click); its own provider, as a grid can sit under
 * a host without one. Pressed with the focus, it hands the focus to its
 * host's own control before it goes (DESIGN-BUILD-122's F3: unmounted with
 * the focus in it, it dropped a keyboard user to the page); taken away with
 * the focus in it by its edit sent from its cell (the same value entered
 * again, then Tab: CR-695), it hands the focus on as it goes (handOnGoing).
 *
 * A chunk of its own (unsavedPart.tsx's UnsavedPart, drawn through its Unsaved
 * for the grid and the phone list alike): no first paint draws it, and an
 * editable grid asks for it once the page is idle, so a write that fails
 * because the network is gone still has its mark to draw. The tooltip comes
 * from that host (tip), as a lazy chunk imports none of the shared core: one
 * that did re-cut the shared chunks of every /app route.
 */
export function UnsavedMark({
  names,
  onRetry,
  tip: { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger },
}: {
  names: string[]
  onRetry: () => void
  tip: typeof TooltipKit
}) {
  const editing = !!useTableEdit()
  const mark = React.useRef<HTMLButtonElement>(null)
  React.useLayoutEffect(() => {
    const el = mark.current
    return () => {
      if (el) handOnGoing(el)
    }
  }, [editing])
  if (!editing) return null
  const what = named.format(names)
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={mark}
            type="button"
            data-unsaved-mark=""
            aria-label={`Retry saving ${what}`}
            onClick={(e) => {
              handOn(e.currentTarget)
              onRetry()
            }}
          >
            <span aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{`Not saved · Retry saving ${what}`}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

/** A mark's host's own control: the nearest one around it, a grid cell's box ([data-cell]) or a phone list row's button. */
function hostOf(mark: HTMLElement): HTMLElement | null {
  for (let at = mark.parentElement; at; at = at.parentElement) {
    const to = at.querySelector<HTMLElement>("[data-cell]") ?? at.querySelector<HTMLElement>("button:not([data-unsaved-mark])")
    if (to) return to
  }
  return null
}

/**
 * The focus a pressed mark holds, handed to its host's own control (hostOf).
 * A press that came without the focus (a tap, a click in a browser that
 * focuses no button) moves none.
 */
function handOn(mark: HTMLElement) {
  if (document.activeElement === mark) hostOf(mark)?.focus()
}

/**
 * The focus a mark holds as it goes, handed to its host's own control
 * (hostOf), found while the mark is still on the page (React runs this
 * before it takes the mark out) and focused once the mark is gone: only if
 * that control is still on the page and the focus fell to the page. A mark
 * that goes with its whole grid (a page left) moves none, nor does one whose
 * focus something else took as it went.
 */
function handOnGoing(mark: HTMLElement) {
  const to = document.activeElement === mark ? hostOf(mark) : null
  if (!to) return
  queueMicrotask(() => {
    const now = document.activeElement
    if (to.isConnected && (!now || now === document.body)) to.focus()
  })
}
