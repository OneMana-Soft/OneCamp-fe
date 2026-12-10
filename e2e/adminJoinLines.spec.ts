import { expect, test, type Locator, type Page, type Request } from "@playwright/test"
import { SAM, reviewShot, stubBackend, withStatus } from "./stubbedApp"
import { expectTouchSize } from "./touchTarget"

// Chat B28: whether a public channel of more than 20 people shows who came
// and went as lines is the workspace's chat.lines.joins_large, an admin's
// switch beside read receipts in Admin, General. It reads and saves through
// the admin policies like every policy switch. At 390 with touch and 1280
// with a mouse, light and dark, against a stubbed server.

const KEY = "chat.lines.joins_large"
const NAME = "Join and leave lines in large channels"
const policy = (value: boolean) => ({ key: KEY, kind: "bool", label: NAME, help: "", value, default: false, is_set: value })
// The door's own words for a member (middleware VerifyAdminAuthOnlyPostgres, authz.AdminOnlyMsg).
const ADMIN_ONLY = "Only admins can do this. Ask an admin."

/**
 * A frame of a moment that fades: the "Saved" tick fades from 1.6 s and is
 * gone at SAVED_MS (1.9 s), and reviewShot waits for stillness past that.
 * Shot once the tick has popped in, then checked still whole, so the frame
 * holds it.
 */
async function savedShot(page: Page, tick: Locator, name: string, theme: string) {
  await tick.evaluate((el) => Promise.all(el.getAnimations().filter((a) => (a as CSSAnimation).animationName === "saved-tick-in").map((a) => a.finished)))
  const dir = process.env.SHOTS_DIR
  if (dir) await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()?.width}-${theme}.png` })
  expect(await tick.evaluate((el) => getComputedStyle(el).opacity), "the Saved tick was whole when the frame was taken").toBe("1")
}

for (const theme of ["light", "dark"] as const) {
  for (const phone of [false, true]) {
    test.describe(`join and leave lines ${phone ? "on a phone" : "at 1280"}, ${theme}`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 900 }, colorScheme: theme })

      test("an admin turns join and leave lines on, beside read receipts", async ({ page }, testInfo) => {
        test.setTimeout(420_000)
        const saved: unknown[] = []
        let on = false
        await stubBackend(page, testInfo, {
          "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: true } },
          "/admin/settings": { msg: "ok", data: { read_receipts_enabled: true } },
          "/admin/policies": (url: URL, request: Request) => {
            if (request.method() !== "PUT") return { msg: "ok", data: [policy(on)] }
            saved.push([url.pathname, request.postDataJSON()])
            on = (request.postDataJSON() as { value: boolean }).value
            return { msg: "ok", data: policy(on) }
          },
        })
        await page.goto("/app/admin?tab=settings", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const sw = page.getByRole("switch", { name: NAME })
        await expect(sw).toHaveAttribute("aria-checked", "false", { timeout: 120_000 })
        // Its own section, right after read receipts.
        await expect(page.locator("#general-read-receipts + #general-join-lines")).toBeVisible()
        // At 1280 the "On this page" rail names it, right after read receipts.
        if (!phone) await expect(page.getByRole("navigation", { name: "On this page" }).locator('li:has([data-jump="general-read-receipts"]) + li [data-jump="general-join-lines"]')).toHaveText("Joins and leaves")
        await sw.scrollIntoViewIfNeeded()
        const said = page.locator(`[id="${await sw.getAttribute("aria-describedby")}"]`)
        await expect(said).toHaveText("Public channels over 20 people; smaller or private ones always show them.")
        expect(await said.evaluate((el) => el.scrollHeight <= el.clientHeight + 1), "the switch's words are not cut off").toBe(true)
        const row = sw.locator("xpath=ancestor::*[contains(@class,'set-row')][1]")
        if (phone) expectTouchSize((await row.boundingBox())?.height, "the join lines row under a finger")
        if (phone) await sw.tap()
        else await sw.click()
        await expect(sw).toHaveAttribute("aria-checked", "true")
        // "Saved" beside the label, framed before it fades.
        const tick = row.locator("[data-saved-tick]")
        await expect(tick).toBeVisible()
        await expect(tick).toHaveText("Saved")
        await savedShot(page, tick, `h2-join-lines-saved-${phone ? "390" : "1280"}`, theme)
        expect(saved).toEqual([[`/admin/policies/${KEY}`, { value: true }]])
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone ? 390 : 1280)
        await reviewShot(page, `h2-join-lines-on-${phone ? "390" : "1280"}`, theme)
      })

      test("says when the setting couldn't be read, with Try again, and no switch to guess at", async ({ page }, testInfo) => {
        test.setTimeout(420_000)
        let reads = 0
        await stubBackend(page, testInfo, {
          "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: true } },
          "/admin/settings": { msg: "ok", data: { read_receipts_enabled: true } },
          "/admin/policies": () => (reads++ === 0 ? withStatus(503, { msg: "Service unavailable" }) : { msg: "ok", data: [policy(true)] }),
        })
        await page.goto("/app/admin?tab=settings", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const section = page.locator("#general-join-lines")
        await expect(section.getByText(/Couldn't load the join and leave lines setting/)).toBeVisible({ timeout: 120_000 })
        await expect(page.getByRole("switch", { name: NAME })).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone ? 390 : 1280)
        await section.scrollIntoViewIfNeeded()
        await reviewShot(page, `h2-join-lines-failed-${phone ? "390" : "1280"}`, theme)
        const retry = section.getByRole("button", { name: "Try again" })
        if (phone) await retry.tap()
        else await retry.click()
        await expect(page.getByRole("switch", { name: NAME })).toHaveAttribute("aria-checked", "true", { timeout: 30_000 })
      })

      test("a refused change goes back to off and says why under the label, with no toast", async ({ page }, testInfo) => {
        test.setTimeout(420_000)
        await stubBackend(page, testInfo, {
          "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: true } },
          "/admin/settings": { msg: "ok", data: { read_receipts_enabled: true } },
          "/admin/policies": (_url: URL, request: Request) =>
            request.method() === "PUT" ? withStatus(403, { code: "admin_required", msg: ADMIN_ONLY }) : { msg: "ok", data: [policy(false)] },
        })
        await page.goto("/app/admin?tab=settings", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const sw = page.getByRole("switch", { name: NAME })
        await expect(sw).toHaveAttribute("aria-checked", "false", { timeout: 120_000 })
        await sw.scrollIntoViewIfNeeded()
        const row = sw.locator("xpath=ancestor::*[contains(@class,'set-row')][1]")
        if (phone) await sw.tap()
        else await sw.click()
        await expect(row.getByRole("status")).toHaveText(`Not saved. ${ADMIN_ONLY}`)
        await expect(row.getByText(ADMIN_ONLY, { exact: true })).toBeVisible()
        await expect(sw).toHaveAttribute("aria-checked", "false")
        await expect(page.locator(".toast-root")).toHaveCount(0)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone ? 390 : 1280)
        await reviewShot(page, `h2-join-lines-refused-${phone ? "390" : "1280"}`, theme)
      })
    })
  }
}
