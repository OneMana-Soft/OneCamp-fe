/**
 * Marks a scroller data-more-above and data-more-below while it has more to
 * show that way, so the overlay layout's header and footer draw a hairline
 * only then (app/overlay.css 4). Returns the undo, so it is a ref callback too.
 */
export function watchMore(el: HTMLElement | null): (() => void) | undefined {
  if (!el) return undefined
  const measure = () => {
    el.toggleAttribute("data-more-above", el.scrollTop > 0)
    el.toggleAttribute("data-more-below", el.scrollTop + el.clientHeight < el.scrollHeight - 1)
  }
  el.addEventListener("scroll", measure, { passive: true })
  if (typeof ResizeObserver === "undefined") {
    measure()
    return () => el.removeEventListener("scroll", measure)
  }
  // Measured first by the observer, whose first call comes after the
  // browser's own layout and before the frame paints, so the marks are there
  // on the first frame and reading the sizes costs no layout. Measured here,
  // in a ref callback, it made the browser lay the page out (and work out its
  // styles, for the display below) inside React's commit (fluid-02, the
  // Inbox's list on a phone).
  let box: Element | null | undefined
  const ro = new ResizeObserver(() => {
    if (box === undefined) {
      // What it holds: a sheet's base draws no box (display: contents), so what is in it.
      const content = el.firstElementChild
      box = content && getComputedStyle(content).display === "contents" ? content.firstElementChild : content
      if (box) ro.observe(box)
    }
    measure()
  })
  ro.observe(el)
  return () => {
    el.removeEventListener("scroll", measure)
    ro.disconnect()
  }
}
