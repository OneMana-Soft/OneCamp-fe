"use client"

// A share link's guest's Board view on a phone (miro-01 items 2 and 3): Fit board, Fit selection and Back to where you
// were as rows of a menu (components/board/boardCameraItems, a member's phone's Board options), in the guest's phone
// chrome's cluster beside their React button, or in a corner cluster of its own before that chrome is there. Only a
// guest's phone draws it, so the camera keys (components/board/boardCamera) load it by import() when they draw it: a
// computer guest never fetches the dropdown (components/board/boardCameraGuard.test.ts).

import { createPortal } from "react-dom"
import { Maximize } from "lucide-react"
import { ChromeCluster, ClusterButton } from "@/components/board/chromeCluster"
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { BoardCameraItems, type CameraItemsApi } from "@/components/board/boardCameraItems"
import type { HideCursors } from "@/components/board/boardCamera"

/** `cursors`: a guest who sees everyone's cursors may hide them here, as a member does in Board options (miro-20 1). */
export default function BoardCameraGuestMenu({ api, chrome, host, cursors }: { api: CameraItemsApi; chrome: HTMLElement | null; host: Element | null; cursors?: HideCursors }) {
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ClusterButton label="Board view" className="size-11">
          <Maximize />
        </ClusterButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-60">
        <BoardCameraItems api={api} host={host} />
        {cursors && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuCheckboxItem checked={cursors.hidden} onCheckedChange={cursors.hide}>
              Hide cursors
            </DropdownMenuCheckboxItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
  if (chrome) return createPortal(menu, chrome)
  return (
    <ChromeCluster label="Board view" className="absolute bottom-3 right-3 z-30 h-12 rounded-[14px] p-0.5">
      {menu}
    </ChromeCluster>
  )
}
