import { expect, test, type Page } from "@playwright/test"

import { SAM, logFailures, stubBackend, tidy } from "./stubbedApp"

// The phone's top bar title on the large title's pages (PHONE-HEADER-1, 7 Dec 2026). Channels, DMs and Inbox open
// on a large title, and the bar's own title waits, at opacity 0, until the large one has scrolled up under the
// bar. Arriving on one of them in the app, the bar's title faded IN over the large one (the title's push, pop or tab
// motion ended on opacity 1 and outranked the page's hold), then went out on the motion's last frame, and came back
// only once the page was scrolled: "the page title flashes but reappears after a certain scroll". From one of them
// scrolled past its large title, the next one's first frame drew its bar title at full too (the page left's answer).
//
// These sample the bar's title on every frame (requestAnimationFrame, from the document's start), from each
// navigation until it settles and through a scroll down past the large title and back: on a large page the bar's
// title never rises while it is held, and is at 0 on the page's first frame; past the large title it comes in, and
// at the top again it is gone. The bar itself never moves. A pushed page's first frame already has its motion.

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

const ANSWERS = {
  "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [] } },
  "/ch/userActiveChannelsWithLatestPost": { msg: "ok", channels_list: [] },
  "/dm/getLatestChatList": { msg: "ok", data: { ...SAM, user_dms: [] } },
  "/activity/unified": { msg: "ok", data: { has_more: false, activities: [] } },
  "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
  "/activity/seen": { msg: "ok" },
  "/later": { msg: "ok", data: { items: [] } },
}

/** One frame: where, the bar's title, the bar, the scroller. */
interface Frame {
  t: number
  path: string
  /** The bar's title: opacity, running animations, text. */
  op: number
  anims: number
  text: string
  large: boolean
  /** data-large-passed on the bar: "true", "false" or "" (not yet known, or not a large page). */
  passed: string
  barTop: number
  barHeight: number
  scroll: number
}

const PROBE = () => {
  const w = window as unknown as { __frames: unknown[] }
  w.__frames = []
  const tick = () => {
    const bar = document.querySelector<HTMLElement>("[data-phone-topbar]")
    const title = document.querySelector<HTMLElement>("[data-phone-bar] > :nth-child(2)")
    const scroller = document.querySelector<HTMLElement>("main[data-app-scroller]")
    if (bar && title && scroller) {
      const r = bar.getBoundingClientRect()
      w.__frames.push({
        t: performance.now(),
        path: location.pathname,
        op: Number(getComputedStyle(title).opacity),
        anims: title.getAnimations().length,
        text: (title.textContent || "").trim(),
        large: bar.dataset.large === "true",
        passed: bar.dataset.largePassed ?? "",
        barTop: r.top,
        barHeight: r.height,
        scroll: scroller.scrollTop,
      })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const frames = (page: Page): Promise<Frame[]> =>
  page.evaluate(() => {
    const w = window as unknown as { __frames: Frame[] }
    const f = w.__frames
    w.__frames = []
    return f
  })

/** Lets `n` frames go by. */
const frameBy = (page: Page, n: number) =>
  page.evaluate(
    (n) =>
      new Promise<void>((done) => {
        let left = n
        const next = () => (--left <= 0 ? done() : requestAnimationFrame(next))
        requestAnimationFrame(next)
      }),
    n,
  )

/** The scroller moved a few px a frame, as a thumb takes it, to `to`. */
const scrollTo = (page: Page, to: number) =>
  page.evaluate(
    (to) =>
      new Promise<void>((done) => {
        const el = document.querySelector<HTMLElement>("main[data-app-scroller]")!
        const step = () => {
          const at = el.scrollTop
          if (Math.abs(at - to) < 1) return done()
          el.scrollTop = at + Math.sign(to - at) * Math.min(5, Math.abs(to - at))
          if (el.scrollTop === at) return done()
          requestAnimationFrame(step)
        }
        requestAnimationFrame(step)
      }),
    to,
  )

const tabs = (page: Page) => page.getByRole("navigation", { name: "Primary" })
const tab = (page: Page, name: string) => tabs(page).getByRole("link", { name, exact: true })

/** The frames on `path` after a navigation to it, the first one the page's first frame. */
function on(fs: Frame[], path: string): Frame[] {
  const i = fs.findIndex((f) => f.path === path)
  return i < 0 ? [] : fs.slice(i).filter((f) => f.path === path)
}

/** What went wrong on a large page: its bar title shown on arrival (the frames start with the page's first), or rising while held. */
function heldWrongly(fs: Frame[], arrival = true): string[] {
  const out: string[] = []
  fs.forEach((f, i) => {
    if (!f.large) return
    const prev = fs[i - 1]
    const at = `${Math.round(f.t - fs[0].t)}ms "${f.text}" ${f.op.toFixed(2)} (passed "${f.passed}", scroll ${f.scroll})`
    // Its first frame: held, unless the page lands past its large title (a Back to where it was left).
    if (arrival && i === 0 && f.scroll < 33 && f.op > 0.02) out.push(`first frame shows the bar's title: ${at}`)
    // Held, the title only ever goes down (the fade out as the large title comes back is the design).
    if (i > 0 && f.passed !== "true" && f.op > prev.op + 0.01) out.push(`the held title rises: ${at}`)
  })
  return out
}

function steadyBar(fs: Frame[]): string[] {
  const moved = fs.filter((f) => f.barTop !== fs[0].barTop || f.barHeight !== fs[0].barHeight)
  return moved.map((f) => `${f.path} bar at ${f.barTop}+${f.barHeight}, was ${fs[0].barTop}+${fs[0].barHeight}`)
}

// Each theme, and one leg under reduced motion. There the title has no motion of its own (phoneTransition.ts), and the
// bar's own 180ms fade, which ran as a page arrived on a large title, was all of the flash: "Inbox" drawn at full for
// two frames from Home, "Direct messages" for one from Channels scrolled past its title (PHONE-HEADER-1's live probe).
const LEGS = [
  { theme: "light", reduced: false },
  { theme: "dark", reduced: false },
  { theme: "light", reduced: true },
] as const

for (const { theme, reduced } of LEGS) {
  test.describe(`the bar's title on a large title's page, ${theme}${reduced ? ", reduced motion" : ""}`, () => {
    test.beforeEach(async ({ page }, testInfo) => {
      logFailures(page)
      if (reduced) await page.emulateMedia({ reducedMotion: "reduce" })
      await page.addInitScript((t) => localStorage.setItem("ui-theme", t), theme)
      await page.addInitScript(PROBE)
      await stubBackend(page, testInfo, ANSWERS)
      await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page", { timeout: 60_000 })
      await tidy(page)
      await frameBy(page, 10)
    })

    test("stays held as the page comes in by its tab, by Back and from another large page, and comes in only past the large title", async ({ page }) => {
      // Home to Inbox by its tab.
      await frames(page)
      await tab(page, "Inbox").tap()
      await expect(page).toHaveURL(/\/app\/inbox(\?|$)/)
      await expect(page.locator("[data-large-title]")).toHaveText("Inbox")
      await frameBy(page, 30)
      let fs = await frames(page)
      const inbox = on(fs, "/app/inbox")
      expect(inbox.length, "frames on the Inbox").toBeGreaterThan(20)
      expect(heldWrongly(inbox), "Home to Inbox by its tab").toEqual([])
      expect(inbox.at(-1)!.op, "the Inbox at rest").toBe(0)

      // Down past the large title: the bar's title comes in. Back to the top: it is gone again.
      const range = await page.locator("main[data-app-scroller]").evaluate((el) => el.scrollHeight - el.clientHeight)
      expect(range, "the scroller takes the large title up under the bar").toBeGreaterThanOrEqual(40)
      await scrollTo(page, 50)
      await expect.poll(async () => (await frames(page).then((f) => f.at(-1)))?.op ?? -1, { message: "the bar's title past the large one" }).toBe(1)
      await scrollTo(page, 0)
      await frameBy(page, 20)
      fs = await frames(page)
      expect(heldWrongly(fs, false), "scrolling back up").toEqual([])
      expect(fs.at(-1)!.op, "at the top again").toBe(0)

      // The Inbox past its large title, then DMs by its tab: DMs opens on its own answer, not the Inbox's.
      await scrollTo(page, 50)
      await expect.poll(async () => (await frames(page).then((f) => f.at(-1)))?.passed).toBe("true")
      await frames(page)
      await tab(page, "Direct messages").tap()
      await expect(page).toHaveURL(/\/app\/chat(\?|$)/)
      await frameBy(page, 30)
      fs = await frames(page)
      const dms = on(fs, "/app/chat")
      expect(dms.length, "frames on DMs").toBeGreaterThan(20)
      expect(heldWrongly(dms), "the Inbox scrolled, then DMs by its tab").toEqual([])
      expect(dms.at(-1)!.op, "DMs at rest").toBe(0)

      // DMs to Home, and Back: the pop lands on DMs held.
      await tab(page, "Home").tap()
      await expect(page).toHaveURL(/\/app\/home(\?|$)/)
      await frameBy(page, 30)
      await frames(page)
      await page.goBack()
      await expect(page).toHaveURL(/\/app\/chat(\?|$)/)
      await frameBy(page, 30)
      fs = await frames(page)
      expect(heldWrongly(on(fs, "/app/chat")), "Back to DMs").toEqual([])

      // Channels by its tab, from DMs: one large page to another.
      await tab(page, "Channels").tap()
      await expect(page).toHaveURL(/\/app\/channel(\?|$)/)
      await frameBy(page, 30)
      fs = await frames(page)
      const channels = on(fs, "/app/channel")
      expect(heldWrongly(channels), "DMs to Channels by its tab").toEqual([])
      expect(channels.at(-1)!.op, "Channels at rest").toBe(0)
      expect(steadyBar(fs), "the bar holds still").toEqual([])
    })

    test("a pushed page's title is in its motion from the page's first frame, and ends shown", async ({ page }) => {
      await frames(page)
      await page.evaluate(() => (window as unknown as { next: { router: { push: (p: string) => void } } }).next.router.push("/app/later"))
      await expect(page).toHaveURL(/\/app\/later(\?|$)/)
      await frameBy(page, 30)
      const fs = await frames(page)
      const later = on(fs, "/app/later")
      expect(later.length, "frames on Later").toBeGreaterThan(20)
      if (reduced) {
        // No motion for the title under reduced motion: it is at rest from the page's first frame, and stays.
        const moved = later.filter((f) => f.anims > 0 || f.op !== 1).map((f) => `${Math.round(f.t - later[0].t)}ms ${f.op} ${f.anims}`)
        expect(moved, "Later's title under reduced motion").toEqual([])
      } else {
        // Never drawn at rest before its motion has started (a blink: full, then the motion's 0).
        expect(later[0].anims > 0 || later[0].op <= 0.02, `Later's first frame: "${later[0].text}" ${later[0].op}, ${later[0].anims} animations`).toBe(true)
      }
      expect(later.at(-1)!.op, "Later's title at rest").toBe(1)
      expect(steadyBar(fs), "the bar holds still").toEqual([])
    })
  })
}
