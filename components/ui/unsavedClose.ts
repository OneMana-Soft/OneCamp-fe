"use client"

import { useCallback, useEffect, useId } from "react"
import { useConfirm } from "@/hooks/useConfirm"
import { clearUnsaved, discardAsk, markUnsaved } from "@/lib/unsavedChanges"

/**
 * Asks before a close drops work nothing has kept (UX review A19): a clip
 * recorded and not attached, a form's edits, a release's notes. While `what`
 * is set ("clip", "changes to this form") the work is marked unsaved
 * (lib/unsavedChanges), so every way off the page asks too, a link, Back or a
 * move in code (components/ui/unsavedGuard, sent for by the first unsaved work), and guard(close) asks before it closes;
 * with nothing unsaved (null) it closes at once. Escape, the scrim, a swipe
 * and the overlay's own Close all go through guard; a reload or the tab's close
 * asks the browser's own question, as SaveBar's does (components/ui/settingsSection).
 * A swipe it refuses leaves the sheet open, and the house Drawer puts it back
 * where it was, as it does any refused close (components/ui/drawer).
 *
 * Its words hold for every way out, the forms editor's Back too, which goes
 * back to the list in the same dialog: the house's discard ask (lib/unsavedChanges discardAsk)
 * (editProfileDailog's "Discard your profile changes?"), never a "Close
 * without saving" that a Back doesn't close (DESIGN-REVIEWER-4, 9 Dec).
 *
 * A module of its own, apart from the guard (components/ui/unsavedGuard): that
 * one was in every page's first load, and is now a chunk of its own the first
 * unsaved work sends for (CR 4988), and the dialogs that ask are lazy chunks,
 * which never import the shared core (lib/lazy/lazyStaticGuard).
 */
export function useUnsavedClose(what: string | null): (close: () => void) => void {
  const id = useId()
  const confirm = useConfirm()
  useEffect(() => {
    if (!what) return
    markUnsaved(id, what)
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      // Chrome before 119 and Safari ask only when returnValue is set.
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", warn)
    return () => {
      clearUnsaved(id)
      window.removeEventListener("beforeunload", warn)
    }
  }, [id, what])
  return useCallback(
    (close: () => void) => {
      if (!what) return close()
      confirm(discardAsk(what, close))
    },
    [what, confirm],
  )
}
