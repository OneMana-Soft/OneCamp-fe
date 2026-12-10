"use client"

import React from "react"
import { useLatch } from "@/hooks/useLatch"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { OverlayUnavailable, overlayCame } from "@/lib/lazy/overlayUnavailable"

/**
 * A dialog told whether it's open, and how to close: drawn while it's closed
 * too (mounted from its first open), to close with its own animation. The app's
 * dialogs and drawers name the two props in a few ways (open/onOpenChange, the
 * older dialogOpenState/setOpenState and drawerOpenState, isOpen); each is read
 * by its own name, so a registry of them (components/ui/UnifiedUIManager) can
 * fetch every one through this without renaming its props.
 */
type OpenProps = ({ open: boolean } | { dialogOpenState: boolean } | { drawerOpenState: boolean } | { isOpen: boolean } | { reactionDrawerOpenState: boolean }) &
  ({ onOpenChange: (open: boolean) => void } | { setOpenState: (open: boolean) => void } | { setReactionDrawerOpenState: (open: boolean) => void })

/** A dialog drawn only while it's open, which closes through onClose. */
interface MountedProps {
  onClose: () => void
}

type DialogProps = OpenProps | MountedProps

const OPEN = ["open", "dialogOpenState", "drawerOpenState", "isOpen", "reactionDrawerOpenState"] as const
const CLOSE = ["onClose", "onOpenChange", "setOpenState", "setReactionDrawerOpenState"] as const

/** Its open prop, by whichever name it has; one with none is drawn only while open. */
const isOpen = (p: DialogProps) => {
  const named = OPEN.find((k) => k in p)
  return !named || !!(p as Record<string, unknown>)[named]
}
const close = (p: DialogProps) => {
  const named = CLOSE.find((k) => typeof (p as Record<string, unknown>)[k] === "function")
  if (named) (p as unknown as Record<string, (open: boolean) => void>)[named](false)
}

const NotYet = () => null

/**
 * A dialog fetched the first time it opens (a lazy part), so a screen that
 * only might open it doesn't carry it. It doesn't suspend while its code comes
 * (V-39: bare next/dynamic sent the page back to its loading skeleton). When
 * its code can't come, opening it says so in a toast (OverlayUnavailable) and
 * closes; the next open tries again, and the code coming, however asked, takes
 * that toast down. warm() fetches it sooner (an opener's pointer or focus, an
 * idle page); it resolves, never rejects.
 */
export function lazyDialog<P extends DialogProps>(load: () => Promise<React.ComponentType<P>>, what: string): React.FC<P> & { warm(): Promise<boolean> } {
  const title = `Couldn't open ${what}`
  function Unavailable(props: P & { retry: () => void }) {
    return isOpen(props) ? <OverlayUnavailable title={title} onClose={() => close(props)} /> : null
  }
  const part = lazyPart<P>(() => load().then((c) => (overlayCame(title), c)), { placeholder: NotYet, failed: Unavailable })
  function LazyDialog(props: P) {
    const open = isOpen(props)
    const asked = useLatch(open)
    // An open after a failed fetch tries again (warm is safe while rendering).
    if (open) void part.warm()
    return asked ? <part.Part {...props} /> : null
  }
  return Object.assign(LazyDialog, { warm: part.warm })
}
