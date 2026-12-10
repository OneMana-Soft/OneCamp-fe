import { flashCard, linked } from "./useJumpFlash"

/**
 * What the person does that takes the page over, so the watch lets go of it.
 * pointerdown: taking the scrollbar fires none of the others.
 */
const TAKE_OVER = ["wheel", "touchstart", "keydown", "pointerdown"] as const

/** Ends the last watch: a jump watches for one card at a time. */
let release = () => {}

/**
 * Watches for a linked card that wasn't there when the page looked
 * (hooks/useJumpFlash). Its code and data load on their own, and a section may
 * wait for its own read: the admins' notice links to the earlier imports'
 * section, which draws once its read answers. It is looked for every 250 ms
 * and landed the first time it is there, once. The watch lets go once the
 * person takes the page over (a read that answers late can't pull the page
 * from under them), once the link names another card, and after half a
 * minute. Returns its stop.
 *
 * It is also landed in the commit that draws it, before that frame paints: a
 * section that waits for the page's first paint (lib/ui/afterPaint) comes a
 * frame after the page, and the first look, a quarter of a second on, left
 * the page's top on screen for most of that quarter, long enough for a wheel,
 * a key or a press to drop the jump (CODE-REVIEWER-842). A card that drew
 * while this code was on its way lands as the watch starts.
 */
export function watch(id: string): () => void {
  release()
  let looks = 0
  let timer: number | undefined
  // Lands the card if it is there; true too once the link names another card.
  const done = () => linked() !== id || flashCard(id)
  // Told of every change to the page's tree, before the frame that shows it.
  const seen = new MutationObserver(() => {
    if (done()) stop()
  })
  const stop = () => {
    window.clearTimeout(timer)
    seen.disconnect()
    for (const type of TAKE_OVER) window.removeEventListener(type, stop, true)
  }
  const look = () => {
    if (done() || ++looks >= 120) stop()
    else timer = window.setTimeout(look, 250)
  }
  // In the capture phase, so a key or a press that a component keeps to
  // itself still counts.
  for (const type of TAKE_OVER) window.addEventListener(type, stop, { capture: true, passive: true })
  seen.observe(document.body, { childList: true, subtree: true })
  timer = window.setTimeout(look, 250)
  release = stop
  if (done()) stop()
  return stop
}
