"use client"

// Fit board, Fit selection and Back to where you were (miro-01 items 2 and 3). On a computer three keys at the start of
// Excalidraw's zoom and undo cluster (a portal, as the map's button at its end: components/board/boardMap; at the start
// since MAIN's Option A, 3 Dec, so Back's coming moves neither the map nor the facilitation bar): Back only after a
// jump, Fit board (off on an empty board) and Fit selection (off with nothing selected; left out where the board can
// only be viewed, as Excalidraw's view mode selects nothing: a share link's guest, a doc's embed, a viewer), each
// naming its key. The keys
// are Excalidraw's own, Shift+1 and Shift+2, taken here so the key and the button do one thing: Excalidraw's fit reads
// its room from its tool row's bottom, and the board's row sits at the canvas's foot. Never while typing, in a field,
// the text editor, a dialog or a menu (notForTheBoard). Its "Scroll back to content" is a jump too: the camera is
// remembered as it's pressed. A phone's Excalidraw draws no cluster: a member has the three in Board options
// (components/board/boardCameraItems), a share link's guest in Board view, in their phone chrome's cluster. Everyone
// who can open the board has them: they move this screen's camera only (lib/board/cameraJump).

import * as React from "react"
import { createPortal } from "react-dom"
// From lucide-react itself: an export in lib/icons counts toward every page that imports it.
import { ArrowLeft, Maximize, SquareDashedMousePointer } from "lucide-react"
import { cn } from "@/lib/utils/helpers/cn"
import { CONTAINER, PHONE_UI, SCROLL_BACK, ZOOM_CLUSTER, useExcalidrawPart } from "@/components/board/excalidrawPart"
import { notForTheBoard } from "@/components/board/boardKeys"
import type { CameraItemsApi } from "@/components/board/boardCameraItems"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { showPageKeys } from "@/lib/shortcuts/pageGroups"
import { rememberCamera, useCameraBack } from "@/lib/board/cameraJump"
import { canSelect, fitBoard, fitSelection } from "@/lib/board/cameraFit"
import { CLUSTER_ROOM } from "@/lib/board/bottomRow"

type Drawn = { id: string; isDeleted?: boolean }
type Picked = { selectedElementIds?: Readonly<Record<string, boolean>>; viewModeEnabled?: boolean }
export type CameraApi = CameraItemsApi & { onChange(cb: (elements: readonly Drawn[], state: Picked) => void): () => void }

/** The keys on the shortcuts list (the ? sheet) while a board is open. */
export const CAMERA_KEYS = {
  title: "Whiteboard",
  rows: [
    { keys: "Shift + 1", does: "Fit the whole board" },
    { keys: "Shift + 2", does: "Fit what's selected" },
  ],
}

/** Shift+1 (Fit board) or Shift+2 (Fit selection), read by the key's place as Excalidraw reads them; else null. */
export function fitKeyOf(e: Pick<KeyboardEvent, "code" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">): "board" | "selection" | null {
  if (!e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return null
  return e.code === "Digit1" ? "board" : e.code === "Digit2" ? "selection" : null
}

/** A share link's guest's phone chrome: the cluster its React button is in (components/guest/guestReact). */
const GUEST_PHONE_CHROME = "[data-board-chrome][aria-label='React']"

/** That guest's Board view menu: only a guest's phone draws it, so a computer guest never fetches the dropdown. */
const GuestMenu = lazyPiece(() => import("@/components/board/boardCameraGuestMenu"))

/** Whether anything is drawn, anything selected, and whether the board can select (not in view mode): read again only
 *  when the scene, the selection or the mode changes (a guest who may draw turns drawing on and off). */
function useDrawn(api: CameraApi) {
  // Whether it can select is read at once: a viewer's cluster never shows Fit selection for a frame and then loses it.
  const [drawn, setDrawn] = React.useState(() => ({ any: false, picked: false, select: canSelect(api.getAppState()) }))
  React.useEffect(() => {
    let els: unknown = null
    let sel: unknown = null
    let mode: unknown = null
    const read = (all: readonly Drawn[], state: Picked) => {
      if (all === els && state.selectedElementIds === sel && state.viewModeEnabled === mode) return
      els = all
      sel = state.selectedElementIds
      mode = state.viewModeEnabled
      const live = all.filter((e) => !e.isDeleted)
      const next = { any: live.length > 0, picked: live.some((e) => state.selectedElementIds?.[e.id]), select: canSelect(state) }
      setDrawn((d) => (d.any === next.any && d.picked === next.picked && d.select === next.select ? d : next))
    }
    read(api.getSceneElements(), api.getAppState())
    return api.onChange(read)
  }, [api])
  return drawn
}

const KEY =
  "inline-flex size-8 shrink-0 items-center justify-center rounded-[10px] text-ink-2 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4"
const BACK = "w-auto gap-1 px-2 text-meta font-medium"

/**
 * The keys' own place at the start of the cluster (first in it, so the tab order is the order drawn). The cluster sits
 * in the board's corner and grows at its start: Back, coming there after a jump, moves nothing else in it, and the
 * board map's button and its open map, at the cluster's end, stay where they were (miro-01 condition 1).
 */
function useClusterStart(cluster: Element | null) {
  const slot = React.useMemo(() => {
    if (typeof document === "undefined") return null
    const el = document.createElement("span")
    el.className = "inline-flex items-center"
    el.dataset.boardCameraKeys = ""
    return el
  }, [])
  React.useLayoutEffect(() => {
    if (!cluster || !slot) return
    cluster.prepend(slot)
    return () => slot.remove()
  }, [cluster, slot])
  return slot
}

/** Everyone else's cursors hidden or not, and the switch (lib/board/cursorsHidden), for a guest's phone menu. */
export type HideCursors = { hidden: boolean; hide: (on: boolean) => void }

export default function BoardCamera({ api, host, guest = false, cursors }: { api: CameraApi; host: HTMLElement | null; guest?: boolean; cursors?: HideCursors }) {
  const cluster = useExcalidrawPart(host, ZOOM_CLUSTER)
  const start = useClusterStart(cluster)
  const board = useExcalidrawPart(host, CONTAINER)
  const chrome = useExcalidrawPart(host, GUEST_PHONE_CHROME, guest)
  const { canGoBack, back } = useCameraBack(api)
  const drawn = useDrawn(api)

  React.useEffect(() => showPageKeys(CAMERA_KEYS), [])

  React.useEffect(() => {
    if (!host) return
    const onKey = (e: KeyboardEvent) => {
      const which = fitKeyOf(e)
      if (!which || e.isComposing || e.defaultPrevented || notForTheBoard(e)) return
      if (!(e.target instanceof Node) || !host.contains(e.target)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      // Shift+2 with nothing selected fits everything, as Excalidraw's own does.
      if (which === "selection" && fitSelection(api, host)) return
      fitBoard(api, host)
    }
    const onPress = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(SCROLL_BACK)) rememberCamera(api)
    }
    window.addEventListener("keydown", onKey, true)
    host.addEventListener("click", onPress, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      host.removeEventListener("click", onPress, true)
    }
  }, [api, host])

  if (cluster) {
    if (!start) return null
    return createPortal(
      <>
        {canGoBack ? (
          <button type="button" data-board-camera="back" aria-label="Back to where you were" title="Back to where you were" onClick={back} className={cn(KEY, BACK)}>
            <ArrowLeft aria-hidden="true" />
            Back
          </button>
        ) : (
          // Back's room, unseen and out of the flow: the bottom row lays the cluster out with it (lib/board/bottomRow),
          // so Back's coming after a jump moves neither the row, the facilitation bar nor the open map.
          <span aria-hidden="true" {...{ [CLUSTER_ROOM]: "" }} className={cn(KEY, BACK, "invisible absolute")}>
            <ArrowLeft />
            Back
          </span>
        )}
        <button type="button" data-board-camera="fit" aria-label="Fit board" title="Fit board (Shift+1)" aria-keyshortcuts="Shift+1" disabled={!drawn.any} onClick={() => fitBoard(api, host)} className={KEY}>
          <Maximize aria-hidden="true" />
        </button>
        {/* Never a key that can't be pressed: where the board can only be viewed, Shift+2 fits the board. */}
        {drawn.select && (
          <button type="button" data-board-camera="fit-selection" aria-label="Fit selection" title="Fit selection (Shift+2)" aria-keyshortcuts="Shift+2" disabled={!drawn.picked} onClick={() => fitSelection(api, host)} className={KEY}>
            <SquareDashedMousePointer aria-hidden="true" />
          </button>
        )}
      </>,
      start,
    )
  }
  // A member's phone has these in Board options; a guest's, here (components/board/boardCameraGuestMenu). Until
  // Excalidraw has drawn its UI there is nothing.
  if (!guest || !board?.classList.contains(PHONE_UI)) return null
  return (
    <React.Suspense fallback={null}>
      <GuestMenu api={api} chrome={chrome} host={host} cursors={cursors} />
    </React.Suspense>
  )
}
