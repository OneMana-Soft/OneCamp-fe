import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"

import { reviewShot, SAM, stubBackend, type Answers } from "./stubbedApp"
import { expectTouchSize } from "./touchTarget"

// The one Event Form (calendar FORM): the full dialog, the event's panel and
// a phone's page edit with the same form. A new event takes a guest marked
// optional, what guests can do, a second reminder and a colour, and is
// created through the calendar's own API with each; the panel and the phone
// open the same rows with the event as it is. The week in colour (STEP5_PLAN
// §3 C): each event in its own camp hue, on the week and on a phone's agenda.
// With SHOTS_DIR set, each state is also saved for review, at the viewport
// and theme it ran in.

// Wednesday 21 October 2026, 10:00 on the browser's clock.
const NOW = new Date(2026, 9, 21, 10, 0)
const at = (day: number, h: number, m = 0) => new Date(2026, 9, day, h, m).toISOString()
const ME = { ...SAM, user_name: "Sam Rivera" }
const MAYA = { user_uuid: "5e1f0000-0000-4000-8000-0000000000a2", user_name: "Maya Chen", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const LAUNCH = "0b8a3c1e-1d2f-4a5b-8c7d-9e0f1a2b3c01"

const listed = () => ({
  event_uuid: LAUNCH,
  event_title: "Launch review",
  event_start_time: at(21, 14),
  event_end_time: at(21, 15),
  event_description: "<p>Walk the checklist, then decide go or no-go.</p>",
  event_created_by: ME,
  event_participants: [MAYA],
  event_guests: [{ user_uuid: MAYA.user_uuid, role: "required", response: "accepted" }],
  event_reminders: [10],
  event_reminders_default: true,
  event_hue: "moss",
  event_location: "Studio, second floor",
})

const apiEvent = () => ({
  id: LAUNCH,
  kind: "event",
  title: "Launch review",
  notes: "<p>Walk the checklist, then decide go or no-go.</p>",
  location: "Studio, second floor",
  start: { at: at(21, 14), zone: "Europe/London" },
  end: { at: at(21, 15) },
  all_day: false,
  sequence: 3,
  organiser: { user_uuid: ME.user_uuid },
  attendees: [{ user_uuid: MAYA.user_uuid, user_name: "Maya Chen", role: "required", response: "accepted" }],
  hue: "moss",
  transparency: "opaque",
  visibility: "default",
  guests_can_modify: false,
  guests_can_invite: true,
  guests_can_see_guests: true,
})

/** A week of meetings, one in each camp hue and one in the calendar's own colour. */
const colourful = () => {
  const day = (d: number, h: number, title: string, hue: string, minutes = 60) => ({
    event_uuid: `0b8a3c1e-1d2f-4a5b-8c7d-9e0f1a2b${String(d).padStart(2, "0")}${String(h).padStart(2, "0")}`,
    event_title: title,
    event_start_time: at(d, h),
    event_end_time: new Date(new Date(at(d, h)).getTime() + minutes * 60_000).toISOString(),
    event_created_by: ME,
    event_participants: [MAYA],
    event_reminders: [10],
    event_reminders_default: true,
    ...(hue ? { event_hue: hue } : {}),
  })
  return [
    listed(),
    day(19, 9, "Standup", "moss", 15),
    day(20, 9, "Standup", "moss", 15),
    day(22, 9, "Standup", "moss", 15),
    day(19, 11, "Launch sync", "lake"),
    day(20, 14, "Design critique", "dusk"),
    day(22, 11, "Customer call", "berry"),
    day(23, 10, "One-to-one with Maya", "sun", 30),
    day(23, 14, "Roadmap review", "sky"),
    day(22, 15, "Hiring debrief", ""),
  ]
}

// CR-113 S1: a meeting with guests whose read says which own time the server won't make while it keeps them, in the
// words the save would be refused with (own_time_refused).
const OWN_TIME_REFUSED = {
  focus: "Focus time is yours alone: it has no guests.",
  out_of_office: "An out of office is yours alone: it has no guests.",
  working_location: "A working location is yours alone: it has no guests.",
}

async function refuseOwnTime(page: Page) {
  await page.route(
    (url) => url.pathname.endsWith(`/calendar/events/${LAUNCH}`),
    (route) => (route.request().method() === "GET" ? route.fulfill({ json: { msg: "ok", data: { ...apiEvent(), own_time_refused: OWN_TIME_REFUSED } } }) : route.fallback()),
  )
}

// The edit offers those switches off and disabled, each saying why, its name dimmed so the row reads off (DB-52).
async function expectOwnTimeRefused(form: Locator) {
  await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue("Launch review", { timeout: 20_000 })
  for (const [label, kind] of [["Focus time", "focus"], ["Away", "out_of_office"], ["Working location", "working_location"]] as const) {
    const own = form.getByRole("switch", { name: new RegExp(`^${label}`) })
    await own.scrollIntoViewIfNeeded()
    await expect(own).toBeDisabled()
    await expect(own).toHaveAttribute("aria-checked", "false")
    await expect(own).toHaveAccessibleDescription(OWN_TIME_REFUSED[kind])
    // filter's inner locator is matched inside each row, so it starts from the page, not from the form
    const row = form.locator("[data-refused]").filter({ has: form.page().getByRole("switch", { name: new RegExp(`^${label}`) }) })
    await expect(row.locator("label > span").first()).toHaveClass(/(^| )text-ink-3( |$)/)
  }
}

async function openApp(page: Page, testInfo: TestInfo, path = "/app/calendar?date=2026-10-21&view=week", events: unknown[] = [listed()], more: Answers = {}) {
  const writes: { method: string; url: string; body: unknown }[] = []
  await page.clock.setFixedTime(NOW)
  await page.addInitScript(() => {
    try {
      localStorage.setItem("oc_keys_tip_seen", "1")
    } catch {
      /* storage blocked */
    }
  })
  await stubBackend(page, testInfo, {
    "/event/getEvents": { msg: "ok", data: events },
    "/event/getEvent/": { msg: "ok", data: listed() },
    "/calendar/events": (url: URL, request: Request) => {
      if (request.method() !== "GET") writes.push({ method: request.method(), url: url.pathname, body: request.postDataJSON() })
      if (request.method() === "POST" && url.pathname.endsWith("/calendar/events")) return { msg: "ok", data: { ...apiEvent(), id: "new-1" } }
      if (url.pathname.endsWith("/reminders")) return { msg: "ok", data: { minutes: [10, 30], default: false } }
      return { msg: "ok", data: apiEvent() }
    },
    "/user/searchUserAndChannelList": { msg: "ok", data: [{ user_uuid: MAYA.user_uuid, user_name: "Maya Chen", user_full_name: "Maya Chen" }] },
    "/integration/google-calendar/status": { msg: "ok", data: { isConnected: false } },
    "/user/assignedTaskList": { msg: "ok", data: { user_tasks: [] } },
    "/config/client": { msg: "ok", data: { features: { calendar_repeats: true } } },
    "/event/bookingPages": { msg: "ok", data: [] },
    "/event/suggestTimes": { msg: "ok", data: { suggestions: [] } },
    ...more,
  })
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 })
  return writes
}

/** Saved for review when SHOTS_DIR is set: name-<width>-<theme>.png, of the screen alone. */
async function shot(page: Page, name: string, theme: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await expect(page.getByText("Not in this test")).toHaveCount(0)
  await page.waitForTimeout(450)
  await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()?.width}-${theme}.png` })
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`the Event Form at 1280, ${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 900 }, colorScheme: theme })

    test("a new event takes an optional guest, what guests can do, a second reminder and a colour", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const writes = await openApp(page, testInfo)
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "New event" }).click()
      const dialog = page.locator("[data-event-dialog]")
      await dialog.getByRole("textbox", { name: "Title" }).fill("Pricing walkthrough")
      await shot(page, "dialog-new", theme)
      // "All day" is the shared SwitchRow (A6), a switch named by its label.
      const allDay = dialog.getByRole("switch", { name: "All day" })
      await allDay.scrollIntoViewIfNeeded()
      await expect(allDay).toHaveAttribute("aria-checked", "false")
      await shot(page, "form-all-day", theme)
      await dialog.getByRole("combobox", { name: "Guests" }).fill("Maya")
      await page.getByRole("option", { name: "Maya Chen" }).click()
      await dialog.getByRole("button", { name: "Mark Maya Chen optional" }).click()
      // The state is a chip by the name; the action says what it does now.
      await expect(dialog.locator("[data-optional-chip]")).toHaveText("Optional")
      await expect(dialog.getByRole("button", { name: "Make Maya Chen required" })).toHaveText("Make required")
      await dialog.getByRole("checkbox", { name: "Change the event" }).click()
      await dialog.locator("[data-form-guests]").scrollIntoViewIfNeeded()
      await shot(page, "dialog-guests", theme)
      await dialog.getByRole("button", { name: "Add a reminder" }).click()
      await dialog.getByRole("radio", { name: "Sun", exact: true }).click()
      await shot(page, "dialog-filled", theme)
      await dialog.getByRole("button", { name: "Create event" }).click()
      await expect(dialog).toHaveCount(0, { timeout: 20_000 })
      const created = writes.find((w) => w.method === "POST" && w.url.endsWith("/calendar/events"))
      expect(created?.body).toMatchObject({
        title: "Pricing walkthrough",
        hue: "sun",
        guests_can_modify: true,
        guests_can_invite: true,
        attendees: [{ user_uuid: MAYA.user_uuid, role: "optional" }],
      })
      const reminders = writes.find((w) => w.url.endsWith("/new-1/reminders"))
      expect((reminders?.body as { minutes: number[] }).minutes).toHaveLength(2)
    })

    // Head 5b (gcal-9b): out of office declines invitations for you, with a message.
    test("out of office declines new invitations with a message", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const writes = await openApp(page, testInfo)
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "New event" }).click()
      const dialog = page.locator("[data-event-dialog]")
      await dialog.getByRole("switch", { name: /^Away/ }).click()
      // Its rows sit right under the Away switch, as its children (DB-25).
      const under = await dialog.locator("[data-away-rows]").evaluate((el) => el.previousElementSibling?.textContent ?? "")
      expect(under).toMatch(/^Away/)
      const decline = dialog.getByRole("combobox", { name: "While you're away" })
      await decline.scrollIntoViewIfNeeded()
      await expect(decline).toHaveText("Don't decline")
      await expect(dialog.getByRole("textbox", { name: "Message with each decline" })).toHaveCount(0)
      await decline.click()
      await page.getByRole("option", { name: "Decline new invitations" }).click()
      await dialog.getByRole("textbox", { name: "Message with each decline" }).fill("Back Monday, ask Maya.")
      await shot(page, "form-out-of-office", theme)
      await dialog.getByRole("button", { name: "Create event" }).click()
      await expect(dialog).toHaveCount(0, { timeout: 20_000 })
      const created = writes.find((w) => w.method === "POST" && w.url.endsWith("/calendar/events"))
      expect(created?.body).toMatchObject({ kind: "out_of_office", out_of_office: { decline: "new", message: "Back Monday, ask Maya." } })
    })

    test("Find a time says it counts only your times when the workspace keeps busy times private", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, undefined, undefined, {
        "/event/suggestTimes": { msg: "ok", data: { suggestions: [{ start: at(22, 9), end: at(22, 9, 30), free: [ME.user_uuid], reason: "You're free" }], private: [MAYA.user_uuid] } },
      })
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "New event" }).click()
      const dialog = page.locator("[data-event-dialog]")
      await dialog.getByRole("combobox", { name: "Guests" }).fill("Maya")
      await page.getByRole("option", { name: "Maya Chen" }).click()
      await expect(dialog.getByText("Your workspace keeps when people are busy private, so these times count only yours.")).toBeVisible()
      await expect(dialog.getByText("When you're free this week, in your working hours.")).toBeVisible()
      await shot(page, "find-time-private", theme)
    })

    test("the week is in colour: each event in its own hue, the rest in the calendar's", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, undefined, colourful())
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      for (const [title, hue] of [["Launch sync", "lake"], ["Design critique", "dusk"], ["Customer call", "berry"], ["One-to-one with Maya", "sun"], ["Roadmap review", "sky"]]) {
        await expect(page.locator(`[data-hue-block][data-event-uuid]`, { hasText: title }).first()).toHaveAttribute("data-hue", hue)
      }
      await shot(page, "week-colour", theme)
    })

    test("the form's Colour row picks by key, the chosen swatch ringed", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo)
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "New event" }).click()
      const colours = page.locator("[data-event-dialog]").getByRole("radiogroup", { name: "Colour" })
      // The calendar's own colour is hollow, a ring in its hue, and says which.
      const calendar = colours.getByRole("radio", { name: "Calendar colour (Sun)" })
      await expect(calendar).toHaveAttribute("aria-checked", "true")
      await expect(calendar).toHaveAttribute("data-hollow", "true")
      await calendar.focus()
      await colours.scrollIntoViewIfNeeded()
      await shot(page, "colour-row-calendar", theme)
      await page.keyboard.press("ArrowRight")
      await expect(colours.getByRole("radio", { name: "Moss" })).toHaveAttribute("aria-checked", "true")
      await expect(colours.getByRole("radio", { name: "Moss" })).toBeFocused()
      await colours.scrollIntoViewIfNeeded()
      await shot(page, "colour-row", theme)
    })

    test("the panel edits the event in the same rows, with its colour, place and guests", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const writes = await openApp(page, testInfo)
      await page.locator(`[data-event-uuid="${LAUNCH}"]`).first().click()
      await page.locator("[data-event-card]").getByRole("button", { name: "Open details" }).click()
      await page.getByRole("button", { name: "Edit event" }).click()
      const form = page.locator("[data-event-edit]")
      await expect(form.getByRole("textbox", { name: "Title" })).toHaveValue("Launch review", { timeout: 20_000 })
      await expect(form.getByRole("radio", { name: "Moss" })).toHaveAttribute("aria-checked", "true")
      await expect(form.getByRole("textbox", { name: "Place" })).toHaveValue("Studio, second floor")
      const maya = form.getByRole("list", { name: "Guests" }).getByRole("listitem").first()
      await expect(maya).toContainText("Maya Chen")
      await expect(maya).toContainText("· going")
      // Notes kept as rich text read as text; the default reminder says so after its value.
      const notes = form.getByRole("textbox", { name: "Notes" })
      await expect(notes).toHaveValue("Walk the checklist, then decide go or no-go.")
      await expect(form.getByRole("combobox", { name: "Reminder 1", exact: true })).toHaveText("10 minutes before · your default")
      await expect(form.getByRole("combobox", { name: "Show as" })).toHaveText("Busy")
      await shot(page, "panel-edit", theme)
      // A change goes back as rich text, as the notes were kept.
      await notes.fill("Walk the checklist, then decide go or no-go.\nBring the numbers.")
      await page.locator("[data-panel-actions]").getByRole("button", { name: "Save" }).click()
      await page.getByRole("button", { name: "Don't send" }).click()
      await expect.poll(() => writes.find((w) => w.method === "PATCH")?.body, { timeout: 20_000 }).toMatchObject({
        notes: "<p>Walk the checklist, then decide go or no-go.</p><p>Bring the numbers.</p>",
      })
    })

    // CR-113 S1: a meeting with guests the server won't make own time while it keeps them. Its read says so, in the
    // words the save would be refused with; the edit offers those switches off and disabled, each saying why.
    test("an edit of a meeting with guests offers only the own time the server takes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo)
      await refuseOwnTime(page)
      await page.locator(`[data-event-uuid="${LAUNCH}"]`).first().click()
      await page.locator("[data-event-card]").getByRole("button", { name: "Open details" }).click()
      await page.getByRole("button", { name: "Edit event" }).click()
      await expectOwnTimeRefused(page.locator("[data-event-edit]"))
      await reviewShot(page, "own-time-refused", theme)
    })

    // V-34: the card's pencil is named Edit event and does what it says, as
    // Google Calendar's does: one press and the event is open, editing. Open
    // details is for reading.
    test("the card's Edit event opens the event already editing, in one press", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo)
      await page.locator(`[data-event-uuid="${LAUNCH}"]`).first().click({ timeout: 60_000 })
      await page.locator("[data-event-card]").getByRole("button", { name: "Edit event" }).click()
      await expect(page.locator("[data-event-edit]").getByRole("textbox", { name: "Title" })).toHaveValue("Launch review", { timeout: 20_000 })
      await shot(page, "card-pencil-edit", theme)
    })
  })

  test.describe(`the Event Form on a phone, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme })

    test("the agenda is in colour too", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, "/app/calendar?date=2026-10-21&view=agenda", colourful())
      // The agenda runs from today: Thursday's customer call, Friday's one-to-one.
      await expect(page.getByText("Customer call").first()).toBeVisible({ timeout: 60_000 })
      await shot(page, "agenda-colour", theme)
    })

    test("the form's Colour row is a finger's size", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, `/app/calendar/event/${LAUNCH}`)
      await expect(page.getByRole("heading", { name: "Launch review" })).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "Edit event" }).tap()
      const moss = page.locator("[data-event-edit]").getByRole("radio", { name: "Moss" })
      await expect(moss).toHaveAttribute("aria-checked", "true", { timeout: 20_000 })
      const box = await moss.boundingBox()
      expect(box && box.width >= 27.5, `a swatch is ${box?.width} px under a finger`).toBe(true)
      await moss.scrollIntoViewIfNeeded()
      await shot(page, "colour-row", theme)
    })

    test("the event's own page edits it with the same form", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, `/app/calendar/event/${LAUNCH}`)
      await expect(page.getByRole("heading", { name: "Launch review" })).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "Edit event" }).tap()
      await expect(page.locator("[data-event-edit]").getByRole("textbox", { name: "Title" })).toHaveValue("Launch review", { timeout: 20_000 })
      await shot(page, "phone-edit", theme)
    })

    // DB-53: on a phone the event's page is its edit, the same form, so a meeting with guests offers only the own time
    // the server takes there too.
    test("the event's own page offers only the own time the server takes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, "/app/calendar?date=2026-10-21&view=agenda")
      await refuseOwnTime(page)
      await page.goto(`/app/calendar/event/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(page.getByRole("heading", { name: "Launch review" })).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "Edit event" }).tap()
      await expectOwnTimeRefused(page.locator("[data-event-edit]"))
      await reviewShot(page, "own-time-refused", theme)
    })

    // V-34 on a phone: the sheet's pencil opens the event's own page editing,
    // in one tap, where it used to open the page to read.
    test("the sheet's Edit event opens the event's page already editing, in one tap", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      // From the agenda, a phone's list of the day (a tap on the day grid is a finding of its own).
      await openApp(page, testInfo, "/app/calendar?date=2026-10-21&view=agenda")
      await page.locator(`[data-event-uuid="${LAUNCH}"]`).first().tap({ timeout: 60_000 })
      const pencil = page.locator("[data-event-sheet]").getByRole("button", { name: "Edit event" })
      await expect(pencil).toBeVisible({ timeout: 20_000 })
      await pencil.tap()
      await expect(page.locator("[data-event-edit]").getByRole("textbox", { name: "Title" })).toHaveValue("Launch review", { timeout: 20_000 })
      await expect(page).toHaveURL(new RegExp(`/app/calendar/event/${LAUNCH}`))
      await shot(page, "sheet-pencil-edit", theme)
    })

    // Head 5b (gcal-9b) on a phone: Away on, its rows right under the switch in the sheet.
    test("out of office declines new invitations from the phone's sheet", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const writes = await openApp(page, testInfo)
      await page.getByRole("button", { name: "New event" }).tap({ timeout: 60_000 })
      const sheet = page.locator("[data-event-dialog]")
      const away = sheet.getByRole("switch", { name: /^Away/ })
      await away.scrollIntoViewIfNeeded()
      await away.tap()
      const decline = sheet.getByRole("combobox", { name: "While you're away" })
      await decline.scrollIntoViewIfNeeded()
      await decline.tap()
      await page.locator("[data-sheet-panel]").getByRole("option", { name: "Decline new invitations" }).tap()
      await expect(decline).toHaveText(/Decline new invitations/)
      const message = sheet.getByRole("textbox", { name: "Message with each decline" })
      await message.fill("Back Monday, ask Maya.")
      await message.blur()
      await sheet.locator("[data-away-rows]").scrollIntoViewIfNeeded()
      await shot(page, "phone-out-of-office", theme)
      await sheet.getByRole("button", { name: "Create event" }).tap()
      await expect(sheet).toHaveCount(0, { timeout: 20_000 })
      const created = writes.find((w) => w.method === "POST" && w.url.endsWith("/calendar/events"))
      expect(created?.body).toMatchObject({ kind: "out_of_office", out_of_office: { decline: "new", message: "Back Monday, ask Maya." } })
    })

    test("Find a time says it counts only your times when the workspace keeps busy times private", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, undefined, undefined, {
        "/event/suggestTimes": { msg: "ok", data: { suggestions: [{ start: at(22, 9), end: at(22, 9, 30), free: [ME.user_uuid], reason: "You're free" }], private: [MAYA.user_uuid] } },
      })
      await page.getByRole("button", { name: "New event" }).tap({ timeout: 60_000 })
      const sheet = page.locator("[data-event-dialog]")
      const guests = sheet.getByRole("combobox", { name: "Guests" })
      await guests.scrollIntoViewIfNeeded()
      await guests.fill("Maya")
      await page.getByRole("option", { name: "Maya Chen" }).tap()
      const note = sheet.getByText("Your workspace keeps when people are busy private, so these times count only yours.")
      await note.scrollIntoViewIfNeeded()
      await expect(note).toBeVisible()
      await expect(sheet.getByText("When you're free this week, in your working hours.")).toBeVisible()
      await shot(page, "find-time-private", theme)
    })
  })
}

// Head 5d (gcal-9b's last part), Google Calendar's working location: a weekly
// "Home" made with the form's switch and its quick places, all day, never busy,
// with no guests and never sent to Google; on its day as a chip; changed to
// Office for all its days with its rule kept (V-2); deleted from its details.
// A meeting's form says where each guest works that day. With SHOTS_DIR set,
// each state is saved through reviewShot at its width and theme.
const PLACE = "0b8a3c1e-1d2f-4a5b-8c7d-9e0f1a2b3c0d"
const PLACE_DAY = `${PLACE}_20261021`
const WEEKLY = "FREQ=WEEKLY;BYDAY=WE"
const placeListed = (title: string) => ({
  event_uuid: PLACE_DAY,
  event_title: title,
  event_start_time: "2026-10-21T00:00:00Z",
  event_end_time: "2026-10-22T00:00:00Z",
  event_all_day: true,
  event_start_date: "2026-10-21",
  event_end_date: "2026-10-22",
  event_created_by: ME,
  event_participants: [],
  event_working_location: title,
  event_location: title,
})
const placeApi = (id: string, title: string) => ({
  id,
  kind: "working_location",
  title,
  notes: "",
  location: title,
  start: { date: "2026-10-21" },
  end: { date: "2026-10-22" },
  all_day: true,
  recurrence: { rule: WEEKLY },
  sequence: 1,
  organiser: { user_uuid: ME.user_uuid },
  attendees: [],
  transparency: "transparent",
  visibility: "default",
  guests_can_modify: false,
  guests_can_invite: false,
  guests_can_see_guests: true,
})

/** The calendar, with a working location the stub keeps: made by a POST, renamed by a PATCH, gone after a DELETE. */
async function openPlaces(page: Page, testInfo: TestInfo, path: string) {
  const writes: { method: string; url: string; body: unknown }[] = []
  let place = ""
  const titleIn = (request: Request) => (request.postDataJSON() as { title?: string } | null)?.title
  await openApp(page, testInfo, path, [], {
    "/event/getEvents": () => ({ msg: "ok", data: [listed(), ...(place ? [placeListed(place)] : [])] }),
    "/event/getEvent/": (url: URL) => ({ msg: "ok", data: place && url.pathname.includes(PLACE) ? placeListed(place) : listed() }),
    "/calendar/events": (url: URL, request: Request) => {
      const method = request.method()
      const mine = url.pathname.includes(PLACE)
      if (method !== "GET") writes.push({ method, url: `${url.pathname}${url.search}`, body: request.postDataJSON() })
      if (method === "POST" && url.pathname.endsWith("/calendar/events")) {
        place = titleIn(request) ?? ""
        return { msg: "ok", data: placeApi(PLACE, place) }
      }
      if (method === "PATCH" && mine) place = titleIn(request) ?? place
      if (method === "DELETE" && mine) {
        place = ""
        return { msg: "ok", data: null }
      }
      if (url.pathname.endsWith("/reminders")) return { msg: "ok", data: mine ? { minutes: [], default: true } : { minutes: [10, 30], default: false } }
      return { msg: "ok", data: mine ? placeApi(PLACE_DAY, place) : apiEvent() }
    },
  })
  return writes
}

for (const theme of ["light", "dark"] as const) {
  for (const phone of [false, true]) {
    test.describe(`a working location ${phone ? "on a phone" : "at 1280"}, ${theme}`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 900 }, colorScheme: theme })
      const press = (l: Locator) => (phone ? l.tap() : l.click())

      test("Home every week, then Office for all its days with its rule kept, then deleted", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        // A phone opens an event from its agenda (a tap on the day grid is a finding of its own).
        const writes = await openPlaces(page, testInfo, `/app/calendar?date=2026-10-21&view=${phone ? "agenda" : "week"}`)
        await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
        await press(page.getByRole("button", { name: "New event" }))
        const form = page.locator("[data-event-dialog]")
        const on = form.getByRole("switch", { name: /^Working location/ })
        const blockTime = form.getByRole("button", { name: "Block time for a task" })
        await expect(blockTime).toHaveCount(1)
        // Own time of any kind isn't time for a task, by one rule: Focus time and Away hide the row too. Each names an
        // empty title for itself, so the title is emptied again after.
        for (const kind of ["Focus time", "Away"]) {
          const own = form.getByRole("switch", { name: new RegExp(`^${kind}`) })
          await own.scrollIntoViewIfNeeded()
          await press(own)
          await expect(blockTime).toHaveCount(0)
          await press(own)
          await expect(blockTime).toHaveCount(1)
        }
        await form.getByRole("textbox", { name: "Title" }).fill("")
        await on.scrollIntoViewIfNeeded()
        await press(on)
        // Where you are all day isn't time for a task (DB-50): its row goes while the switch is on, and comes back off.
        await expect(blockTime).toHaveCount(0)
        await press(on)
        await expect(blockTime).toHaveCount(1)
        await press(on)
        await expect(blockTime).toHaveCount(0)
        // Its quick places sit right under its switch, as its children; the title asks where.
        const places = form.locator("[data-place-rows]")
        expect(await places.evaluate((el) => el.previousElementSibling?.textContent ?? "")).toMatch(/^Working location/)
        const title = form.getByRole("textbox", { name: "Title" })
        await expect(title).toHaveAttribute("placeholder", "Where you're working")
        // Where you are, not a meeting: no place of its own and no reminders.
        await expect(form.getByRole("textbox", { name: "Place" })).toHaveCount(0)
        await expect(form.getByRole("combobox", { name: "Reminder 1", exact: true })).toHaveCount(0)
        // Empty, it says what's missing in the server's words, and makes nothing.
        await press(form.getByRole("button", { name: "Create event" }))
        await expect(form.getByRole("alert")).toHaveText("Say where you're working")
        expect(writes.filter((w) => w.method === "POST")).toHaveLength(0)
        await title.scrollIntoViewIfNeeded()
        await reviewShot(page, "wloc-empty", theme)
        const home = places.getByRole("button", { name: "Home" })
        await press(home)
        await expect(home).toHaveAttribute("aria-pressed", "true")
        await expect(title).toHaveValue("Home")
        // Put right, the alert goes (DB-51): once a save was stopped, the form says the problem as it stands.
        await expect(form.getByRole("alert")).toHaveCount(0)
        const repeat = form.getByRole("combobox", { name: "Repeat" })
        await repeat.scrollIntoViewIfNeeded()
        await press(repeat)
        await press((phone ? page.locator("[data-sheet-panel]") : page).getByRole("option", { name: "Weekly on Wednesday" }))
        await expect(repeat).toHaveText(/Weekly on Wednesday/)
        await places.scrollIntoViewIfNeeded()
        await reviewShot(page, "wloc-home", theme)
        await press(form.getByRole("button", { name: "Create event" }))
        await expect(form).toHaveCount(0, { timeout: 20_000 })
        const made = writes.find((w) => w.method === "POST")?.body
        expect(made).toMatchObject({ kind: "working_location", title: "Home", location: "Home", attendees: [], transparency: "transparent", recurrence: { rule: WEEKLY }, start: { date: "2026-10-21" } })
        expect(made).not.toHaveProperty("sync_to_google")

        // On its day, as a chip with its place.
        const chip = page.locator(`[data-event-uuid="${PLACE_DAY}"]`).first()
        await expect(chip).toContainText("Home", { timeout: 20_000 })

        // Office for all its days: the place moves with the title, and the rule stays (V-2).
        await press(chip)
        if (phone) {
          await press(page.locator("[data-event-sheet]").getByRole("button", { name: "Edit event" }))
        } else {
          await page.locator("[data-event-card]").getByRole("button", { name: "Open details" }).click()
          await page.getByRole("button", { name: "Edit event" }).click()
        }
        const edit = page.locator("[data-event-edit]")
        await expect(edit.getByRole("textbox", { name: "Title" })).toHaveValue("Home", { timeout: 20_000 })
        const office = edit.locator("[data-place-rows]").getByRole("button", { name: "Office" })
        await office.scrollIntoViewIfNeeded()
        await press(office)
        await expect(edit.getByRole("textbox", { name: "Title" })).toHaveValue("Office")
        await press(page.getByRole("button", { name: "Save", exact: true }))
        const change = page.getByRole("dialog", { name: "Change a repeating event" })
        await press(change.getByRole("radio", { name: "All events" }))
        await press(change.getByRole("button", { name: "Save" }))
        await expect.poll(() => writes.find((w) => w.method === "PATCH")?.body, { timeout: 20_000 }).toMatchObject({ scope: "all", title: "Office", location: "Office" })
        expect(writes.find((w) => w.method === "PATCH")?.body).not.toHaveProperty("recurrence")

        // A change to all its days closes its details, back on the day with the new place.
        await expect(chip).toContainText("Office", { timeout: 20_000 })
        // Deleted from its details, all its days, and gone from the day.
        await press(chip)
        await press(page.locator("[data-event-card]").getByRole("button", { name: "Open details" }))
        if (phone) {
          await expect(page.getByRole("heading", { name: "Office" })).toBeVisible({ timeout: 20_000 })
          await press(page.getByRole("button", { name: "More actions" }))
          await press(page.getByRole("menuitem", { name: "Delete event" }))
        } else {
          await page.locator("[data-panel-actions]").getByRole("button", { name: "Delete event" }).click()
        }
        const gone = page.getByRole("dialog", { name: "Delete a repeating event" })
        await press(gone.getByRole("radio", { name: "All events" }))
        await press(gone.getByRole("button", { name: "Delete" }))
        await expect.poll(() => writes.find((w) => w.method === "DELETE")?.url, { timeout: 20_000 }).toContain("scope=all")
        await expect(page.locator(`[data-event-uuid="${PLACE_DAY}"]`)).toHaveCount(0, { timeout: 20_000 })
      })

      test("a meeting's form says where each guest works that day", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        await openApp(page, testInfo, phone ? `/app/calendar/event/${LAUNCH}` : undefined, undefined, {
          "/event/hours": { msg: "ok", data: {}, where: { [MAYA.user_uuid]: "Lisbon office" } },
        })
        if (phone) {
          await expect(page.getByRole("heading", { name: "Launch review" })).toBeVisible({ timeout: 60_000 })
          await press(page.getByRole("button", { name: "Edit event" }))
        } else {
          await page.locator(`[data-event-uuid="${LAUNCH}"]`).first().click({ timeout: 60_000 })
          await page.locator("[data-event-card]").getByRole("button", { name: "Open details" }).click()
          await page.getByRole("button", { name: "Edit event" }).click()
        }
        const where = page.locator("[data-event-edit] [data-guest-where]")
        await expect(where).toHaveText("Maya: Lisbon office", { timeout: 20_000 })
        await where.scrollIntoViewIfNeeded()
        await reviewShot(page, "wloc-where", theme)
      })
    })
  }
}

// Custom repeat is a dialog drawn inside New event's form, and React carried
// its own form's submit through the dialog's portal to the event's: Done made
// the event at once, with the rule from before the pick (CODE-REVIEWER-894, 9
// Dec). The dialog's edge stops it: Done closes Custom repeat and sends
// nothing, New event stays open, and Create event makes the event once.
// And Done's rule sticks: inside a form, Radix's select draws a native select
// that answered the new value with "" before its row was there, and the Repeat
// row read "" as Doesn't repeat (REPEATSEL-1, 9 Dec: components/ui/select.tsx
// takes no "" as a pick).
for (const theme of ["light", "dark"] as const) {
  for (const phone of [false, true]) {
    test.describe(`Custom repeat in New event ${phone ? "on a phone" : "at 1280"}, ${theme}`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 900 }, colorScheme: theme })
      const press = (l: Locator) => (phone ? l.tap() : l.click())

      test("Done sets the rule and sends nothing, New event stays open, and the event is made once with it", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const writes = await openApp(page, testInfo)
        await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
        await press(page.getByRole("button", { name: "New event" }))
        const form = page.locator("[data-event-dialog]")
        await form.getByRole("textbox", { name: "Title" }).fill("Planning")
        const repeat = form.getByRole("combobox", { name: "Repeat" })
        await repeat.scrollIntoViewIfNeeded()
        await press(repeat)
        await press((phone ? page.locator("[data-sheet-panel]") : page).getByRole("option", { name: "Custom…" }))
        const custom = page.locator("[data-custom-repeat]")
        await custom.getByRole("spinbutton", { name: "Every" }).fill("2")
        await reviewShot(page, "custom-repeat-in-new-event", theme)
        await press(custom.getByRole("button", { name: "Done" }))
        await expect(custom).toHaveCount(0)
        await expect(repeat).toHaveText(/2 weeks/)
        await expect(form).toBeVisible()
        expect(writes.filter((w) => w.method === "POST")).toHaveLength(0)
        await press(form.getByRole("button", { name: "Create event" }))
        await expect(form).toHaveCount(0, { timeout: 20_000 })
        const made = writes.filter((w) => w.method === "POST" && w.url.endsWith("/calendar/events"))
        expect(made).toHaveLength(1)
        expect(made[0].body).toMatchObject({ title: "Planning", recurrence: { rule: expect.stringContaining("INTERVAL=2") } })
      })
    })
  }
}

// A select in a sheet is a panel of that sheet, with Back and its name: a
// phone never stacks a second sheet over the one it is in (components/ui/select,
// through the combobox's sheet panels).
test.describe("a select in the new event's sheet, on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test("opens as a panel of the sheet, and a tap picks what the event is created with", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const writes = await openApp(page, testInfo)
    await page.getByRole("button", { name: "New event" }).tap({ timeout: 60_000 })
    const sheet = page.locator("[data-event-dialog]")
    await sheet.getByRole("textbox", { name: "Title" }).fill("Pricing walkthrough")
    const showAs = sheet.getByRole("combobox", { name: "Show as" })
    await showAs.scrollIntoViewIfNeeded()
    await showAs.tap()

    const panel = page.locator("[data-sheet-panel]")
    await expect(panel).toBeVisible()
    await expect(page.locator('[data-vaul-drawer][data-state="open"]'), "one sheet, not a sheet over a sheet").toHaveCount(1)
    await expect(page.getByRole("button", { name: "Back" })).toBeVisible()
    await expect(page.getByRole("heading", { name: "Show as" })).toBeVisible()
    await panel.getByRole("option", { name: "Free" }).tap()
    await expect(panel).toHaveCount(0)
    await expect(showAs).toHaveText(/Free/)

    await sheet.getByRole("button", { name: "Create event" }).tap()
    await expect(sheet).toHaveCount(0, { timeout: 20_000 })
    const created = writes.find((w) => w.method === "POST" && w.url.endsWith("/calendar/events"))
    expect(created?.body).toMatchObject({ title: "Pricing walkthrough", transparency: "transparent" })
  })
})

/**
 * Watches the page for an overlay's exit: each dialog or sheet whose data-state turns "closed" while it is still
 * drawn, with whether it takes a press then. The shell drew its overlays as `{ui.X.isOpen && <X />}`, so a close
 * took one out at once, no exit drawn (UX review 7 Dec, A33): nothing was ever seen closed.
 */
async function watchExits(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { exits: string[] }
    w.exits = []
    new MutationObserver((records) => {
      for (const r of records) {
        const el = r.target as HTMLElement
        if (el.getAttribute("data-state") !== "closed" || !/^(dialog|alertdialog)$/.test(el.getAttribute("role") ?? "")) continue
        w.exits.push(getComputedStyle(el).pointerEvents)
      }
    }).observe(document.body, { attributes: true, attributeFilter: ["data-state"], subtree: true })
  })
}
const exits = (page: Page) => page.evaluate(() => (window as unknown as { exits: string[] }).exits)

for (const theme of ["light", "dark"] as const) {
  test.describe(`the shell's overlays close with their exit, at 1280, ${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 900 }, colorScheme: theme })

    test("the app's new-event dialog fades out, taking no press as it goes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo)
      await expect(page.locator(`[data-event-uuid="${LAUNCH}"]`).first()).toBeVisible({ timeout: 60_000 })
      await page.keyboard.press("ControlOrMeta+k")
      const palette = page.getByRole("dialog", { name: "Search, jump, or ask" })
      await expect(palette).toBeVisible({ timeout: 30_000 })
      await palette.locator("[cmdk-input]").fill("Create calendar event")
      await palette.getByRole("option", { name: /^Create calendar event/ }).first().click()
      const dialog = page.locator("[data-event-dialog]")
      await expect(dialog.getByRole("textbox", { name: "Title" })).toBeVisible({ timeout: 30_000 })
      await page.waitForTimeout(400)
      await watchExits(page)
      await page.keyboard.press("Escape")
      await expect.poll(() => exits(page), { timeout: 5_000 }).toContain("none")
      expect(await exits(page)).not.toContain("auto")
      await expect(dialog).toHaveCount(0, { timeout: 5_000 })
    })
  })

  test.describe(`the shell's overlays close with their exit, on a phone, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme })

    test("Calendar options slides away, taking no press as it goes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, "/app/calendar?date=2026-10-21&view=agenda")
      await page.getByRole("button", { name: "Calendar options" }).tap({ timeout: 60_000 })
      const sheet = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Show my calendar in another app" }) })
      await expect(sheet).toBeVisible({ timeout: 30_000 })
      await page.waitForTimeout(600)
      await watchExits(page)
      await page.keyboard.press("Escape")
      await expect.poll(() => exits(page), { timeout: 5_000 }).toContain("none")
      expect(await exits(page)).not.toContain("auto")
      await expect(sheet).toHaveCount(0, { timeout: 5_000 })
      await shot(page, "options-closed", theme)
    })

    // wZ40y (9 Dec): the sheet took no press as it went, but its scrim did (Radix draws vaul's overlay with an inline
    // pointer-events: auto), so for the whole exit a tap on the page fell on the scrim and did nothing: Cancel reply
    // under a message's sheet. The scrim's exit takes no press either (app/overlay.css): the tap lands where it falls.
    test("a tap on the page as Calendar options slides away lands on the page", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, "/app/calendar?date=2026-10-21&view=agenda")
      const options = page.getByRole("button", { name: "Calendar options" })
      await expect(options).toBeVisible({ timeout: 60_000 })
      // Where it is, read now: the open sheet hides the page from the accessibility tree.
      const at = (await options.boundingBox())!
      await options.tap()
      const sheet = page.getByRole("dialog").filter({ has: page.getByRole("button", { name: "Show my calendar in another app" }) })
      await expect(sheet).toBeVisible({ timeout: 30_000 })
      await page.waitForTimeout(600)
      // What each click lands on, and whether a sheet's scrim was on its way out then.
      await page.evaluate(() => {
        const w = window as unknown as { taps: { on: string; scrimGoing: boolean }[] }
        w.taps = []
        addEventListener(
          "click",
          (e) => {
            const t = e.target as Element
            const on = t.closest("[data-vaul-overlay]") ? "a scrim" : (t.closest("button")?.getAttribute("aria-label") ?? t.tagName)
            w.taps.push({ on, scrimGoing: !!document.querySelector('[data-vaul-overlay][data-state="closed"]') })
          },
          true,
        )
      })
      await page.keyboard.press("Escape")
      await expect(page.locator('[data-vaul-overlay][data-state="closed"]')).toHaveCount(1)
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
      const taps = () => page.evaluate(() => (window as unknown as { taps: unknown[] }).taps)
      await expect.poll(taps, { timeout: 5_000 }).toEqual([{ on: "Calendar options", scrimGoing: true }])
      // And it did what it says: the options open again.
      await expect(sheet).toBeVisible({ timeout: 10_000 })
    })

    // UX review 7 Dec, A33: the event form's date and time picker had 32 px days, 24 px arrows, 28 px times and a
    // 13 px field (iOS zooms the page into it). In the phone's sheet each is a finger's 44 px, and the field 16 px.
    test("the date and time picker is a finger's size, its field 16 px", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      await openApp(page, testInfo, `/app/calendar/event/${LAUNCH}`)
      await expect(page.getByRole("heading", { name: "Launch review" })).toBeVisible({ timeout: 60_000 })
      await page.getByRole("button", { name: "Edit event" }).tap()
      const start = page.locator("[data-event-edit]").getByRole("button", { name: /^Start, / })
      await expect(start).toBeVisible({ timeout: 20_000 })
      expectTouchSize((await start.boundingBox())?.height, "the Start picker under a finger")
      await start.tap()
      const field = page.getByRole("textbox", { name: "Type a date and time" })
      await expect(field).toBeVisible({ timeout: 20_000 })
      expect(await field.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px")
      expectTouchSize((await field.boundingBox())?.height, "the typed field under a finger")
      const day = page.getByRole("grid").getByRole("gridcell", { name: "22", exact: true }).first()
      expectTouchSize((await day.boundingBox())?.height, "a day under a finger")
      expectTouchSize((await page.locator('[name="previous-month"]').boundingBox())?.height, "the month's arrow under a finger")
      expectTouchSize((await page.getByRole("option").first().boundingBox())?.height, "a time under a finger")
      await shot(page, "picker-phone", theme)
    })
  })
}
