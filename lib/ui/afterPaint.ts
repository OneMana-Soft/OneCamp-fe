import { startTransition, useEffect, useState, useSyncExternalStore, type ReactNode } from "react"

/**
 * False until a frame has painted after the first render where `armed`
 * holds, then true for good (a transition). Only react: lazy chunks use it.
 */
export function useAfterPaint(armed: boolean): boolean {
  const [painted, setPainted] = useState(false)
  useEffect(() => {
    if (!armed || painted) return
    let task = 0
    // A frame's callback runs before it paints; a task it queues, after.
    const frame = requestAnimationFrame(() => {
      task = window.setTimeout(() => startTransition(() => setPainted(true)))
    })
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(task)
    }
  }, [armed, painted])
  return painted
}

/**
 * Its children once the frame that first drew it has painted, and `room` until
 * then (fluid-14): a page draws what its first screen needs in the commit that
 * opens it, and what lies below that once it is on screen. Only this draws
 * again when the frame has painted, as the children are the page's own
 * elements, so nothing around it draws twice; `room` holds the children's
 * place, so nothing below the first screen jumps when they come.
 *
 * A link that names one of the ids in `holds` (a deep link, a settings search
 * hit: `#<id>`) draws the children at once, in the commit that opens the page,
 * for that open only: who asked for a part below the first screen sees it as
 * the page appears, landed on, and every other open keeps the wait. `holds`
 * names the ids inside the children a link can land on, as they aren't drawn
 * to be looked for (fluid-14 deep-link round).
 */
export function AfterPaint({ children, room = null, holds = [] }: { children: ReactNode; room?: ReactNode; holds?: readonly string[] }): ReactNode {
  // Read in the render that opens it, so a linked page draws whole in its first commit and the jump finds its card
  // in that commit's effects (hooks/useJumpFlash), as when the page drew whole. Drawn from an effect instead, the
  // jump looked first (React runs a commit's effects before the next render), missed, and the card waited for the
  // watch's code. Never on the server, which can't see a #fragment: a page drawn there hydrates with its room, as
  // the server drew it, and draws its children right after.
  const linked = useSyncExternalStore(staysPut, () => linksTo(holds), notLinked)
  return useAfterPaint(true) || linked ? children : room
}

// Only the render that opens it needs the #fragment: once the frame has painted, the children are drawn anyway.
const staysPut = () => () => {}
const notLinked = () => false

/**
 * Whether the address's #fragment names one of `ids`, decoded as the jump
 * reads it (hooks/useJumpFlash's linked; not imported from there, as the
 * task panel's chunk takes this file for useAfterPaint and would take the
 * jump's code with it). None that can't be read.
 */
function linksTo(ids: readonly string[]): boolean {
  if (!ids.length) return false
  try {
    return ids.includes(decodeURIComponent(window.location.hash.slice(1)))
  } catch {
    return false
  }
}
