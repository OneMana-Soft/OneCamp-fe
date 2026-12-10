import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"
import { CALENDAR_READS, SAM, stubBackend, withStatus } from "./stubbedApp"

// gcal-8 H3w, your change kept: Google's later change replaced the owner's
// title; the card says so in place, Keep mine puts it back (the POST goes,
// the notice goes, the card shows yours), Dismiss leaves Google's, a 404
// says it was already sorted; the Calendars panel (the phone's calendar
// options) counts it and opens the list. With SHOTS_DIR set, a frame each.

const NOW = new Date(2026, 9, 21, 8, 0)
const at = (h: number) => new Date(2026, 9, 21, h, 0).toISOString()
const EV = "e7a1c0de-0000-4000-8000-000000000001"
const CONFLICT = {
  id: "c0ffee00-0000-4000-8000-000000000001",
  event_uuid: EV,
  provider: "google",
  losing: { title: "Planning", start: { at: at(10) }, end: { at: at(11) }, all_day: false, location: "", notes: "" },
  created_at: NOW.toISOString(),
}

async function open(page: Page, testInfo: TestInfo, answer: "ok" | "404" = "ok") {
  const s = { title: "Planning, Google's", open: true, posts: [] as string[] }
  await page.clock.setFixedTime(NOW)
  await stubBackend(page, testInfo, {
    ...CALENDAR_READS,
    "/integration/google-calendar/status": { msg: "ok", data: { isConnected: true, accountEmail: "sam@gmail.com" } },
    "/calendar/sync/google": { msg: "ok", data: { provider: "google", account: "sam@gmail.com", state: "synced", progress: 100, moved: 12, unchanged: 0, last_synced_at: NOW.toISOString() } },
    "/calendar/sync/microsoft": { msg: "ok", data: { provider: "microsoft", state: "none", progress: 0, moved: 0, unchanged: 0, available: false } },
    "/user/assignedTaskList": { msg: "ok", data: { user_tasks: [] } },
    "/event/bookingPages": { msg: "ok", data: [] },
    "/event/getEvents": () => ({
      msg: "ok",
      data: [{ event_uuid: EV, event_title: s.title, event_start_time: at(10), event_end_time: at(11), event_created_by: SAM, event_participants: [] }],
    }),
    "/calendar/sync/conflicts": (url: URL, request: Request) => {
      if (request.method() === "POST") {
        s.posts.push(url.pathname)
        if (answer === "404") {
          s.open = false
          return withStatus(404, { msg: "no such conflict" })
        }
        s.open = false
        if (url.pathname.endsWith("/keep")) s.title = "Planning"
        return url.pathname.endsWith("/keep") ? { msg: "ok", data: { id: EV, title: s.title } } : withStatus(204, "")
      }
      return { msg: "ok", data: { conflicts: s.open ? [CONFLICT] : [] } }
    },
  })
  await page.goto("/app/calendar?date=2026-10-21&view=week", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.locator(`[data-hue-block][data-event-uuid="${EV}"]`).first()).toBeVisible({ timeout: 240_000 })
  return s
}

async function shot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.waitForTimeout(450)
  await page.screenshot({ path: `${dir}/g8h3w-${page.viewportSize()?.width}-${name}.png` })
}

async function noSidewaysScroll(page: Page) {
  const width = page.viewportSize()!.width
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
}

async function tapTargets(page: Page, scope: string) {
  if (page.viewportSize()!.width > 400) return
  for (const b of await page.locator(`${scope} button`).all()) {
    const box = await b.boundingBox()
    if (box) expect(box.height, await b.innerText()).toBeGreaterThanOrEqual(44)
  }
}

const notice = (page: Page) => page.locator(`[data-sync-conflict="${CONFLICT.id}"]`)

for (const size of [
  { name: "390 touch", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: "light" as const } },
  { name: "1280", use: { viewport: { width: 1280, height: 900 }, colorScheme: "light" as const } },
]) {
  test.describe(`a change of yours Google replaced, at ${size.name}`, () => {
    test.use(size.use)

    test("the card says so, and Keep mine puts yours back", async ({ page }, testInfo) => {
      test.setTimeout(420_000)
      const s = await open(page, testInfo)
      await page.locator(`[data-hue-block][data-event-uuid="${EV}"]`).first().click()
      await expect(notice(page)).toBeVisible({ timeout: 20_000 })
      await expect(notice(page).getByText("Google's change replaced yours")).toBeVisible()
      await expect(notice(page).getByText("Yours was: Planning", { exact: true })).toBeVisible()
      await noSidewaysScroll(page)
      await tapTargets(page, `[data-sync-conflict="${CONFLICT.id}"]`)
      await shot(page, "1-notice")
      await notice(page).getByRole("button", { name: "Keep mine" }).click()
      await expect(notice(page)).toHaveCount(0, { timeout: 20_000 })
      expect(s.posts).toEqual([`/calendar/sync/conflicts/${CONFLICT.id}/keep`])
      await expect(page.getByRole("heading", { name: "Planning", exact: true })).toBeVisible({ timeout: 20_000 })
    })

    test("Dismiss leaves Google's, and the notice goes", async ({ page }, testInfo) => {
      test.setTimeout(420_000)
      const s = await open(page, testInfo)
      await page.locator(`[data-hue-block][data-event-uuid="${EV}"]`).first().click()
      await notice(page).getByRole("button", { name: "Dismiss" }).click({ timeout: 20_000 })
      await expect(notice(page)).toHaveCount(0, { timeout: 20_000 })
      expect(s.posts).toEqual([`/calendar/sync/conflicts/${CONFLICT.id}/dismiss`])
      await expect(page.getByRole("heading", { name: "Planning, Google's" })).toBeVisible()
    })

    test("one already sorted says so, then goes", async ({ page }, testInfo) => {
      test.setTimeout(420_000)
      await open(page, testInfo, "404")
      await page.locator(`[data-hue-block][data-event-uuid="${EV}"]`).first().click()
      await notice(page).getByRole("button", { name: "Keep mine" }).click({ timeout: 20_000 })
      await expect(notice(page).getByText("That's already been sorted.")).toBeVisible()
      await expect(notice(page)).toHaveCount(0, { timeout: 20_000 })
    })

    test("the Calendars panel counts it and opens the list", async ({ page }, testInfo) => {
      test.setTimeout(420_000)
      const phone = page.viewportSize()!.width < 400
      const s = await open(page, testInfo)
      await page.getByRole("button", phone ? { name: "Calendar options" } : { name: /^Calendars/ }).click({ timeout: 60_000 })
      const line = page.getByRole("button", { name: "Google replaced 1 of your changes" })
      await expect(line).toBeVisible({ timeout: 20_000 })
      await line.click()
      const list = page.locator('[data-sync-conflicts="google"]')
      await expect(list.getByRole("heading", { name: "Changes Google replaced" })).toBeVisible({ timeout: 20_000 })
      await expect(list.getByText(/^Yours was: Planning · /)).toBeVisible()
      await noSidewaysScroll(page)
      await tapTargets(page, `[data-sync-conflict="${CONFLICT.id}"]`)
      await shot(page, "2-list")
      await list.getByRole("button", { name: "Keep mine" }).click()
      await expect(list.locator("[data-sync-conflict]")).toHaveCount(0, { timeout: 20_000 })
      expect(s.posts).toEqual([`/calendar/sync/conflicts/${CONFLICT.id}/keep`])
    })
  })
}
