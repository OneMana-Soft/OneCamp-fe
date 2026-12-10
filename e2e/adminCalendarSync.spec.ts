import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { reviewShot, SAM, stubBackend, withStatus } from "./stubbedApp"

// gcal-8 H1w on a production build: an admin's sync ledger at Settings >
// Permissions, the two endpoints stubbed to the backend contract. The admin
// reads every person's Google or Outlook sync in the person's own words,
// filters by state and provider (the API's own ?state / ?provider), and
// disconnects a Google link through the shared confirm, a sheet on a phone,
// which says first what a Google break also ends (CR-448 NB2). A link gone
// since the list was read says so, and the list is read again.

const NOW = new Date(2026, 10, 19, 15, 0)
const ago = (min: number) => new Date(+NOW - min * 60_000).toISOString()

const LINKS = [
  { id: "l-asha", person: { user_uuid: "u-asha", user_name: "Asha Rao" }, provider: "google", account: "asha@gmail.com", state: "synced", last_synced_at: ago(2), stale_since: null, refusals: 0, dead_sends: 2 },
  { id: "l-ben", person: { user_uuid: "u-ben", user_name: "Ben Okafor" }, provider: "outlook", account: "ben@outlook.com", state: "synced", last_synced_at: ago(50), stale_since: ago(50), error_class: "rate_limited", refusals: 1, dead_sends: 0 },
  { id: "l-cleo", person: { user_uuid: "u-cleo", user_name: "Cleo Park" }, provider: "google", account: "cleo@gmail.com", state: "failed", stale_since: null, error_class: "move_failed", refusals: 0, dead_sends: 0 },
  { id: "l-dev", person: { user_uuid: "u-dev", user_name: "Dev Shah" }, provider: "google", account: "dev@gmail.com", state: "broken", last_synced_at: ago(60 * 26), stale_since: null, error_class: "disconnected", refusals: 0, dead_sends: 0 },
]

const views = [
  { name: "1280", viewport: { width: 1280, height: 900 }, phone: false },
  { name: "390", viewport: { width: 390, height: 844 }, phone: true },
]

async function open(page: Page, testInfo: TestInfo) {
  const reads: string[] = []
  const breaks: unknown[] = []
  const broken = new Set<string>()
  // Cleo's link went (the person deleted their account) after the list was read.
  const gone = new Set<string>()
  const policy = (key: string) => ({ key, kind: "bool", label: "", help: "", value: true, default: true, is_set: false })
  await page.clock.setFixedTime(NOW)
  await stubBackend(page, testInfo, {
    "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: true } },
    "/admin/policies": { msg: "ok", data: [policy("calendar.freebusy.members"), policy("calendar.feeds.allowed")] },
    "/admin/calendar/feeds": { msg: "ok", data: { feeds: [], more: false } },
    "/admin/calendar/sync/break": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { link_id: string }
      breaks.push(body)
      if (body.link_id === "l-cleo") {
        gone.add("l-cleo")
        return withStatus(404, { msg: "That sync link isn't there any more." })
      }
      broken.add(body.link_id)
      // CR-460 NB4: the backend answers a break 204, with no body.
      return withStatus(204, undefined)
    },
    "/admin/calendar/sync": (url: URL) => {
      reads.push(url.search)
      const state = url.searchParams.get("state")
      const provider = url.searchParams.get("provider")
      const links = LINKS.filter((l) => !gone.has(l.id))
        .map((l) => (broken.has(l.id) ? { ...l, state: "broken", error_class: "admin_disconnected" } : l))
        .filter((l) => (!state || l.state === state) && (!provider || l.provider === provider))
      return { msg: "ok", data: { links } }
    },
  })
  await page.goto("/app/admin?tab=permissions", { waitUntil: "domcontentloaded", timeout: 120_000 })
  return { reads, breaks }
}

for (const view of views) {
  test.describe(`the admin sync ledger at ${view.name}`, () => {
    test.use({ viewport: view.viewport, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) })

    test("an admin checks every sync link, filters it, disconnects a Google one through the confirm, and hears a gone one", async ({ page }, testInfo) => {
      test.setTimeout(300_000)
      const { reads, breaks } = await open(page, testInfo)
      const card = page.locator("#permissions-calendar-sync")
      const asha = card.locator("[data-sync-link='l-asha']")
      await expect(asha).toContainText("In step with Google · 2m ago", { timeout: 120_000 })
      await expect(asha).toContainText("asha@gmail.com")
      await expect(asha).toContainText("2 changes didn't send (all of Asha's)")
      const ben = card.locator("[data-sync-link='l-ben']")
      await expect(ben).toContainText("Outlook asked us to slow down · last in step")
      // CR-460 NB3: said once, by the stale words.
      await expect(ben).not.toContainText("Last synced")
      await expect(ben).toContainText("1 change Outlook refused")
      const dev = card.locator("[data-sync-link='l-dev']")
      await expect(dev).toContainText("Google stopped answering")
      await expect(dev.getByRole("button", { name: /Disconnect/ })).toHaveCount(0)
      expect(await card.textContent(), "never a token").not.toMatch(/token|ya29\.|Bearer/i)

      // A phone stacks each row: Disconnect on its own line, every tap 44 px, nothing sideways.
      await (view.phone ? asha : card).scrollIntoViewIfNeeded()
      const disconnect = asha.getByRole("button", { name: "Disconnect Asha Rao's Google sync" })
      if (view.phone) {
        const named = await asha.getByText("Asha Rao", { exact: true }).boundingBox()
        const at = await disconnect.boundingBox()
        expect(at!.y, "Disconnect sits under the name").toBeGreaterThanOrEqual(named!.y + named!.height)
        for (const b of await card.getByRole("button").all()) {
          if (await b.isVisible()) expect((await b.boundingBox())!.height, await b.innerText()).toBeGreaterThanOrEqual(44)
        }
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(view.viewport.width)
      await reviewShot(page, "g8h1wg-1-card", "light")

      // The API's own filters.
      await card.getByRole("group", { name: "Provider" }).getByRole("button", { name: "Outlook" }).click()
      await expect(card.locator("[data-sync-link]")).toHaveCount(1)
      await expect(ben).toBeVisible()
      await card.getByRole("group", { name: "State" }).getByRole("button", { name: "Broken" }).click()
      await expect(card.locator("[data-calendar-sync-empty]")).toHaveText("No sync links match these filters.")
      expect(reads).toContain("?provider=outlook")
      expect(reads).toContain("?state=broken&provider=outlook")
      await card.getByRole("group", { name: "State" }).getByRole("button", { name: "All" }).click()
      await card.getByRole("group", { name: "Provider" }).getByRole("button", { name: "Both" }).click()
      await expect(asha).toBeVisible()

      // The app's one confirm: Cancel leaves the link as it was.
      await disconnect.click()
      const confirm = page.getByRole("alertdialog")
      await confirm.getByRole("button", { name: "Cancel" }).click()
      await expect(confirm).toBeHidden()
      await expect(disconnect).toBeVisible()
      expect(breaks).toEqual([])

      // A Google break says what else it ends, in a sheet on a phone.
      await disconnect.click()
      await expect(confirm).toContainText("Disconnect Asha's Google sync?")
      await expect(confirm).toContainText(
        "This ends Asha's whole Google Calendar connection. Their calendar overlay, briefing and task sync stop too until they reconnect. They'll see that an admin disconnected it.",
      )
      if (view.phone) await expect(confirm).toHaveAttribute("data-v3-sheet", "")
      await expect(confirm.getByRole("button", { name: "Disconnect sync" })).toBeInViewport()
      await reviewShot(page, "g8h1wg-2-confirm", "light")
      await confirm.getByRole("button", { name: "Disconnect sync" }).click()
      await expect(confirm).toBeHidden()
      await expect(asha).toContainText("Broken")
      // CR-460 F2: an admin's break, not the provider's.
      await expect(asha).toContainText("An admin disconnected it")
      await expect(asha.getByRole("button", { name: /Disconnect/ })).toHaveCount(0)
      expect(breaks).toEqual([{ link_id: "l-asha" }])

      // A link gone since the list was read: said, and the list read again.
      const before = reads.length
      await card.locator("[data-sync-link='l-cleo']").getByRole("button", { name: "Disconnect Cleo Park's Google sync" }).click()
      await page.getByRole("alertdialog").getByRole("button", { name: "Disconnect sync" }).click()
      await expect(card.getByRole("status")).toHaveText("That sync link isn't there any more.")
      await expect.poll(() => reads.length).toBeGreaterThan(before)
      await expect(card.locator("[data-sync-link='l-cleo']")).toHaveCount(0)
    })
  })
}
