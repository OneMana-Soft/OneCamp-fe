"use client"

/**
 * Everyone else's live cursor on a board: a pointer and a name tag per person,
 * drawn over the canvas in their own colour (boardColours.ts), where they point
 * on the board. Over the canvas, not on it: a dark board's canvas goes through
 * a filter that darkens every colour on it, and Excalidraw colours its own
 * cursors by a hash of the id (27 Oct, M7). It follows the board's scroll and
 * zoom; someone pointing off the part on screen stays at its edge, named.
 * It takes no pointer events, so the board under it works as before.
 *
 * Everyone's laser (miro-28, miro-10) is handed to Excalidraw's own trail for
 * a collaborator (boardPresence's useRemoteLasers): the trail the drawer sees
 * of their own, decaying from its tail while held, in their colour, under
 * their cursor here. A share link's guest sees the lasers and no one's cursor
 * or name, in the markup too. With reduced motion (the app's one check), no
 * trail moves: each laser is a still dot where it points, here, and Excalidraw
 * is handed it let go, so it starts no trail and ends one it drew. (The
 * drawer's own trail is Excalidraw's, with no way to turn it off unpatched.)
 *
 * The viewer may hide everyone's cursor (miro-20 1, lib/board/cursorsHidden):
 * none is drawn then, nor anyone's chat; lasers still are. The pointers and
 * name tags themselves, with the rest of a board's presence (its key, cursor
 * chat, what each person has selected, the AI's cursor), are
 * components/board/boardLive: a chunk of its own once the board is up, which
 * draws them into this layer, so the board's first load carries only the
 * layer, the lasers and the choice to hide.
 */

import * as React from "react"
import type { Collaborator, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types"
import { aiCursorColours, cursorColours } from "@/components/board/boardColours"
import { type Awareness, useRemoteCursors, useRemoteLasers } from "@/components/board/boardPresence"
import { prefersReducedMotion } from "@/lib/reducedMotion"
import { setCursorsHidden, useCursorsHidden } from "@/lib/board/cursorsHidden"
import { lazyPiece } from "@/lib/lazy/lazyPiece"

const BoardLive = lazyPiece(() => import("@/components/board/boardLive"))

/** A still laser's dot across, with reduced motion. */
const DOT = 10

interface View {
  scrollX: number
  scrollY: number
  zoom: number
}

export function BoardCursors({
  api,
  awareness,
  dark,
  cursors: named = true,
  publish = true,
}: {
  api: ExcalidrawImperativeAPI | null
  awareness: Awareness | null | undefined
  /** The board is dark on screen (a call's stage, or the dark theme). */
  dark: boolean
  /** Whether everyone's cursor and name are drawn too: a share link's guest sees only the lasers. */
  cursors?: boolean
  /** Whether this tab shows its own cursor to the others (so its chat and selection too): a guest only while drawing. */
  publish?: boolean
}) {
  const hidden = useCursorsHidden()
  const everyone = useRemoteCursors(named ? awareness : null)
  const cursors = hidden ? [] : everyone
  const colours = React.useCallback((name: string) => cursorColours(name, dark), [dark])
  const colour = React.useCallback((name: string) => colours(name).fill, [colours])
  const lasers = useRemoteLasers(awareness, colour)
  const still = prefersReducedMotion()
  const [view, setView] = React.useState<View | null>(null)
  const [size, setSize] = React.useState({ width: 0, height: 0 })
  const boxRef = React.useRef<HTMLDivElement>(null)
  // This layer, once it is on screen: boardLive draws the cursors into it, and reads this screen's pointer and
  // its keys on the board's own box, its parent.
  const [layer, setLayer] = React.useState<HTMLElement | null>(null)

  // Where the board is scrolled and how far it is zoomed, live.
  React.useEffect(() => {
    if (!api) {
      setView(null)
      return
    }
    const s = api.getAppState()
    setView({ scrollX: s.scrollX, scrollY: s.scrollY, zoom: s.zoom.value })
    return api.onScrollChange((scrollX, scrollY, zoom) => setView({ scrollX, scrollY, zoom: zoom.value }))
  }, [api])

  // Everyone's lasers to Excalidraw's trails, as they change: none at all on a board where no one has lasered, and
  // the board told once no one does any more. With reduced motion, each let go: no trail starts, and a live one ends.
  const told = React.useRef<ExcalidrawImperativeAPI | null>(null)
  React.useEffect(() => {
    if (!api || (lasers.size === 0 && told.current !== api)) return
    const letGo = (c: Collaborator): Collaborator => (c.pointer ? { ...c, button: "up" } : c)
    api.updateScene({ collaborators: still ? new Map([...lasers].map(([k, c]) => [k, letGo(c)])) : lasers })
    told.current = lasers.size > 0 ? api : null
  }, [api, lasers, still])

  // The part of the board on screen.
  React.useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    measure()
    setLayer(el)
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <>
      <div ref={boxRef} aria-hidden="true" data-board-cursors="" className="pointer-events-none absolute inset-0 z-[3] overflow-hidden">
        {view &&
          still &&
          [...lasers].map(
            ([key, { pointer: p }]) =>
              p && (
                <svg
                  key={key}
                  data-laser-dot=""
                  width={DOT}
                  height={DOT}
                  viewBox={`${-DOT / 2} ${-DOT / 2} ${DOT} ${DOT}`}
                  className="absolute left-0 top-0 block"
                  style={{ transform: `translate(${(p.x + view.scrollX) * view.zoom}px, ${(p.y + view.scrollY) * view.zoom}px)`, margin: -DOT / 2 }}
                >
                  <circle r={DOT / 2} fill={p.laserColor} />
                </svg>
              ),
          )}
      </div>
      {api && view && awareness && (
        <React.Suspense fallback={null}>
          <BoardLive
            api={api}
            awareness={awareness}
            view={view}
            size={size}
            cursors={cursors}
            named={named}
            publish={publish}
            hidden={hidden}
            setHidden={setCursorsHidden}
            still={still}
            colours={colours}
            aiColours={aiCursorColours(dark)}
            layer={layer}
          />
        </React.Suspense>
      )}
    </>
  )
}
