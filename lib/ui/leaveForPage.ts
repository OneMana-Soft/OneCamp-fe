import { MENU_OR_DIALOG, returnFocusOnlyForKeys } from "@/lib/ui/inputModality"

/**
 * A menu row opening a page (fluid-14): focus leaves the menu as the row is
 * picked, not as the page's commit removes it (a forced style recalc there),
 * and stays off the menu's trigger. The page's heading takes it once painted:
 * the page sends "pagearrive" from its heading (components/ui/settingsPage),
 * caught here in the capture phase (it doesn't bubble), so the page needs no
 * import of this (a static edge regroups). A page gone by then sends nothing.
 */

let leftMenu: Element | null = null
let arriving = 0

// Only a page a row opened in the last 5 s, and only once.
function arrive(e: Event) {
  if (Date.now() - arriving < 5000 && e.target instanceof HTMLElement) e.target.focus({ preventScroll: true })
  arriving = 0
}

/** For a menu row opening a page: focus leaves the menu now, not as the page's commit removes it (forced style). */
export function leaveForPage(): void {
  arriving = Date.now()
  window.addEventListener("pagearrive", arrive, true)
  const el = document.activeElement
  if (!(el instanceof HTMLElement)) return
  leftMenu = el.closest(MENU_OR_DIALOG)
  el.blur()
}

/** The shell's page scroller (app/app/LayoutContent): the document itself never scrolls. */
const PAGE_SCROLLER = "[data-page-scroller]"
let pageAtTop = false

/**
 * Notes, as a menu with rows that open pages opens, whether the page under it
 * sits at its top: read there, where the menu's own placement has just laid
 * the page out, and never in a row's press; the menu's scroll lock holds the
 * page still while it is open.
 */
export function notePageTop(): void {
  pageAtTop = document.querySelector(PAGE_SCROLLER)?.scrollTop === 0
}

type Push = (href: string, options?: { scroll?: boolean }) => void

/**
 * A menu row opening the page at href, with no scroll of the router's: Next's
 * scroll on navigate read layout and style inside the new page's commit, and
 * put the page's first card at the scroller's top, below the page's own top
 * padding (46px down on Your profile). From a page at its top, the new page
 * starts there anyway (the scroller stays at 0; a #card is the page's own
 * jump, hooks/useJumpFlash). From a page scrolled down, the scroller goes to
 * its top as the new page comes in; a #card there keeps the router's scroll.
 */
export function openPage(router: { push: Push }, href: string): void {
  const still = pageAtTop
  pageAtTop = false
  leaveForPage()
  const card = href.includes("#")
  if (!still && card) router.push(href)
  else router.push(href, { scroll: false })
  if (!still && !card) toTopOnArrival(href)
}

/**
 * The page scroller to 0 in the first frame that has href's address, once:
 * Next sets the address in the new page's commit, and a frame's callbacks run
 * before it paints, so the new page is never drawn scrolled down. Nothing in
 * the press, and one look at the address a frame until then. A navigation
 * that went elsewhere, or has not come in 5 s, moves nothing.
 */
function toTopOnArrival(href: string): void {
  const to = new URL(href, location.href).pathname
  const from = location.pathname
  const until = Date.now() + 5000
  const frame = () => {
    const at = location.pathname
    if (at === to) {
      const el = document.querySelector(PAGE_SCROLLER)
      if (el) el.scrollTop = 0
    } else if (at === from && Date.now() < until) requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}

/** The menu's onCloseAutoFocus: none for a menu a row left for a page, otherwise returnFocusOnlyForKeys. */
export function returnFocusUnlessLeft(e: Event): void {
  if (leftMenu && e.target === leftMenu) {
    leftMenu = null
    e.preventDefault()
  } else returnFocusOnlyForKeys(e)
}
