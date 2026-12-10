"use client"

import * as React from "react"

/**
 * How long a closed overlay stays drawn: a dialog's exit (150-200 ms), a
 * sheet's slide (vaul's 500 ms), and a beat. Radix takes its own content away
 * when the exit ends; this only decides when the overlay's component goes.
 */
export const EXIT_MS = 600

/**
 * An overlay of the shell's (components/ui/UnifiedUIManager), kept through its
 * exit (UX review 7 Dec, A33).
 *
 * The manager drew each overlay as `{ui.X.isOpen && <X open={ui.X.isOpen} />}`,
 * so closing one took it out at once: no fade, and a sheet swiped half down
 * snapped away. Closing also resets the slot's data (closeUI), so the overlay
 * can't simply be drawn closed. Kept draws it with the slot it was open with,
 * now closed, for EXIT_MS, so its exit plays, then takes it away. A reopen is a
 * fresh overlay (its own key), as before, so no form keeps an old draft.
 *
 * Only for an overlay that takes an open prop; one that is told only onClose
 * has no exit to play. A closing dialog takes no press (app/overlay.css), so a
 * double click can't confirm twice.
 */
export function Kept<S extends { isOpen: boolean }>({ slot, children }: { slot: S; children: (slot: S) => React.ReactNode }) {
  const [wasOpen, setWasOpen] = React.useState(slot.isOpen)
  const [opens, setOpens] = React.useState(0)
  const [closing, setClosing] = React.useState<S | null>(null)
  // The slot as it was in the last open draw: by the close, closeUI has reset its data.
  const lastOpen = React.useRef(slot)
  if (slot.isOpen !== wasOpen) {
    setWasOpen(slot.isOpen)
    if (slot.isOpen) {
      setClosing(null)
      setOpens((n) => n + 1)
    } else {
      setClosing({ ...lastOpen.current, isOpen: false })
    }
  }
  React.useLayoutEffect(() => {
    if (slot.isOpen) lastOpen.current = slot
  })
  React.useEffect(() => {
    if (!closing) return
    const gone = window.setTimeout(() => setClosing(null), EXIT_MS)
    return () => window.clearTimeout(gone)
  }, [closing])
  const drawn = slot.isOpen ? slot : closing
  return drawn ? <React.Fragment key={opens}>{children(drawn)}</React.Fragment> : null
}
