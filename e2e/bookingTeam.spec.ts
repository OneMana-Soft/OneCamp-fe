import { expect, test, type Page } from "@playwright/test"

import { SAM, stubBackend } from "./stubbedApp"
import { overlapping, reachesIn } from "./touchReach"

// A team booking page (gcal-7 H4w), end to end against a stubbed server: the
// LIVE backend has neither round robin nor the hosting routes yet.
//   The owner sets "Intro call" to Take turns and adds Ana and Ben; the save
//   sends the hosts by id, and a save that leaves them as they were sends none.
//   Ana's "Pages you host" lists the page as Invited; she accepts and it reads
//   Hosting. Leave asks first (the app's one confirm, a sheet on a phone), and
//   Cancel keeps the row.
//   The visitor's page names the hosts who accepted, under the owner's name.
// With SHOTS_DIR set, each state is saved as g7h4w-<width>-<n>-<state>.png.

const SLUG = "sam-rivera"

/** Wed 21 Oct 2026, 10:00 where the suite runs: the clock every test pins. */
const NOW = new Date(2026, 9, 21, 10, 0)

const ANA = { user_uuid: "a7a00000-0000-4000-8000-0000000000a1", user_name: "Ana Silva", user_full_name: "Ana Silva", user_email_id: "ana@example.com", user_is_admin: false }
const BEN = { user_uuid: "b3e00000-0000-4000-8000-0000000000b2", user_name: "Ben Okafor", user_full_name: "Ben Okafor", user_email_id: "ben@example.com", user_is_admin: false }

type Host = { user_id: string; name: string; state: "invited" | "accepted" | "left"; invited_at?: string }
type Saved = { team_mode?: string; hosts?: string[] }

/** Sam's page as his own list reads it: alone on it until he adds hosts. */
const MINE = () => ({
  id: "b1",
  slug: SLUG,
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  buffer_minutes: 10,
  min_notice_minutes: 240,
  max_days_ahead: 30,
  active: true,
  hours: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", tz: "UTC" },
  team_mode: "solo",
  hosts: [] as Host[],
})

/** The pages Ana is asked to host: Sam's waits on her answer, Cleo's she hosts already. */
const HOSTED = () => [
  { page_id: "b1", owner_id: SAM.user_uuid, owner_name: "Sam Rivera", title: "Intro call", slug: SLUG, state: "invited", invited_at: "2026-10-20T09:00:00Z" },
  { page_id: "c7", owner_id: "c1e00000-0000-4000-8000-0000000000c3", owner_name: "Cleo Park", title: "Design review", slug: "cleo-park", state: "accepted", invited_at: "2026-10-12T09:00:00Z" },
]

/** Six weekday slots from the day after `today`, at 10:00 and 10:30 local time. */
function slots(today: Date) {
  const out: { start: string; end: string }[] = []
  for (let i = 1; out.length < 6; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    if (day.getDay() === 0 || day.getDay() === 6) continue
    for (const m of [0, 30]) {
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10, m)
      out.push({ start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString() })
    }
  }
  return out
}

async function shot(page: Page, width: number, state: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  // The theme follows the system: the phone's frames are dark, the computer's light.
  await page.emulateMedia({ colorScheme: width < 640 ? "dark" : "light" })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${dir}/g7h4w-${width}-${state}.png` })
}

/**
 * Nothing on the page is wider than the window, and a finger reaches every target in `scope` over at least 44 px
 * (inputs at 16 px). A small button or segment with data-touch-target reaches its 44 px through the touch rule's
 * ::before (app/phone.css F3, e2e/touchReach.ts), so its reach is measured, not its box.
 */
async function fitsAFinger(page: Page, scope: ReturnType<Page["locator"]>) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const short = await scope.locator("button:visible, [role=radio]:visible, input:not([aria-hidden=true]):visible").evaluateAll((els) =>
    els
      .map((el) => {
        const box = el.getBoundingClientRect().height
        const ruled = el.matches(":is([data-touch-target], .shell-icon-btn)") && getComputedStyle(el, "::before").content !== "none"
        const hit = parseFloat(getComputedStyle(el).getPropertyValue("--m-hit")) || 44
        return { name: el.getAttribute("aria-label") || el.textContent?.trim() || el.id, h: ruled ? Math.max(box, hit) : box, font: getComputedStyle(el).fontSize, tag: el.tagName }
      })
      .filter((t) => t.h < 44 || (t.tag === "INPUT" && t.font !== "16px")),
  )
  expect(short).toEqual([])
}

for (const [name, viewport, touch] of [
  ["a phone", { width: 390, height: 844 }, true],
  ["a computer", { width: 1280, height: 900 }, false],
] as const) {
  test.describe(`a team booking page on ${name}`, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch })
    const press = async (target: ReturnType<Page["locator"]>) => (touch ? target.tap() : target.click())

    test("the owner makes the page take turns with Ana and Ben, and a save that keeps them sends no hosts", async ({ page }, testInfo) => {
      await page.clock.setFixedTime(NOW)
      let mine = MINE()
      const saved: Saved[] = []
      await stubBackend(page, testInfo, {
        // Sam hosts nobody else's page: his "Pages you host" stays away.
        "/event/bookingPages/hosting": { msg: "ok", data: [] },
        "/event/bookingPages": (_url: URL, request: { method(): string; postDataJSON(): unknown }) => {
          if (request.method() !== "POST") return { msg: "ok", data: [mine] }
          const body = request.postDataJSON() as Saved
          saved.push(body)
          const named = { [ANA.user_uuid]: ANA.user_full_name, [BEN.user_uuid]: BEN.user_full_name }
          // The server stamps each new host's invitation: until then the editor calls them New.
          const hosts = body.hosts ? body.hosts.map((id) => mine.hosts.find((h) => h.user_id === id) ?? { user_id: id, name: named[id], state: "invited" as const, invited_at: NOW.toISOString() }) : mine.hosts
          mine = { ...mine, team_mode: body.team_mode ?? mine.team_mode, hosts }
          return { msg: "ok", data: mine }
        },
        // Every search offers the owner too: the picker never does.
        "/user/searchUserAndChannelList": (_url: URL, request: { postDataJSON(): unknown }) => {
          const { search_text } = request.postDataJSON() as { search_text: string }
          const hit = [ANA, BEN].filter((p) => p.user_full_name.toLowerCase().startsWith(search_text.toLowerCase()))
          return { msg: "ok", data: [{ type: "user", ...SAM }, ...hit.map((p) => ({ type: "user", ...p }))] }
        },
      })
      await page.goto("/app/calendar/booking", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await press(page.getByText("Intro call").first())
      const who = page.getByRole("radiogroup", { name: "Who hosts this page" })
      await expect(who.getByRole("radio", { name: "Just me" })).toBeChecked({ timeout: 60_000 })
      await press(who.getByRole("radio", { name: "Take turns" }))
      await expect(who.getByRole("radio", { name: "Take turns" })).toBeChecked()

      const add = page.getByRole("combobox", { name: "Add a host" })
      for (const person of [ANA, BEN]) {
        await add.fill(person.user_full_name.slice(0, 3))
        await expect(page.getByRole("option", { name: person.user_full_name })).toBeVisible({ timeout: 30_000 })
        await expect(page.getByRole("option", { name: "Sam Rivera" })).toHaveCount(0)
        await press(page.getByRole("option", { name: person.user_full_name }))
      }
      const hosts = page.getByRole("list", { name: "Hosts" })
      await expect(hosts.getByRole("listitem")).toHaveCount(2)
      await expect(hosts).toContainText("Ana Silva")
      await expect(hosts).toContainText("Ben Okafor")
      const section = page.locator("[data-booking-team]")
      if (touch) await fitsAFinger(page, section)
      await hosts.scrollIntoViewIfNeeded()
      await shot(page, viewport.width, "1-hosts")

      await press(page.getByRole("button", { name: "Save", exact: true }))
      await expect.poll(() => saved.length, { timeout: 30_000 }).toBe(1)
      expect(saved[0]).toMatchObject({ team_mode: "round_robin", hosts: [ANA.user_uuid, BEN.user_uuid] })

      // Opened again once the save has closed it: both asked, and a save that changes nothing about them sends no hosts.
      await expect(who).toBeHidden({ timeout: 30_000 })
      await press(page.getByRole("button", { name: /^Intro call/ }))
      await expect(page.getByRole("list", { name: "Hosts" }).getByRole("listitem")).toHaveCount(2, { timeout: 60_000 })
      await expect(page.getByRole("list", { name: "Hosts" })).toContainText("Invited")
      await press(page.getByRole("button", { name: "Save", exact: true }))
      await expect.poll(() => saved.length, { timeout: 30_000 }).toBe(2)
      expect(saved[1].team_mode).toBe("round_robin")
      expect("hosts" in saved[1]).toBe(false)
    })

    test("Ana accepts Sam's page, and Leave asks first: Cancel keeps her on it", async ({ page }, testInfo) => {
      await page.clock.setFixedTime(NOW)
      const rows = HOSTED()
      const sent: { path: string; body: unknown }[] = []
      await stubBackend(page, testInfo, {
        "/user/profile": { msg: "ok", data: ANA },
        "/event/bookingPages/hosting": (url: URL, request: { method(): string; postDataJSON(): unknown }) => {
          if (request.method() !== "POST") return { msg: "ok", data: rows }
          const path = url.pathname.slice(url.pathname.lastIndexOf("/") + 1)
          const body = request.postDataJSON() as { page_id: string }
          sent.push({ path, body })
          // As the server keeps it: the list read again after an answer says the row's new state.
          const row = rows.find((r) => r.page_id === body.page_id)
          if (row) row.state = path === "accept" ? "accepted" : "left"
          return { msg: "ok" }
        },
        // Ana has no page of her own.
        "/event/bookingPages": { msg: "ok", data: [] },
      })
      await page.goto("/app/calendar/booking", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(page.getByRole("heading", { name: "Pages you host" })).toBeVisible({ timeout: 60_000 })
      const intro = page.getByRole("listitem").filter({ hasText: "Intro call" })
      const review = page.getByRole("listitem").filter({ hasText: "Design review" })
      await expect(intro).toContainText("Sam Rivera's page · Invited")
      await expect(review).toContainText("Cleo Park's page · Hosting")
      await expect(intro.getByRole("button", { name: "Accept" })).toBeVisible()
      await expect(intro.getByRole("button", { name: "Decline" })).toBeVisible()
      const list = intro.locator("xpath=..")
      if (touch) {
        await fitsAFinger(page, list)
        expect(overlapping(await reachesIn(page, "[data-booking-hosting] [data-touch-group]"))).toEqual([])
      }
      await shot(page, viewport.width, "2-invites")

      await press(intro.getByRole("button", { name: "Accept" }))
      await expect(intro).toContainText("Sam Rivera's page · Hosting", { timeout: 30_000 })
      expect(sent).toEqual([{ path: "accept", body: { page_id: "b1" } }])

      await press(intro.getByRole("button", { name: "Leave" }))
      const confirm = page.getByRole("alertdialog")
      await expect(confirm).toContainText("Leave the booking page “Intro call”?")
      await expect(confirm).toContainText("Bookings already made with you stay yours.")
      if (touch) await expect(confirm).toHaveAttribute("data-v3-sheet", "")
      await expect(confirm.getByRole("button", { name: "Leave booking page" })).toBeInViewport()
      if (touch) await fitsAFinger(page, confirm)
      await shot(page, viewport.width, "3-leave")
      await press(confirm.getByRole("button", { name: "Cancel" }))
      await expect(confirm).toBeHidden()
      await expect(intro).toContainText("Sam Rivera's page · Hosting")
      expect(sent).toHaveLength(1)
    })

    test("the visitor's page says who hosts it with Sam: only Ana, who accepted", async ({ page }, testInfo) => {
      await page.clock.setFixedTime(NOW)
      const data = {
        slug: SLUG,
        title: "Intro call",
        description: "",
        duration_minutes: 30,
        owner_name: "Sam Rivera",
        owner_tz: "UTC",
        slots: slots(NOW),
        bookable_until: new Date(NOW.getTime() + 30 * 864e5).toISOString(),
        host_names: ["Ana Silva"],
      }
      await stubBackend(page, testInfo, { [`/public/book/${SLUG}`]: { data } })
      await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const aside = page.locator("[data-host-aside]")
      await expect(aside).toContainText("Sam Rivera", { timeout: 60_000 })
      await expect(aside.getByText("with Ana Silva", { exact: true })).toBeVisible()
      await expect(aside).not.toContainText("Ben")
      if (touch) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      await shot(page, viewport.width, "4-public")
    })
  })
}
