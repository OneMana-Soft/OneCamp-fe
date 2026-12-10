"use client"

import * as React from "react"
import * as tooltip from "@/components/ui/tooltip"
import { lazyView } from "@/lib/lazy/lazyView"
import { whenIdle } from "@/lib/whenIdle"

/**
 * A failed write's mark (UnsavedMark.tsx, which says why): its own chunk,
 * asked for at idle by a grid that may edit. The grid (DataTableGrid) and the
 * phone list (TableRowList) both draw it from here: the list is a lazy view
 * of its own (and TableGallery reads it), so it never imports the grid, whose
 * graph would then join every group that loads the list.
 */
export const UnsavedPart = lazyView(() => import("@/components/table/UnsavedMark"))
export const Unsaved = (p: { names: string[]; onRetry: () => void }) => (
  <UnsavedPart.View render={(m) => <m.UnsavedMark {...p} tip={tooltip} />} fallback={null} />
)
/** A grid that may edit asks for the mark's chunk once the page is idle, before any write fails (gone offline, it couldn't then). */
export const useUnsavedAtIdle = (canEdit: boolean) =>
  React.useEffect(() => (canEdit ? whenIdle(() => void UnsavedPart.prefetch()) : undefined), [canEdit])
