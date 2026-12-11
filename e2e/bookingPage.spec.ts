import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { computerOnly } from "./devices"
import { stubBackend } from "./stubbedApp"
import { overlapping, reachesIn } from "./touchReach"

// The public booking page, signed out, against a stubbed server.
//   CAL-BUG-20: it built about 1,800 date formatters on load, for two time
//   zone pickers nobody had opened. It builds a handful, mounts one picker,
//   and builds the zone list when that opens.
//   CAL-BUG-15: the confirmation promised an invite that wasn't sent and hid
//   the cancel link once the email went out.
// The page opens on the visitor's month, and the slots below start the day
// after "today". Every test pins the page's clock to its own today and builds
// its slots from it, so no test reads the day the suite runs on. Unpinned,
// they all failed on Fri 30 and Sat 31 Oct 2026: no slot was left in October,
// and the month the page opened on said "No free times in October".

const SLUG = "sam-rivera"

/** Wed 21 Oct 2026, 10:00 where the suite runs (the browser takes the host's zone): October has slots after it. */
const NOW = new Date(2026, 9, 21, 10, 0)

/** Ten weekday slots from the day after `today`, at 10:00 and 10:30 local time, so each falls on the day it says in any zone. */
function slots(today: Date) {
  const out: { start: string; end: string }[] = []
  for (let i = 1; out.length < 10; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    if (day.getDay() === 0 || day.getDay() === 6) continue
    for (const m of [0, 30]) {
      const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10, m)
      out.push({ start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString() })
    }
  }
  return out
}

/** The page as the server answers it on `today`: its slots, and bookable for `days` more. */
const PAGE = (today: Date, days = 30) => ({
  slug: SLUG,
  title: "Intro call",
  description: "",
  duration_minutes: 30,
  owner_name: "Sam Rivera",
  owner_tz: "UTC",
  slots: slots(today),
  bookable_until: new Date(today.getTime() + days * 864e5).toISOString(),
})

/** Pins the page's clock to `today`, and stubs the server with the page as it answers then. */
async function stubAt(page: Page, testInfo: TestInfo, today: Date, data = PAGE(today)) {
  await page.clock.setFixedTime(today)
  await stubBackend(page, testInfo, { [`/public/book/${SLUG}`]: { data } })
}

/** Counts every date formatter the page builds, from its first script on. */
async function countFormatters(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __dtf: number }
    w.__dtf = 0
    const Real = Intl.DateTimeFormat
    Intl.DateTimeFormat = new Proxy(Real, {
      construct(target, args) {
        w.__dtf++
        return Reflect.construct(target, args)
      },
      apply(target, self, args) {
        w.__dtf++
        return Reflect.apply(target, self, args)
      },
    })
  })
}

for (const [name, viewport] of [
  ["a phone", { width: 390, height: 844 }],
  ["a computer", { width: 1280, height: 900 }],
] as const) {
  test(`on ${name}, the page builds a handful of date formatters and one time zone picker`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport)
    await countFormatters(page)
    await stubAt(page, testInfo, NOW)
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.locator("[data-available]").first()).toBeVisible({ timeout: 30_000 })
    const onLoad = await page.evaluate(() => (window as unknown as { __dtf: number }).__dtf)
    expect(onLoad, `date formatters built on load: ${onLoad}`).toBeLessThan(40)
    const pickers = page.getByRole("button", { name: /^Time zone:/ })
    await expect(pickers).toHaveCount(1)
    await pickers.click()
    await expect(page.getByRole("listbox", { name: "Time zones" })).toBeVisible()
    expect(await page.evaluate(() => (window as unknown as { __dtf: number }).__dtf)).toBeGreaterThan(onLoad + 100)
  })
}

test("the confirmation says the invite was emailed, and keeps the cancel link", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
  await stubAt(page, testInfo, NOW)
  // The booking itself: a POST to the page's address (the stub answers by path, so this comes first).
  await page.route(
    (url) => url.origin !== app.origin && url.pathname.endsWith(`/public/book/${SLUG}`),
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      const origin = route.request().headers()["origin"] || app.origin
      const body = route.request().postDataJSON() as { start: string }
      await route.fulfill({
        status: 200,
        headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" },
        json: {
          data: {
            title: "Intro call",
            owner_name: "Sam Rivera",
            start: body.start,
            end: new Date(new Date(body.start).getTime() + 30 * 60_000).toISOString(),
            cancel_token: "secret-token",
            booking_id: "b-123",
            emailed: true,
            owner_told: true,
          },
        },
      })
    },
  )
  await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await page.locator("[data-available]").first().click({ timeout: 30_000 })
  await page.locator("[data-slot] button").first().click()
  await page.locator("[data-slot-next]").click()
  await page.getByLabel("Name").fill("Jordan")
  await page.getByLabel("Email").fill("jordan@example.com")
  await page.locator("[data-book-button]").click()
  const booked = page.locator("[data-booked]")
  await expect(booked).toContainText("We've emailed you the invite", { timeout: 30_000 })
  await expect(booked).not.toContainText("The invite is in your email")
  await expect(page.locator("[data-cancel-link]")).toContainText("To change or cancel, use the link in your email, or this one")
  await expect(page.locator("[data-cancel-link] a")).toHaveAttribute("href", /\/booking\/secret-token$/)
  await expect(page.getByRole("link", { name: "Add to calendar (.ics)" })).toBeVisible()
  await expect(page.getByRole("link", { name: "Google Calendar" })).toBeVisible()
})

// The days at a month's end that the unpinned suite failed on, and the 1st after them. The first slot is Mon 2 Nov
// 2026 from each of them.
for (const [when, today] of [
  ["the last weekday of a month", new Date(2026, 9, 30, 10, 0)], // Fri 30 Oct 2026: Sat 31 ends the month
  ["a Saturday at a month's end", new Date(2026, 9, 31, 10, 0)], // Sat 31 Oct 2026
] as const) {
  test(`on ${when}, the month says it has no free times, and its Next month opens on the first free day`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await stubAt(page, testInfo, today)
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const month = page.getByRole("region", { name: "Pick a day" })
    const none = month.getByText("No free times in October")
    await expect(none).toBeVisible({ timeout: 30_000 })
    await expect(month.getByRole("heading", { level: 2 })).toHaveText("October 2026")
    await expect(month.locator("[data-available]")).toHaveCount(0)
    await none.getByRole("button", { name: "Next month" }).click()
    await expect(month.getByRole("heading", { level: 2 })).toHaveText("November 2026")
    await expect(month.locator("[data-available]").first()).toHaveAttribute("data-day", "2026-11-02")
  })
}

test("on the 1st, the page opens on its month and the first free day", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await stubAt(page, testInfo, new Date(2026, 10, 1, 10, 0)) // Sun 1 Nov 2026
  await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const month = page.getByRole("region", { name: "Pick a day" })
  await expect(month.locator("[data-available]").first()).toHaveAttribute("data-day", "2026-11-02", { timeout: 30_000 })
  await expect(month.getByRole("heading", { level: 2 })).toHaveText("November 2026")
  await expect(month.getByText(/^No free times/)).toHaveCount(0)
})

// BOOKFIX-1 (11 Dec 2026): on a computer a picked day showed no times. The
// card said `sm:max-w-[740px] min-[1048px]:max-w-[1000px]`, Tailwind wrote the
// 1,048 px rule before sm's, and the card stayed 740 px wide with the times
// column clipped past its right edge (app/breakpointOrderGuard.test.ts). A
// unit test read the class and passed; these find the first time where the
// page draws it. With SHOTS_DIR set, the picked day is saved as
// booking-times-<width>.png: 1000, 1280 and 1440 light, 1920 and 390 dark,
// 900-font12 light, 1440-font20 dark, 1280-busy and 1280-quiet light.

/** Lets the card widen and the times slide in: every animation and transition that ends, ended. */
async function settled(page: Page) {
  await page.evaluate(() =>
    Promise.race([
      Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))),
      new Promise((done) => setTimeout(done, 3_000)),
    ]),
  )
}

/**
 * The picked day's times, its first time and the host beside them lie inside
 * the card and the window, nothing in the card runs past its edge, and a press
 * on the first time lands on it. Measured before anything scrolls: a scroll
 * into view slides a clipped card's content along (overflow: hidden still
 * scrolls), shows the times and hides the host, and the released card passed.
 */
async function timesShow(page: Page) {
  const card = page.locator("[data-booking-card]")
  const times = page.getByRole("region", { name: "Pick a time" })
  const first = times.locator("[data-slot] button").first()
  await expect(first).toBeVisible({ timeout: 30_000 })
  await settled(page)
  const view = page.viewportSize()!
  const c = (await card.boundingBox())!
  const parts = [["the host", page.locator("[data-host-aside]")], ["the times", times], ["the first time", first]] as const
  for (const [what, part] of parts) {
    const box = (await part.boundingBox())!
    expect(box.x, `${what} start inside the card`).toBeGreaterThanOrEqual(c.x - 0.5)
    expect(box.x + box.width, `${what} end inside the card, at ${c.x + c.width}px`).toBeLessThanOrEqual(c.x + c.width + 0.5)
    expect(box.x + box.width, `${what} end inside the window`).toBeLessThanOrEqual(view.width + 0.5)
  }
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth), "nothing in the card runs past its edge").toBeLessThanOrEqual(1)
  // Down to the first time (under the month on a phone), and the card never slid sideways to show it.
  await first.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }))
  expect(await card.evaluate((el) => el.scrollLeft), "the card's content never slid sideways").toBe(0)
  // Clipped by the card, a point on the time lands on whatever is behind it.
  const b = (await first.boundingBox())!
  const lands = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-slot]"), [b.x + b.width / 2, b.y + b.height / 2])
  expect(lands, "a press on the first time lands on it").toBe(true)
  // A time's edge is a 1 px ring outside its box, and the list clips sideways too: with no room at its sides the outer
  // times looked open there (DESIGN-REVIEWER-19).
  const room = await times.locator("ul").evaluate((ul) => {
    const list = ul.parentElement!
    const left = list.getBoundingClientRect().left + list.clientLeft
    const edges = [...ul.querySelectorAll("[data-slot] button")].map((b) => b.getBoundingClientRect())
    return Math.min(...edges.map((b) => Math.min(b.left - left, left + list.clientWidth - b.right)))
  })
  expect(room, "each time's 1px edge inside the list").toBeGreaterThanOrEqual(0.99)
  return { times: (await times.boundingBox())!, month: (await page.getByRole("region", { name: "Pick a day" }).boundingBox())! }
}

async function timesShot(page: Page, name: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.screenshot({ path: `${dir}/booking-times-${name}.png`, fullPage: true })
}

/** The browser's default font in px (its reader's setting; 16 unless changed): rem widths follow it, px ones don't. Before the page loads. */
async function defaultFont(page: Page, font: number) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: font, fixed: Math.round((font * 13) / 16) } })
}

/**
 * Beside the month, the day's heading lines up with the month's, and its
 * weekday stays on its date's line ("Thursday 22", then "October"). In px
 * the card's 260 px column under a 20 px font cut "Thursday" from "22", and
 * pt-7 put the heading 4 px over the month's (DESIGN-REVIEWER-17).
 */
async function headingsLevel(page: Page) {
  const title = (name: string) => page.getByRole("region", { name }).locator("h2").first()
  const [month, day] = [(await title("Pick a day").boundingBox())!, (await title("Pick a time").boundingBox())!]
  expect(Math.abs(day.y - month.y), "the day's heading level with the month's").toBeLessThan(1.5)
  const { lines, middle, monthTop } = await title("Pick a time").evaluate((h2) => {
    const range = document.createRange()
    range.setStartBefore(h2.firstChild!)
    range.setEndBefore(h2.querySelector("span")!)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0)
    const tops = new Set(rects.map((r) => Math.round(r.top)))
    return { lines: tops.size, middle: (rects[0].top + rects[0].bottom) / 2, monthTop: h2.querySelector("span")!.getBoundingClientRect().top }
  })
  expect(lines, "the weekday on its date's line").toBe(1)
  // Two lines on every day (DESIGN-REVIEWER-19): "Friday 23 October" fit one, and its list started 16 px higher. On the
  // date's line the smaller month's top sits a few px under the weekday's, so it's measured against that line's middle.
  expect(monthTop, "the month on a line of its own").toBeGreaterThan(middle)
}

// 1,000 px stacks (65.5rem is 1,048 px at the default font); a 12 px font
// puts the three columns side by side from 786 px, and a 20 px one from 1,310.
for (const [width, font, beside, scheme] of [
  [1000, 16, false, "light"],
  [1280, 16, true, "light"],
  [1440, 16, true, "light"],
  [1920, 16, true, "dark"],
  [900, 12, true, "light"],
  [1440, 20, true, "dark"],
] as const) {
  const withFont = font === 16 ? "" : ` with a ${font}px default font`
  test(`on a computer ${width}px wide${withFont}, a picked day's times sit ${beside ? "beside" : "under"} the month, inside the card`, async ({ page }, testInfo) => {
    computerOnly()
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ colorScheme: scheme })
    if (font !== 16) await defaultFont(page, font)
    await stubAt(page, testInfo, NOW)
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await page.locator("[data-available]").first().click({ timeout: 30_000 })
    const { times, month } = await timesShow(page)
    if (beside) {
      expect(times.x, "beside the month").toBeGreaterThanOrEqual(month.x + month.width - 1)
      expect(Math.abs(times.y - month.y), "level with the month").toBeLessThan(1.5)
      await headingsLevel(page)
    } else expect(times.y, "under the month").toBeGreaterThanOrEqual(month.y + month.height - 1)
    await timesShot(page, font === 16 ? `${width}` : `${width}-font${font}`)
  })
}

/** Sixteen times on the first weekday after `today` (09:00 to 16:30), then two on the next. */
function busyThenQuiet(today: Date) {
  const days: Date[] = []
  for (let i = 1; days.length < 2; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    if (day.getDay() !== 0 && day.getDay() !== 6) days.push(day)
  }
  const at = (day: Date, minutes: number) => {
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, minutes)
    return { start: start.toISOString(), end: new Date(start.getTime() + 30 * 60_000).toISOString() }
  }
  return [...Array.from({ length: 16 }, (_, i) => at(days[0], i * 30)), at(days[1], 60), at(days[1], 90)]
}

// DESIGN-REVIEWER-17: the times list was capped at 380 px and set the card's
// height, so a busy day made the card 492 px tall and a quiet one 453, and
// the card's foot jumped between clicks. Beside the month the list fills the
// column and scrolls inside it.
test("on a computer, picking a busy day or a quiet one moves nothing under the card, and the busy day's last time scrolls into reach", async ({ page }, testInfo) => {
  computerOnly()
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ colorScheme: "light" })
  await stubAt(page, testInfo, NOW, { ...PAGE(NOW), slots: busyThenQuiet(NOW) })
  await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const card = page.locator("[data-booking-card]")
  const times = page.getByRole("region", { name: "Pick a time" })
  const days = page.locator("[data-available]")
  await days.nth(0).click({ timeout: 30_000 })
  await expect(times.locator("[data-slot]")).toHaveCount(16)
  await timesShow(page)
  // The list's top and the 12h/24h switch, before anything scrolls: "Thursday 22 October" takes two lines, "Friday 23 October" one.
  const tops = () => times.evaluate((column) => [column.querySelector("ul")!.parentElement!, column.querySelector('[aria-label="Clock"]')!].map((el) => el.getBoundingClientRect().top + window.scrollY))
  const [busyList, busySwitch] = await tops()
  await headingsLevel(page)
  const busy = (await card.boundingBox())!
  const last = times.locator("[data-slot] button").last()
  await last.evaluate((el) => el.scrollIntoView({ block: "nearest" }))
  const [b, c] = [(await last.boundingBox())!, (await card.boundingBox())!]
  expect(b.y + b.height, "the last time ends inside the card").toBeLessThanOrEqual(c.y + c.height + 0.5)
  const lands = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("[data-slot]"), [b.x + b.width / 2, b.y + b.height / 2])
  expect(lands, "a press on the last time lands on it").toBe(true)
  await timesShot(page, "1280-busy")
  await days.nth(1).click()
  await expect(times.locator("[data-slot]")).toHaveCount(2)
  await settled(page)
  const quiet = (await card.boundingBox())!
  expect(Math.abs(quiet.height - busy.height), `the card's height: ${busy.height}px busy, ${quiet.height}px quiet`).toBeLessThan(1)
  const [quietList, quietSwitch] = await tops()
  expect(Math.abs(quietList - busyList), `the list's top: ${busyList}px busy, ${quietList}px quiet`).toBeLessThan(1)
  expect(Math.abs(quietSwitch - busySwitch), `the 12h/24h switch: ${busySwitch}px busy, ${quietSwitch}px quiet`).toBeLessThan(1)
  await headingsLevel(page)
  await timesShot(page, "1280-quiet")
})

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("a picked day's times sit under the month, inside the card", async ({ page }, testInfo) => {
    await page.emulateMedia({ colorScheme: "dark" })
    await stubAt(page, testInfo, NOW)
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await page.locator("[data-available]").first().tap({ timeout: 30_000 })
    const { times, month } = await timesShow(page)
    expect(times.y, "under the month").toBeGreaterThanOrEqual(month.y + month.height - 1)
    await timesShot(page, "390")
  })

  // REVIEW-FE-SHELL (15 Oct 2026): the month arrows sat 2px apart and each
  // one's reach under a finger (app/phone.css F3) ran over the other's edge,
  // so a tap 23-27px into Previous month went to Next month. A row of small
  // controls is a touch group now (F3b), its controls far enough apart.
  test("a tap on the edge of Previous month goes back a month", async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    // Bookable for 70 days, so Next has a month to go to.
    await stubAt(page, testInfo, NOW, PAGE(NOW, 70))
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.locator("[data-available]").first()).toBeVisible({ timeout: 30_000 })
    const month = page.getByRole("region", { name: "Pick a day" })
    expect(overlapping(await reachesIn(page, 'section[aria-label="Pick a day"] [data-touch-group]'))).toEqual([])
    const heading = month.getByRole("heading", { level: 2 })
    const first = (await heading.textContent())!.trim()
    await month.getByRole("button", { name: "Next month" }).tap()
    await expect(heading).not.toHaveText(first)
    const previous = (await month.getByRole("button", { name: "Previous month" }).boundingBox())!
    // 3px inside its right edge, where Next's reach used to cover it.
    await page.touchscreen.tap(previous.x + previous.width - 3, previous.y + previous.height / 2)
    await expect(heading).toHaveText(first)
  })
})

// gcal-7: a guest moves their booking from its link (/booking/<token>), to one
// of the page's own free times, on a phone with a finger and on a computer.
// With SHOTS_DIR set, each state is saved as booking-move-<width>-<state>.png.
const TOKEN = "secret-token"
const MOVE_TOO_OFTEN = "This booking has been moved too often today. Try again tomorrow."

/** The booking as its link shows it: tomorrow 11:00, local time, on the page `SLUG`. */
function bookingView(today: Date, extra: Record<string, unknown> = {}) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1, 11, 0)
  return {
    booking_id: "b-123",
    title: "Intro call",
    owner_name: "Sam Rivera",
    start: start.toISOString(),
    end: new Date(start.getTime() + 30 * 60_000).toISOString(),
    cancelled: false,
    slug: SLUG,
    page_live: true,
    ...extra,
  }
}

/** Stubs the booking, the page's times, and the move itself (answered by `answer`); returns the moves' bodies. */
async function stubBooking(page: Page, testInfo: TestInfo, answer: (start: string) => { status: number; json: unknown }, view = bookingView(NOW)) {
  const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
  await page.clock.setFixedTime(NOW)
  await stubBackend(page, testInfo, { [`/public/book/${SLUG}`]: { data: PAGE(NOW) }, [`/public/booking/${TOKEN}`]: { data: view } })
  const moves: { start: string }[] = []
  await page.route(
    (url) => url.origin !== app.origin && url.pathname.endsWith(`/public/booking/${TOKEN}/reschedule`),
    async (route) => {
      if (route.request().method() !== "POST") return route.fallback()
      const origin = route.request().headers()["origin"] || app.origin
      const body = route.request().postDataJSON() as { start: string }
      moves.push(body)
      const { status, json } = answer(body.start)
      await route.fulfill({ status, headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "retry-after": "3600" }, json })
    },
  )
  return moves
}

async function moveShot(page: Page, width: number, state: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${dir}/booking-move-${width}-${state}.png`, fullPage: true })
}

for (const [name, viewport, touch] of [
  ["a phone", { width: 390, height: 844 }, true],
  ["a computer", { width: 1280, height: 900 }, false],
] as const) {
  test.describe(`moving a booking on ${name}`, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch })
    const press = async (target: ReturnType<Page["locator"]>) => (touch ? target.tap() : target.click())

    test("picks another of the page's times on the page, and shows the new one with its calendar file", async ({ page }, testInfo) => {
      const moves = await stubBooking(page, testInfo, (start) => ({
        status: 200,
        json: { data: bookingView(NOW, { start, end: new Date(new Date(start).getTime() + 30 * 60_000).toISOString(), owner_told: true }) },
      }))
      await page.goto(`/booking/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const ticket = page.locator("[data-ticket]")
      await expect(ticket).toContainText("11:00", { timeout: 30_000 })
      await moveShot(page, viewport.width, "1-booking")
      await press(page.getByRole("button", { name: "Change time" }))
      await expect(page.getByRole("region", { name: "Pick a day" })).toBeVisible({ timeout: 30_000 })
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await press(page.locator("[data-available]").first())
      await press(page.locator("[data-slot] button").nth(1))
      await moveShot(page, viewport.width, "2-picker")
      await press(page.locator("[data-slot-next]"))
      await expect(page.locator("[data-moved-line]")).toHaveText("Sam has been told.", { timeout: 30_000 })
      expect(moves).toEqual([{ start: PAGE(NOW).slots[1].start }])
      await expect(ticket).toContainText("10:30")
      await expect(ticket).not.toContainText("11:30")
      await expect(page.getByRole("link", { name: "Add to calendar (.ics)" })).toBeVisible()
      await expect(page.getByRole("button", { name: "Cancel booking" })).toBeVisible()
      expect(new URL(page.url()).pathname).toBe(`/booking/${TOKEN}`)
      expect(new URL(page.url()).search).toBe("")
      const width = await page.evaluate(() => document.documentElement.scrollWidth)
      expect(width).toBeLessThanOrEqual(viewport.width)
      await moveShot(page, viewport.width, "3-moved")
    })

    test("keeps the time: Keep this time closes the times, brings back Change time and Cancel booking, and moves nothing", async ({ page }, testInfo) => {
      const moves = await stubBooking(page, testInfo, () => ({ status: 200, json: {} }))
      await page.goto(`/booking/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const ticket = page.locator("[data-ticket]")
      await expect(ticket).toContainText("11:00", { timeout: 30_000 })
      await press(page.getByRole("button", { name: "Change time" }))
      await expect(page.getByRole("region", { name: "Pick a day" })).toBeVisible({ timeout: 30_000 })
      const keep = page.getByRole("button", { name: "Keep this time" })
      await expect(keep).toBeVisible()
      await moveShot(page, viewport.width, "6-keep")
      // A thumb's target on a phone: the row's buttons are 44 px there, and stay even.
      const tall = async (name: string) => (await page.getByRole("button", { name }).boundingBox())!.height
      if (touch) expect(await tall("Keep this time")).toBeGreaterThanOrEqual(44)
      await press(keep)
      await expect(page.getByRole("region", { name: "Change time" })).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Change time" })).toBeVisible()
      await expect(page.getByRole("button", { name: "Cancel booking" })).toBeVisible()
      if (touch) for (const name of ["Change time", "Cancel booking"]) expect(await tall(name)).toBeGreaterThanOrEqual(44)
      await expect(ticket).toContainText("11:00")
      expect(moves).toEqual([])
    })

    test("says the server's words when moved too often, and still cancels", async ({ page }, testInfo) => {
      await stubBooking(page, testInfo, () => ({ status: 429, json: { msg: MOVE_TOO_OFTEN } }))
      await page.goto(`/booking/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await press(page.getByRole("button", { name: "Change time" }))
      await press(page.locator("[data-available]").first())
      await press(page.locator("[data-slot] button").first())
      await press(page.locator("[data-slot-next]"))
      // Inside the page's main: Next's route announcer is an alert of its own.
      await expect(page.getByRole("main").getByRole("alert")).toHaveText(MOVE_TOO_OFTEN, { timeout: 30_000 })
      await expect(page.locator("[data-ticket]")).toContainText("11:00")
      await expect(page.getByRole("region", { name: "Pick a day" })).toHaveCount(0)
      await moveShot(page, viewport.width, "4-too-often")
      await press(page.getByRole("button", { name: "Cancel booking" }))
      await expect(page.getByText("Cancel this meeting?")).toBeVisible()
    })

    test("offers no change on a cancelled booking", async ({ page }, testInfo) => {
      await stubBooking(page, testInfo, () => ({ status: 200, json: {} }), bookingView(NOW, { cancelled: true }))
      await page.goto(`/booking/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(page.locator("[data-cancelled-line]")).toHaveText("This meeting is cancelled.", { timeout: 30_000 })
      await expect(page.getByRole("button", { name: "Change time" })).toHaveCount(0)
      await moveShot(page, viewport.width, "5-cancelled")
    })
  })
}

// gcal-7 H3w: a booking page asks its own questions. The owner writes them in
// the page's editor; the guest answers them on the form, after Email; their
// booking's own page lists the answers under the ticket. The server checks
// every answer again (H3a), stubbed here. With SHOTS_DIR set, each state is
// saved as booking-questions-<width>-<state>.png.
const QUESTIONS = [
  { id: "q-co", label: "Company", kind: "short", required: true },
  { id: "q-topic", label: "What would you like to talk about?", kind: "long", required: false },
  { id: "q-size", label: "Team size", kind: "choice", required: true, options: ["1-10", "11-50", "51 or more"] },
  { id: "q-tel", label: "Best number", kind: "phone", required: false },
]
const ANSWERS = [
  { question_id: "q-co", label: "Company", answer: "Acme" },
  { question_id: "q-topic", label: "What would you like to talk about?", answer: "Pricing,\nand the move from Slack" },
  { question_id: "q-size", label: "Team size", answer: "11-50" },
  { question_id: "q-tel", label: "Best number", answer: "+91 98765 43210" },
]

async function questionShot(page: Page, width: number, state: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  // The theme follows the system: the phone's frames are dark, the computer's light.
  await page.emulateMedia({ colorScheme: width < 640 ? "dark" : "light" })
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${dir}/booking-questions-${width}-${state}.png`, fullPage: true })
}

/** Nothing on the page is wider than the window, and every target in `scope` is at least 44 px tall. */
async function fitsAFinger(page: Page, scope: ReturnType<Page["locator"]>) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  const short = await scope.locator("button:visible, [role=radio]:visible, input:not([aria-hidden=true]):visible, textarea:visible").evaluateAll((els) =>
    els
      .map((el) => {
        const target = (el.closest("label") as HTMLElement | null) ?? (el as HTMLElement)
        return { name: el.getAttribute("aria-label") || el.textContent?.trim() || el.id, h: target.getBoundingClientRect().height, font: getComputedStyle(el).fontSize, tag: el.tagName }
      })
      .filter((t) => t.h < 44 || ((t.tag === "INPUT" || t.tag === "TEXTAREA") && t.font !== "16px")),
  )
  expect(short).toEqual([])
}

// The editor's question cards end inside their group, the group inside its form, and the form inside the screen.
// The app pane clips a sideways overflow, so documentElement.scrollWidth (fitsAFinger) never sees it: each box is measured.
async function endsOnScreen(scope: ReturnType<Page["locator"]>) {
  const over = await scope.evaluate((group) => {
    const form = group.closest("form")
    const right = (el: Element | null) => (el ? Math.round(el.getBoundingClientRect().right) : 0)
    const rows = [
      { box: "form", right: right(form), within: window.innerWidth },
      // The preview beside it (under it on a phone) shares its column: its widest line once held the form wide.
      { box: "preview", right: right(document.querySelector("[data-booking-preview]")), within: window.innerWidth },
      { box: "questions", right: right(group), within: form ? right(form) : window.innerWidth },
      ...[...group.querySelectorAll("[data-question]")].map((card, i) => ({ box: `card ${i + 1}`, right: right(card), within: right(group) })),
    ]
    const out = rows.filter((r) => r.right > r.within)
    if (!out.length || !form) return out
    // Said with the form's children at their narrowest, so a failure names the one holding the form wide.
    const narrowest = [...form.children].map((child) => {
      const el = child as HTMLElement
      const was = el.style.width
      el.style.width = "min-content"
      const w = Math.round(el.getBoundingClientRect().width)
      el.style.width = was
      return `${el.tagName.toLowerCase()} ${(el.querySelector("legend, label, span")?.textContent ?? "").slice(0, 24)}: ${w}`
    })
    return [...out, { box: "children", narrowest }]
  })
  expect(over).toEqual([])
}

for (const [name, viewport, touch] of [
  ["a phone", { width: 390, height: 844 }, true],
  ["a computer", { width: 1280, height: 900 }, false],
] as const) {
  test.describe(`a booking page's questions on ${name}`, () => {
    test.use({ viewport, isMobile: touch, hasTouch: touch })
    const press = async (target: ReturnType<Page["locator"]>) => (touch ? target.tap() : target.click())

    test("the form asks them after Email, refuses a required one left empty, and sends the answers with the booking", async ({ page }, testInfo) => {
      const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
      await stubAt(page, testInfo, NOW, { ...PAGE(NOW), questions: QUESTIONS } as ReturnType<typeof PAGE>)
      const bodies: { answers?: unknown }[] = []
      await page.route(
        (url) => url.origin !== app.origin && url.pathname.endsWith(`/public/book/${SLUG}`),
        async (route) => {
          if (route.request().method() !== "POST") return route.fallback()
          const origin = route.request().headers()["origin"] || app.origin
          const body = route.request().postDataJSON() as { start: string; answers?: unknown }
          bodies.push(body)
          await route.fulfill({
            status: 200,
            headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" },
            json: { data: { title: "Intro call", owner_name: "Sam Rivera", start: body.start, end: new Date(new Date(body.start).getTime() + 30 * 60_000).toISOString(), cancel_token: TOKEN, booking_id: "b-123", emailed: true, owner_told: true } },
          })
        },
      )
      await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await press(page.locator("[data-available]").first())
      await press(page.locator("[data-slot] button").first())
      await press(page.locator("[data-slot-next]"))
      const form = page.locator("[data-guest-form]")
      await form.getByLabel("Name", { exact: true }).fill("Jordan")
      await form.getByLabel("Email", { exact: true }).fill("jordan@example.com")
      const questions = page.locator("[data-guest-questions]")
      await expect(questions.getByText("Company (required)")).toBeVisible()
      await expect(questions.getByRole("radio")).toHaveCount(3)
      await expect(form.getByLabel(/^Best number/)).toHaveAttribute("type", "tel")
      if (touch) await fitsAFinger(page, questions)
      await questionShot(page, viewport.width, "1-form")
      await press(page.locator("[data-book-button]"))
      await expect(questions.getByRole("alert")).toHaveText(["Add an answer.", "Add an answer."])
      expect(bodies).toEqual([])
      await questionShot(page, viewport.width, "2-refused")
      await form.getByLabel(/^Company/).fill("Acme")
      await press(questions.getByRole("radio", { name: "11-50" }))
      await form.getByLabel(/^Best number/).fill("+91 98765 43210")
      await press(page.locator("[data-book-button]"))
      await expect(page.locator("[data-booked]")).toBeVisible({ timeout: 30_000 })
      expect(bodies[0].answers).toEqual([
        { question_id: "q-co", answer: "Acme" },
        { question_id: "q-size", answer: "11-50" },
        { question_id: "q-tel", answer: "+91 98765 43210" },
      ])
      await questionShot(page, viewport.width, "3-booked")
    })

    test("the booking's own page lists the answers under the ticket, and still does once cancelled", async ({ page }, testInfo) => {
      await stubBooking(page, testInfo, () => ({ status: 500, json: {} }), bookingView(NOW, { answers: ANSWERS }))
      await page.goto(`/booking/${TOKEN}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const list = page.getByRole("region", { name: "Your answers" })
      await expect(list).toContainText("Pricing,\nand the move from Slack", { timeout: 30_000 })
      await expect(list.locator("dt")).toHaveText(["Company", "What would you like to talk about?", "Team size", "Best number"])
      if (touch) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      await questionShot(page, viewport.width, "4-answers")
    })

    test("the owner's editor lists the questions, moves and adds them, and saves them with their ids", async ({ page }, testInfo) => {
      const saved: { questions?: { id?: string }[] }[] = []
      await page.clock.setFixedTime(NOW)
      const mine = { id: "b1", slug: SLUG, title: "Intro call", description: "", duration_minutes: 30, buffer_minutes: 10, min_notice_minutes: 240, max_days_ahead: 30, active: true, hours: { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", tz: "UTC" }, questions: QUESTIONS }
      await stubBackend(page, testInfo, {
        // The pages Sam hosts for others (gcal-7 H4w): none. Unanswered, the list's handler below would answer it with his own page.
        "/event/bookingPages/hosting": { msg: "ok", data: [] },
        "/event/bookingPages": (_url: URL, request: { method(): string; postDataJSON(): unknown }) => {
          if (request.method() === "POST") {
            const body = request.postDataJSON() as { questions?: { id?: string }[] }
            saved.push(body)
            return { msg: "ok", data: { ...mine, ...body } }
          }
          return { msg: "ok", data: [mine] }
        },
      })
      await page.goto("/app/calendar/booking", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await press(page.getByText("Intro call").first())
      const group = page.getByRole("group", { name: "Questions" })
      await expect(group.getByLabel("Question 1", { exact: true })).toHaveValue("Company", { timeout: 60_000 })
      await press(group.getByRole("button", { name: "Move question 2 up" }))
      await press(group.getByRole("button", { name: "Add a question" }))
      await group.getByLabel("Question 5", { exact: true }).fill("Where did you hear of us?")
      if (touch) await fitsAFinger(page, group)
      await endsOnScreen(group)
      await group.scrollIntoViewIfNeeded()
      await questionShot(page, viewport.width, "0-editor")
      await press(page.getByRole("button", { name: "Save", exact: true }))
      await expect.poll(() => saved.length, { timeout: 30_000 }).toBe(1)
      expect(saved[0].questions!.map((q) => q.id)).toEqual(["q-topic", "q-co", "q-size", "q-tel", undefined])
    })
  })
}

test.describe("a booking page's questions when their chunk doesn't load, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("the form says so with a finger-sized Try again, and a submit without them shows the server's refusal", async ({ page }, testInfo) => {
    const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
    await stubAt(page, testInfo, NOW, { ...PAGE(NOW), questions: QUESTIONS } as ReturnType<typeof PAGE>)
    // The questions' chunk is the one script that draws [data-guest-questions]: it fails as a dropped connection would.
    await page.route(/\/_next\/static\/.+\.js(\?|$)/, async (route) => {
      const res = await route.fetch()
      const body = await res.text()
      if (body.includes("data-guest-questions")) return route.abort("connectionfailed")
      return route.fulfill({ response: res, body })
    })
    const bodies: { answers?: unknown }[] = []
    await page.route(
      (url) => url.origin !== app.origin && url.pathname.endsWith(`/public/book/${SLUG}`),
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback()
        const origin = route.request().headers()["origin"] || app.origin
        bodies.push(route.request().postDataJSON() as { answers?: unknown })
        await route.fulfill({
          status: 400,
          headers: { "access-control-allow-origin": origin, "access-control-allow-credentials": "true" },
          json: { msg: "Answer “Company”." },
        })
      },
    )
    await page.goto(`/book/${SLUG}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await page.locator("[data-available]").first().tap()
    await page.locator("[data-slot] button").first().tap()
    await page.locator("[data-slot-next]").tap()
    const down = page.getByRole("alert").filter({ hasText: "The questions didn't load." })
    await expect(down).toBeVisible({ timeout: 30_000 })
    const again = await down.getByRole("button", { name: "Try again" }).boundingBox()
    expect(again?.height ?? 0).toBeGreaterThanOrEqual(44)
    await questionShot(page, 390, "5-down")
    const form = page.locator("[data-guest-form]")
    await form.getByLabel("Name", { exact: true }).fill("Jordan")
    await form.getByLabel("Email", { exact: true }).fill("jordan@example.com")
    await page.locator("[data-book-button]").tap()
    await expect(page.getByText("Answer “Company”.")).toBeVisible({ timeout: 30_000 })
    expect(bodies).toHaveLength(1)
    expect(bodies[0].answers).toBeUndefined()
  })
})
