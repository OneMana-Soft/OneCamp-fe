/**
 * The put-back itself (MAIN CR 4960, CR 4964): a sheet whose close was
 * refused goes back where it was, not where a swipe let go of it. One chunk of
 * its own, loaded by the house Drawer only (components/ui/drawer: its doc says
 * when and why), and only once a close is refused: every /app page's first
 * load carries the Drawer, never this.
 *
 * The sheet refusing is the top one open: only the top sheet takes a swipe,
 * Escape or its scrim. It is found when this runs, so a sheet that closed
 * before the chunk came (Discard, a save that finished) is no longer found
 * and nothing moves. A frame later, still open, it goes back the way vaul's
 * own resetDrawer takes a short drag back, its scrim with it. A sheet with no
 * drag on it (Escape, the scrim, a button, a computer's dialog) is left as it is.
 */

/** vaul's own settle (its resetDrawer): 0.5s on its curve. */
const SETTLE = "0.5s cubic-bezier(0.32, 0.72, 0, 1)"

export function putSheetBack(): void {
  const open = document.querySelectorAll<HTMLElement>('[data-vaul-drawer][data-state="open"]')
  const sheet = open[open.length - 1]
  if (!sheet?.style.transform) return
  requestAnimationFrame(() => {
    if (!sheet.isConnected || sheet.getAttribute("data-state") !== "open") return
    sheet.style.transition = `transform ${SETTLE}`
    sheet.style.transform = "translate3d(0,0,0)"
    // Its scrim, drawn just before it (DrawerContent).
    const scrim = sheet.previousElementSibling
    if (scrim instanceof HTMLElement && scrim.hasAttribute("data-vaul-overlay")) {
      scrim.style.transition = `opacity ${SETTLE}`
      scrim.style.opacity = "1"
    }
  })
}
