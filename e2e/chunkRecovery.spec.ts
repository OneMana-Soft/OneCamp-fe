import { expect, test, type Page, type Route, type TestInfo } from "@playwright/test"
import { stubBackend } from "./stubbedApp"

// lib/chunkRecovery (V-64, 29 Oct): a file of the app's code that fails to
// load reloads the page only when the server says it is gone (a deploy since
// the page loaded). With the network dead, while the device still says it is
// online, the page stays, and what is being typed stays with it.

const CH = "c0ffee00-0000-4000-8000-0000000000e5"
/** A file of the app's code the server doesn't have: an old build's, after a deploy. */
const OLD_BUILD_FILE = "/_next/static/chunks/v64-from-an-old-build.js"
const WORDS = "Still here after the network went."

async function openChannel(page: Page, testInfo: TestInfo) {
  await stubBackend(page, testInfo, {
    "/ch/channelBasicInfo": {
      msg: "ok",
      channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_member: true, ch_is_admin: false, ch_deleted_at: "0001-01-01T00:00:00Z", ch_member_count: 3 },
    },
  })
  await page.goto(`/app/channel/${CH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const composer = page.locator("[contenteditable='true']").last()
  await expect(composer).toBeVisible({ timeout: 90_000 })
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {})
  return composer
}

/** The page asks for a file of its code now, as a lazy part does. */
const askForCode = (page: Page) =>
  page.evaluate((src) => {
    const s = document.createElement("script")
    s.src = src
    document.head.appendChild(s)
  }, OLD_BUILD_FILE)

/**
 * Counts the page's reloads: each time it asks the server for its document again. Not framenavigated: that fires for
 * history.replaceState too, which Next's app router calls as it hydrates, so one reload counted twice (v64green1).
 */
function countReloads(page: Page) {
  const seen = { n: 0 }
  page.on("request", (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) seen.n++
  })
  return seen
}

test.describe("a deploy since the page loaded", () => {
  test.use({ viewport: { width: 1280, height: 860 } })

  test("a file the server says is gone reloads the page once, onto the build it serves", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const composer = await openChannel(page, testInfo)
    const reloads = countReloads(page)
    await askForCode(page)
    await expect.poll(() => reloads.n, { timeout: 20_000 }).toBe(1)
    await expect(composer).toBeVisible({ timeout: 90_000 })
    // The same failure again, within the guard: no loop.
    await askForCode(page)
    await page.waitForTimeout(6_000)
    expect(reloads.n).toBe(1)
  })
})

// E2ERACE-1 (HOUSE-1, 9 Dec): a file that failed before the load event counted as a boot file whatever asked for it,
// so a network drop during a slow first load failed an idle warm-up chunk too, and once the network was back (the
// probe finding the file there after all) the page reloaded. A boot file is one of the page's own tags, the ones its
// HTML came with (CR-82): one of those, failed and there after all, still reloads, since the page can't run without it.
test.describe("a slow first load whose network drops for a moment", () => {
  test.use({ viewport: { width: 1280, height: 860 } })
  const channel = (page: Page, testInfo: TestInfo) =>
    stubBackend(page, testInfo, {
      "/ch/channelBasicInfo": {
        msg: "ok",
        channel_info: { ch_uuid: CH, ch_name: "launch", ch_is_member: true, ch_is_admin: false, ch_deleted_at: "0001-01-01T00:00:00Z", ch_member_count: 3 },
      },
    })
  /**
   * The page's own scripts, answered only once `open` is called: the load event waits for them. Async, they hold
   * neither the parser nor the early script; a held stylesheet held the early script too (a script waits for the
   * stylesheets above it).
   */
  async function holdLoad(page: Page) {
    let open = () => {}
    const opened = new Promise<void>((r) => (open = r))
    await page.route((u) => /\/_next\/static\/chunks\/.*\.js$/.test(u.pathname) && !u.search, async (route) => {
      await opened
      await route.fallback()
    })
    return open
  }

  test("a warm-up chunk that failed then never reloads the page", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await channel(page, testInfo)
    const letLoad = await holdLoad(page)
    // The chunk's first ask is dropped by the network; the probe after it finds the file there.
    const asks: string[] = []
    await page.route((u) => u.search === "?warm-up", (route) => {
      asks.push(route.request().method())
      return asks.length === 1 ? route.abort("internetdisconnected") : route.fallback()
    })
    const reloads = countReloads(page)
    await page.goto(`/app/channel/${CH}`, { waitUntil: "commit", timeout: 120_000 })
    // Polled by time: a page still loading may draw no frame, so a poll by animation frame may never run.
    await page.waitForFunction(() => "__ocChunk" in window && !!document.querySelector('script[src*="/_next/static/chunks/"]'), undefined, { polling: 100, timeout: 60_000 })
    expect(await page.evaluate(() => document.readyState), "the page still loading").not.toBe("complete")
    // As the bundler's loader warms a lazy piece: a script it makes, for a file of the build.
    await page.evaluate(() => {
      const own = document.querySelector<HTMLScriptElement>('script[src*="/_next/static/chunks/"]')!
      const s = document.createElement("script")
      s.src = `${own.src.split("?")[0]}?warm-up`
      document.head.appendChild(s)
    })
    await expect.poll(() => asks.length, { timeout: 20_000 }).toBe(2)
    expect(asks[1], "the probe").toBe("HEAD")
    letLoad()
    await page.waitForFunction(() => document.readyState === "complete", undefined, { polling: 100, timeout: 60_000 })
    await page.waitForTimeout(3_000)
    expect(reloads.n, "the page's one load, and no reload").toBe(1)
  })

  test("one of the page's own files that failed then, there after all, reloads it once", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    await channel(page, testInfo)
    // The page's first stylesheet's first ask is dropped (once the early script has run); every ask after is answered.
    let dropped = ""
    await page.route((u) => /\/_next\/static\/.*\.css$/.test(u.pathname), async (route) => {
      if (dropped) return route.fallback()
      dropped = route.request().url()
      await new Promise((r) => setTimeout(r, 500))
      return route.abort("internetdisconnected")
    })
    const reloads = countReloads(page)
    await page.goto(`/app/channel/${CH}`, { waitUntil: "commit", timeout: 120_000 })
    await expect.poll(() => reloads.n, { timeout: 30_000 }).toBe(2)
    await expect(page.locator("[contenteditable='true']").last()).toBeVisible({ timeout: 90_000 })
    await page.waitForTimeout(3_000)
    expect(reloads.n, "once").toBe(2)
  })
})

for (const [form, use] of [
  ["computer", { viewport: { width: 1280, height: 860 } }],
  ["phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const) {
  test.describe(`a chat composer while the network is dead (${form})`, () => {
    test.use(use)

    test("keeps what is typed: a file that fails then is the network, and the page stays", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const composer = await openChannel(page, testInfo)
      const reloads = countReloads(page)
      const dead = (route: Route) => route.abort("internetdisconnected")
      await page.route("**/*", dead)
      expect(await page.evaluate(() => navigator.onLine), "the device still says it is online").toBe(true)
      if (form === "phone") await composer.tap()
      else await composer.click()
      await askForCode(page)
      await page.keyboard.type(WORDS, { delay: 15 })
      // Longer than the probe's 4 s.
      await page.waitForTimeout(6_000)
      expect(reloads.n, "the page never reloaded").toBe(0)
      await expect(composer).toContainText(WORDS)
      await page.unroute("**/*", dead)
    })
  })
}
