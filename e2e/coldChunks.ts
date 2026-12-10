import type { Page } from "@playwright/test"

/**
 * A truly cold open: the open More menu's own chunk (the one holding its mark, data-more-menu) is held
 * from before the page loads, whoever asks for it first (the rows' hidden toolbar build, a list's first
 * quiet moment), until release(), and comes `ms` after that. So a press made before release() finds it
 * still on its way, as on a slow first visit. Every other script comes as it is. (Holding every chunk
 * from a moment on came too late for that: the rows had fetched the menu ahead at their first idle moment.)
 */
export const holdOpenMenu = (page: Page, ms = 1500) => holdChunk(page, "data-more-menu", ms)

/**
 * Holds the chunk whose code holds `mark` (as holdOpenMenu does the open menu's) from before the page loads
 * until release(), and lets it come `ms` after that. `asked` settles once the page has asked for it, so a
 * key pressed after it finds the chunk on its way.
 * A spec that holds a chunk unroutes in its afterEach (page.unrouteAll, ignoreErrors): a script the app
 * fetches ahead while idle can still be on its way as the test ends.
 */
export async function holdChunk(page: Page, mark: string, ms = 1500) {
  let release = () => {}
  let ask = () => {}
  const released = new Promise<void>((r) => (release = r))
  const asked = new Promise<void>((r) => (ask = r))
  await page.route(/\/_next\/static\/chunks\/.+\.js(\?|$)/, async (route) => {
    try {
      const response = await route.fetch()
      const body = await response.text()
      if (body.includes(mark)) {
        ask()
        await released
        await new Promise((r) => setTimeout(r, ms))
      }
      await route.fulfill({ response, body })
    } catch (e) {
      // A chunk still on its way when the test ends and closes the page: nobody is left to hand it to
      // (this failed a passed row once, route.fetch "Target page ... has been closed"). Anything else is real.
      if (page.isClosed() || /has been closed/.test(String(e))) return
      throw e
    }
  })
  return { release, asked }
}

/**
 * Watches for the next menu to be drawn and keeps how many rows (data-action)
 * its first drawn frame held: a menu that first draws empty and fills later
 * keeps 0. Read it with firstMenuRows; menuWaited says how long after
 * markPress that frame came.
 */
export async function watchFirstMenu(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __firstMenuRows?: number; __firstMenuAt?: number }
    delete w.__firstMenuRows
    delete w.__firstMenuAt
    const seen = new MutationObserver(() => {
      const menu = document.querySelector('[role="menu"]')
      if (!menu) return
      w.__firstMenuRows = menu.querySelectorAll("[data-action]").length
      w.__firstMenuAt = performance.now()
      seen.disconnect()
    })
    seen.observe(document.body, { childList: true, subtree: true })
  })
}

export const firstMenuRows = (page: Page) => page.evaluate(() => (window as unknown as { __firstMenuRows?: number }).__firstMenuRows)

/** Notes the moment just before the press that opens the menu. */
export const markPress = (page: Page) => page.evaluate(() => void ((window as unknown as { __pressAt?: number }).__pressAt = performance.now()))

/**
 * How long the first drawn menu came after markPress, in ms. A menu whose chunk
 * was already here draws within a frame or two of the press; one pressed while
 * its chunk was held on its way (holdOpenMenu) waits for it: the open was cold.
 */
export const menuWaited = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __pressAt?: number; __firstMenuAt?: number }
    return w.__firstMenuAt === undefined || w.__pressAt === undefined ? undefined : w.__firstMenuAt - w.__pressAt
  })

/** Over this, a press found the menu's chunk not yet here (a held chunk is 1500 ms late; a warm open is a frame or two). */
export const COLD_WAIT_MS = 300
