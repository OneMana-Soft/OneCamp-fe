"use client"

// Fit board, Fit selection and Back to where you were (miro-01 2, 3) as a menu's rows, where Excalidraw draws no zoom
// cluster to hold them: a phone's Board options (a sheet, its rows 48 px) and a share link's guest's Board view. What
// they do is lib/board/cameraJump's, as the cluster's keys (components/board/boardCamera) and Shift+1 / Shift+2. A
// menu's rows mount as it opens, so what's drawn and selected is read then. Fit selection is left out where the board
// can only be viewed (Excalidraw's view mode selects nothing). A fit measures the board `host` belongs to (in a doc
// with two whiteboard embeds, its own). Icons from lucide-react itself: an export in lib/icons counts toward every page
// that imports it.

import { ArrowLeft, Maximize, SquareDashedMousePointer } from "lucide-react"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { useCameraBack } from "@/lib/board/cameraJump"
import { canSelect, fitBoard, fitSelection, type Fits } from "@/lib/board/cameraFit"

export type CameraItemsApi = Fits & { updateScene(scene: never): void }

export function BoardCameraItems({ api, host }: { api: CameraItemsApi; host: Element | null }) {
  const { canGoBack, back } = useCameraBack(api)
  const state = api.getAppState()
  const picked = state.selectedElementIds
  const live = api.getSceneElements().filter((e) => !e.isDeleted)
  return (
    <>
      <DropdownMenuItem disabled={live.length === 0} onClick={() => fitBoard(api, host)}>
        <Maximize className="mr-2 size-4" aria-hidden="true" />
        Fit board
      </DropdownMenuItem>
      {canSelect(state) && (
        <DropdownMenuItem disabled={!live.some((e) => picked?.[e.id])} onClick={() => fitSelection(api, host)}>
          <SquareDashedMousePointer className="mr-2 size-4" aria-hidden="true" />
          Fit selection
        </DropdownMenuItem>
      )}
      <DropdownMenuItem disabled={!canGoBack} onClick={back}>
        <ArrowLeft className="mr-2 size-4" aria-hidden="true" />
        Back to where you were
      </DropdownMenuItem>
    </>
  )
}
