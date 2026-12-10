import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { AI_READS, CALENDAR_READS, SAM, reviewShot, stubBackend } from "./stubbedApp"

// The organiser sees who declined the old time (gcal-16 W). Sam moved his
// launch review; Jonas had declined the old time, so his answer no longer
// counts (needs_action) and the server sends what he said as earlier_answer.
// His row says so in one quiet line, and the can't-go offer, which only reads
// answers that count, stays away.

const NOW = new Date(2026, 9, 21, 10, 0)
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).toISOString()
const person = (uuid: string, name: string) => ({ user_uuid: uuid, user_name: name, user_full_name: name, user_email_id: `${name.split(" ")[0].toLowerCase()}@example.com` })
const ME = { ...SAM, user_name: "Sam Rivera" }
const MAYA = person("5e1f0000-0000-4000-8000-0000000000a2", "Maya Chen")
// A long name, to see the line wrap under it at 390.
const JONAS = person("5e1f0000-0000-4000-8000-0000000000b3", "Jonas Alexander Weber-Lindqvist")

const LAUNCH = "0b8a3c1e-1d2f-4a5b-8c7d-9e0f1a2b3c21"

function launch() {
  return {
    event_uuid: LAUNCH, event_title: "Launch review", event_start_time: at(22, 14), event_end_time: at(22, 15),
    event_description: "<p>Walk the checklist, then decide go or no-go.</p>",
    event_created_by: ME, event_participants: [MAYA, JONAS],
    event_guests: [
      { user_uuid: MAYA.user_uuid, role: "required", response: "accepted" },
      // Declined the old time at 16:00 yesterday, 18 hours before NOW.
      { user_uuid: JONAS.user_uuid, role: "required", response: "needs_action", earlier_answer: { response: "declined", answered_at: at(20, 16) } },
    ],
  }
}

async function signIn(page: Page, testInfo: TestInfo) {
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
    "/event/getEvents": () => ({ msg: "ok", data: [launch()] }),
    "/event/getEvent/": () => ({ msg: "ok", data: launch() }),
    "/calendar/events/": (url: URL) => {
      if (url.pathname.endsWith("/artefacts")) return { msg: "ok", data: [] }
      const e = launch()
      return { msg: "ok", data: { id: LAUNCH, title: e.event_title, notes: "", start: { at: e.event_start_time }, end: { at: e.event_end_time }, all_day: false, sequence: 2, kind: "event", attendees: [], organiser: { user_uuid: ME.user_uuid }, email_on_answers: false } }
    },
    "/event/bookingPages": { msg: "ok", data: [] },
  })
}

for (const theme of ["light", "dark"] as const) {
  for (const [width, phone] of [[1280, false], [390, true]] as const) {
    test.describe(`a guest's answer to the old time at ${width}, ${theme}`, () => {
      test.use({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })

      test("the organiser sees who declined the old time, and no can't-go offer for it", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await signIn(page, testInfo)
        await page.goto(`/app/calendar/event/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const jonas = page.locator("[data-event-guests] li").filter({ hasText: JONAS.user_full_name })
        await expect(jonas).toContainText("declined the old time 18h ago", { timeout: 60_000 })
        // His answer word is the one that counts now; the line is quiet, under his name.
        await expect(jonas).toHaveAttribute("data-guest-row", "needs_action")
        await expect(jonas).toContainText("no answer yet")
        await expect(jonas.getByText("declined the old time 18h ago")).toHaveClass(/text-meta/)
        // Maya answered the time it is at: no line under her.
        const maya = page.locator("[data-event-guests] li").filter({ hasText: "Maya Chen" })
        await expect(maya).toContainText("going")
        await expect(maya).not.toContainText("old time")
        // The offer reads answers that count: a decline of the old time isn't one.
        await expect(page.locator("[data-reschedule-offer]")).toHaveCount(0)
        // At 390 the long name truncates and the line wraps: nothing scrolls sideways,
        // the page or the panel, and his answer word stays inside the panel.
        await jonas.scrollIntoViewIfNeeded()
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        expect(overflow).toBeLessThanOrEqual(0)
        const panel = page.locator("[data-event-panel] [data-radix-scroll-area-viewport]").first()
        expect(await panel.evaluate((n) => [n.scrollWidth - n.clientWidth, n.scrollLeft])).toEqual([0, 0])
        const word = await jonas.getByText("no answer yet").boundingBox()
        const edge = await panel.boundingBox()
        expect(word && edge && word.x + word.width <= edge.x + edge.width).toBe(true)
        await reviewShot(page, "old-time-answer", theme)
      })
    })
  }
}
