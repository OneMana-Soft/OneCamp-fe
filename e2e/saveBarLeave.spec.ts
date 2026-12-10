import { expect, test, type CDPSession, type Locator, type Page, type TestInfo } from "@playwright/test"
import { SAM, stubBackend } from "./stubbedApp"
import { browserBack, pressHydrated } from "./inAppHistory"

// A SaveBar's page (Admin > Email, the invitation template) with its changes unsaved, and each way out (UXA7;
// CODE-REVIEWER-902, DESIGN-REVIEWER-9, CR 4997). Only a link's press nudges the dock, once per stretch of
// changes, and the dock then says "Save or discard to leave"; the next press asks. Back asks at once, and asks
// again after a press in the page, as a person makes one: holding a Back spends the page's history-action
// activation (HTML spec), and the press gives it back. The palette asks at once. At 1280 and 390, light and dark.

const EMAIL = { sender_email: "", invitation_email_subject: "Join us on OneCamp", invitation_email_template: "<p>Hello {{inviter_name}}</p>", has_logo: false }
const ADMIN = { ...SAM, user_is_admin: true }
const ASK = "Discard your unsaved invitation email changes?"

async function open(page: Page, testInfo: TestInfo, theme: string, phone: boolean) {
  await page.addInitScript((t) => {
    localStorage.setItem("ui-theme", t)
    localStorage.setItem("oc_keys_tip_seen", "1")
    localStorage.setItem("onecamp:demo-lead-dismissed", "1")
  }, theme)
  await stubBackend(page, testInfo, {
    "/user/profile": { msg: "ok", data: ADMIN },
    "/user/sidebarNav": { msg: "ok", data: ADMIN },
    "/admin/config/email": { msg: "ok", data: EMAIL },
    "/admin/settings": { msg: "ok", data: { has_resend_api_key: true, resend_source: "db" } },
    "/notices": { msg: "ok", data: { notices: [] } },
    "/admin/disk": { data: { available: true, level: "ok" } },
    "/admin/import/outcomes": { outcomes: [] },
    "/admin/plan": { msg: "ok", data: { plan: "free", used: 2, limit: 25, free_plan: true, locked: [], controls: [] } },
    "/admin/getAllUsersList": { msg: "ok", data: [ADMIN], has_more: false },
    "/admin/getAllAdminUsers": { msg: "ok", data: [ADMIN], has_more: false },
    "/search/unifiedSearch": { msg: "ok", data: { page: [], has_more: false } },
    "/ai/search": { msg: "ok", data: [] },
  })
  // In-app history behind the page, so Back stays in the document: the settings, then Email by the app's own link.
  await page.goto(phone ? "/app/settings" : "/app/settings/profile", { waitUntil: "domcontentloaded", timeout: 120_000 })
  if (phone) await pressHydrated(page, page.locator('a[href="/app/admin"]:visible').first(), /\/app\/admin/)
  const link = page.locator('a[href="/app/admin?tab=email-settings"]:visible').first()
  await expect(link).toBeVisible({ timeout: 45_000 })
  await pressHydrated(page, link, /tab=email-settings/)
  const subject = page.locator("#subject")
  await expect(subject).toBeVisible({ timeout: 120_000 })
  await subject.fill("Join us on OneCamp today")
  const dock = page.locator("[data-save-dock]")
  await expect(dock).toBeVisible()
  return { dock, subject, line: dock.locator("[aria-live]") }
}

async function shot(page: Page, name: string, theme: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.waitForTimeout(450)
  await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()?.width}-${theme}.png` })
}

/** Back as the browser's own button makes it (CDP's history step, browser-initiated), where Playwright's goBack is the page's. */
async function toolbarBack(cdp: CDPSession) {
  const { currentIndex, entries } = await cdp.send("Page.getNavigationHistory")
  await cdp.send("Page.navigateToHistoryEntry", { entryId: entries[currentIndex - 1].id }).catch(() => null)
}

for (const theme of ["light", "dark"] as const) {
  for (const phone of [false, true]) {
    const width = phone ? 390 : 1280
    test.describe(`a SaveBar's page at ${width}, ${theme}`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 900 }, colorScheme: theme })

      test("Back asks at once, and again after a press; a link nudges once and the dock says why; the palette asks", async ({ page }, testInfo) => {
        test.setTimeout(300_000)
        const { subject, line } = await open(page, testInfo, theme, phone)
        const here = page.url()
        const ask = page.getByRole("alertdialog", { name: ASK })
        const keep = () => (phone ? ask.getByRole("button", { name: "Keep editing" }).tap() : ask.getByRole("button", { name: "Keep editing" }).click())
        await page.evaluate(() => {
          const w = window as unknown as { told: string[]; navigation: EventTarget }
          w.told = []
          window.addEventListener("onecamp:save-nudge", () => w.told.push("nudge"))
          w.navigation.addEventListener("navigate", (e) => {
            const n = e as Event & { navigationType: string; userInitiated: boolean }
            if (n.navigationType === "traverse") w.told.push(`traverse cancelable=${n.cancelable} user=${n.userInitiated}`)
          })
        })
        const told = () => page.evaluate(() => (window as unknown as { told: string[] }).told.splice(0))

        // Back: the ask at once, no nudge.
        await browserBack(page)
        await expect(ask).toBeVisible()
        await shot(page, "savebar-back-ask", theme)
        await keep()
        await expect(ask).toHaveCount(0)
        expect(page.url()).toBe(here)
        await expect(line).toHaveText("Unsaved changes: invitation email changes")
        // A press in the page, as a person makes one, then the second Back: the ask again.
        await (phone ? subject.tap() : subject.click())
        await page.keyboard.type("!")
        await browserBack(page)
        await expect(ask).toBeVisible()
        await keep()
        expect(page.url()).toBe(here)
        // The browser's own Back (CDP, browser-initiated), after a press: asked too.
        const cdp = await page.context().newCDPSession(page)
        await (phone ? subject.tap() : subject.click())
        await toolbarBack(cdp)
        await expect(ask).toBeVisible()
        await keep()
        expect(page.url()).toBe(here)
        const backs = await told()
        console.log(`BACKS ${width} ${theme}: ${backs.join(" | ")}`)
        expect(backs.filter((t) => t === "nudge")).toHaveLength(0)

        // A link's press: the nudge, once, and the dock says why; the next press asks.
        const out: Locator = phone ? page.getByRole("link", { name: "Home", exact: true }).last() : page.locator('a[href="/app"]:visible').first()
        const press = () => (phone ? out.tap() : out.click())
        await press()
        await expect(line).toHaveText("Save or discard to leave: invitation email changes")
        await expect(ask).toHaveCount(0)
        expect(page.url()).toBe(here)
        await shot(page, "savebar-after-nudge", theme)
        await press()
        await expect(ask).toBeVisible()
        await shot(page, "savebar-link-ask", theme)
        await keep()
        expect(await told()).toEqual(["nudge"])

        // The palette: the ask at once.
        const palette = page.getByRole("dialog", { name: "Search, jump, or ask" })
        await page.keyboard.press("ControlOrMeta+k")
        await expect(palette).toBeVisible({ timeout: 30_000 })
        await palette.locator("[cmdk-input]").fill("Home")
        const item = palette.locator("[cmdk-item]").filter({ hasText: /^Home/ }).first()
        await expect(item).toBeVisible()
        await (phone ? item.tap() : item.click())
        await expect(ask).toBeVisible()
        await shot(page, "savebar-palette-ask", theme)
        await (phone ? ask.getByRole("button", { name: "Discard" }).tap() : ask.getByRole("button", { name: "Discard" }).click())
        await expect(page).not.toHaveURL(here)
        expect(await told()).toEqual([])
      })
    })
  }
}
