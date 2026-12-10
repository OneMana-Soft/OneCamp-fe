import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { AI_READS, CALENDAR_READS, SAM, reviewShot, stubBackend } from "./stubbedApp"

// A view switch asks the server for nothing (gcal-10 + fluid-10, C3 S1 item D).
// The calendar reads one month grid around its date (lib/calendar/viewRange.ts
// askedRange, the read keyed by that range in components/calendar/calendarApp.tsx),
// so Week -> Month -> Day -> Week within one month, or Day -> Month -> Day on a
// phone, sends no second events request: the switch only draws what it holds.

// A Wednesday in mid-October: its day, its week and its month grid are one read.
const NOW = new Date(2026, 9, 14, 10, 0)
const EVENT = "c3d10000-0000-4000-8000-0000000000d1"
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
const event = {
  event_uuid: EVENT,
  event_title: "Launch review",
  event_start_time: new Date(2026, 9, 14, 14).toISOString(),
  event_end_time: new Date(2026, 9, 14, 15).toISOString(),
  event_created_by: SAM,
  event_participants: [],
  event_reminders: [10],
  event_reminders_default: true,
}
const YOUR_WEEK = {
  meeting_minutes: 60, one_on_one_minutes: 0, group_minutes: 60, meetings: 1, average_meeting_minutes: 60,
  focus_minutes: 0, own_minutes: 0, away_minutes: 0, has_hours: true, working_minutes: 2400, free_minutes: 2340,
  to_answer: 0, usual_meeting_minutes: 60, people: [],
}

/** Opens the calendar on NOW in `view`; returns the events requests' ranges, as they are asked. */
async function openCalendar(page: Page, testInfo: TestInfo, view: string) {
  const asked: string[] = []
  await page.clock.setFixedTime(NOW)
  await page.addInitScript(() => {
    try {
      localStorage.setItem("oc_keys_tip_seen", "1")
    } catch {
      /* storage blocked */
    }
  })
  await stubBackend(page, testInfo, {
    ...AI_READS,
    ...CALENDAR_READS,
    "/config/client": { msg: "ok", data: { features: { calendar_repeats: true, ai: true } } },
    "/activity/unified": { msg: "ok", data: { has_more: false, activities: [] } },
    "/event/getEvents": (url: URL) => {
      asked.push(`${url.searchParams.get("startDate")} - ${url.searchParams.get("endDate")}`)
      return { msg: "ok", data: [event] }
    },
    "/event/getEvent/": { msg: "ok", data: event },
    "/event/bookingPages": { msg: "ok", data: [] },
    "/calendar/insights": { msg: "ok", data: YOUR_WEEK },
    "/calendar/calendars/events": { msg: "ok", data: [], truncated: false },
  })
  await page.goto(`/app/calendar?date=${ymd(NOW)}&view=${view}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.locator(`[data-event-uuid="${EVENT}"]`).first()).toBeVisible({ timeout: 60_000 })
  return asked
}

/** Presses a view's button and waits until that view is on and draws the event. */
async function switchTo(page: Page, label: string) {
  const button = page.getByRole("group", { name: "View" }).getByRole("button", { name: label, exact: true })
  await button.click()
  await expect(button).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator(`[data-event-uuid="${EVENT}"]`).first()).toBeVisible({ timeout: 30_000 })
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, phone] of [[1280, false], [390, true]] as const) {
    test.describe(`a view switch within one month at ${width}, ${theme}`, () => {
      test.use({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })

      test("reads the view once and the next month once, and a switch reads nothing", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const views = phone ? ["Month", "Day"] : ["Month", "Day", "Week"]
        // The reads by name, built from NOW. A read asks whole months, from the first
        // month's first local (IST) instant to the last month's last. NOW's Monday-start
        // month grid (28 Sep .. 1 Nov) is one span read, its first day's month to its
        // last day's (Sep .. Nov). Once that read settles, the idle read-ahead asks ONE
        // month more: the month after the grid's last (December), never one the span read.
        const read = (from: Date, to: Date) => {
          const start = new Date(from.getFullYear(), from.getMonth(), 1)
          const end = new Date(to.getFullYear(), to.getMonth() + 1, 1, 0, 0, 0, -1)
          return `${start.toISOString()} - ${end.toISOString()}`
        }
        const gridFirst = new Date(NOW.getFullYear(), NOW.getMonth(), 1)
        gridFirst.setDate(1 - ((gridFirst.getDay() + 6) % 7))
        const gridLast = new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0)
        gridLast.setDate(gridLast.getDate() + ((7 - gridLast.getDay()) % 7))
        const nextMonth = new Date(gridLast.getFullYear(), gridLast.getMonth() + 1, 1)
        const span = read(gridFirst, gridLast)
        const next = read(nextMonth, nextMonth)
        const asked = await openCalendar(page, testInfo, phone ? "day" : "week")
        await expect
          .poll(() => asked, { message: `the read-ahead's read of the next month, ${next}`, timeout: 30_000 })
          .toContain(next)
        // The view's span once, then that one month once: nothing else, nothing twice.
        expect(asked, "the events reads once the read-ahead's is in").toEqual([span, next])
        const first = [...asked]
        for (const label of views) {
          await switchTo(page, label)
          if (label === "Month") await reviewShot(page, "view-switch-month", theme)
        }
        // Long enough for a read the switch might have started to be asked.
        await page.waitForTimeout(1_000)
        expect(asked, `the events reads: first ${first.join(", ")}`).toEqual(first)
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow).toBeLessThanOrEqual(0)
      })

      // A press is drawn before its view; once the view is another, the button
      // pressed is the view shown, whichever way it came (CR-569 F1).
      test("the pressed button is the view shown after a key, Back and a drill", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await openCalendar(page, testInfo, phone ? "day" : "week")
        const pressed = page.getByRole("group", { name: "View" }).locator("button[aria-pressed=true]")
        const month = page.locator("[data-month-grid]")
        const toMonth = async () => {
          await press(page, phone, "Month")
          await expect(month).toBeVisible({ timeout: 30_000 })
          await expect(pressed).toHaveText("Month")
        }
        const start = phone ? "Day" : "Week"
        // A key back to the first view.
        await toMonth()
        await page.keyboard.press(start[0].toLowerCase())
        await expect(month).toBeHidden()
        await expect(pressed).toHaveText(start)
        // Back to the first view's address: a copy of it, then the month, then Back.
        await expect(page).toHaveURL(new RegExp(`view=${start.toLowerCase()}`))
        await page.waitForTimeout(1_500)
        await page.evaluate(() => history.pushState(history.state, "", location.href))
        await toMonth()
        await expect(page).toHaveURL(/view=month/)
        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`view=${start.toLowerCase()}`))
        await expect(month).toBeHidden()
        await expect(pressed).toHaveText(start)
        // A drill from the month into a day: the Calendars panel's mini-month at
        // 1280, a tap on a day of the month at 390.
        if (!phone) {
          await press(page, phone, "Day")
          await expect(pressed).toHaveText("Day")
        }
        await toMonth()
        if (phone) {
          const cell = page.locator(`[data-month-day="${new Date(2026, 9, 22).toISOString()}"]`)
          const box = (await cell.boundingBox())!
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 8)
        } else {
          await page.locator("[data-calendars-trigger]").click()
          await page.locator('[data-mini-month] [aria-label^="Thursday 22 October"]').click()
        }
        await expect(month).toBeHidden()
        await expect(page.locator("[data-time-grid-scroll]")).toBeVisible()
        await expect(pressed).toHaveText("Day")
      })

      // A press while a view's code loads, then another press: the last press
      // wins, the first view's code landing after it (CR-569 F2).
      test("Year then Day at once ends on Day, the year's code landing late", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const year = await holdYear(page)
        await openCalendar(page, testInfo, phone ? "agenda" : "week")
        const pressed = page.getByRole("group", { name: "View" }).locator("button[aria-pressed=true]")
        await press(page, phone, "Year")
        await press(page, phone, "Day")
        await expect(pressed).toHaveText("Day")
        await expect(page.locator("[data-time-grid-scroll]")).toBeVisible({ timeout: 30_000 })
        year.release()
        await page.waitForTimeout(3_000)
        expect(year.held(), "the year's code was asked for and held").toBe(true)
        await expect(pressed).toHaveText("Day")
        await expect(page.locator("[data-year-day]")).toHaveCount(0)
        await expect(page.locator("[data-time-grid-scroll]")).toBeVisible()
        await year.letGo()
      })

      // A way back to the view shown, taken while a press's code loads, ends
      // the press too: the view's key at 1280, a day of the week strip on a
      // phone on Day (CR-572 F6).
      test("Year pressed, then a way back to the view shown: the pressed button is the view shown", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const year = await holdYear(page)
        await openCalendar(page, testInfo, phone ? "day" : "week")
        const pressed = page.getByRole("group", { name: "View" }).locator("button[aria-pressed=true]")
        const start = phone ? "Day" : "Week"
        await expect(pressed).toHaveText(start)
        await press(page, phone, "Year")
        await expect(pressed).toHaveText("Year")
        if (phone) await page.locator("[data-week-strip] button").first().tap()
        else await page.keyboard.press("w")
        await expect(pressed).toHaveText(start)
        year.release()
        await page.waitForTimeout(3_000)
        expect(year.held(), "the year's code was asked for and held").toBe(true)
        await expect(pressed).toHaveText(start)
        await expect(page.locator("[data-year-day]")).toHaveCount(0)
        await expect(page.locator("[data-time-grid-scroll]")).toBeVisible()
        await year.letGo()
      })
    })
  }
}

/**
 * Holds the year's code until release(), from the page's first load: the
 * desk's idle warm-up asks for it too, and it may not land before a press.
 * The route never throws and never outlives its test (V-1695): a read cut
 * short (read ECONNRESET) hands the chunk back to the browser, a closing page
 * ends the request, a closed page releases the hold, and letGo() takes the
 * route off before the test ends.
 */
async function holdYear(page: Page) {
  let release: () => void = () => {}
  const held = new Promise<void>((r) => (release = r))
  let asked = false
  page.once("close", () => release())
  await page.route("**/_next/static/chunks/**", async (route) => {
    const fetched = await route
      .fetch()
      .then(async (response) => ({ response, body: await response.text() }))
      .catch(() => null)
    if (!fetched) {
      await (page.isClosed() ? route.abort() : route.continue()).catch(() => {})
      return
    }
    if (fetched.body.includes("data-year-day")) {
      asked = true
      await held
    }
    await route.fulfill(fetched).catch(() => {})
  })
  return {
    release: () => release(),
    held: () => asked,
    /** Releases the hold and takes the page's routes off, as the test's last step. */
    letGo: async () => {
      release()
      await page.unrouteAll({ behavior: "ignoreErrors" })
    },
  }
}

/** A view's button pressed: a tap on a phone, a click on the desk. */
async function press(page: Page, phone: boolean, label: string) {
  const button = page.getByRole("group", { name: "View" }).getByRole("button", { name: label, exact: true })
  if (phone) await button.tap()
  else await button.click()
}
