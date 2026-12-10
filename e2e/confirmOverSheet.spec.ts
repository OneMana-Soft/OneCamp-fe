import { expect, test, type Browser, type Locator, type Request, type TestInfo } from "@playwright/test"

import { LAUNCH, MAYA, ME, VIEWS, channel, openChannel, type View } from "./channelPage"
import { SAM, SHOT_THEMES, logFailures, reviewShot, stubBackend, tidy } from "./stubbedApp"

// The late tap (UX review 7 Dec, A20; MAIN CR 4930): a confirm asked over a
// sheet or a dialog, answered by a finger, left what it was asked over open.
// On a phone Radix waits for the click to tell a tap outside, and that click
// came once the confirm had gone, so the sheet under it took the tap on the
// confirm's button as one outside and closed too. Fixed once for every overlay
// (components/ui/returnFocus); here the three asks of UX review A20 that open
// over a sheet: a project's Stop billing (over Rates, over Time), an AI
// teammate's switch (in a channel's details) and the team crown (in a team's
// sheet). Each is answered No, then Yes, at 1280 and at 390 by touch.

const P = "9e0a0000-0000-4000-8000-0000000000c7"
const TEAM = "0c4a0000-0000-4000-8000-0000000000e2"
const admin = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = { project_uuid: P, project_name: "Q4 launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM], project_access: admin }

/** What a test's server was asked to write, as "POST /path". */
type Writes = string[]
const kept = (writes: Writes) => (_: URL, r: Request) => {
  writes.push(`${r.method()} ${new URL(r.url()).pathname}`)
  return { msg: "ok" }
}

async function newTab(browser: Browser, testInfo: TestInfo, view: View, scheme: string) {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme === "dark" ? "dark" : "light",
    ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
  })
  const tab = await context.newPage()
  logFailures(tab)
  await tab.addInitScript((t) => {
    localStorage.setItem("ui-theme", t)
    localStorage.setItem("oc_keys_tip_seen", "1")
  }, scheme)
  return tab
}

/** An overlay still open: its exit has not begun. */
const stillOpen = (overlay: Locator) => expect(overlay).toHaveAttribute("data-state", "open")

for (const scheme of SHOT_THEMES) {
  for (const view of VIEWS) {
    test.describe(`a confirm over a sheet at ${view.name}, ${scheme}`, () => {
      const press = (l: Locator) => (view.phone ? l.tap() : l.click())

      test("Stop billing's ask, answered, leaves Rates and Time open", async ({ browser }, testInfo) => {
        test.setTimeout(300_000)
        const tab = await newTab(browser, testInfo, view, scheme)
        const writes: Writes = []
        let rates: Record<string, unknown> = { set: true, updated_at: "2026-10-22T09:30:00.123456Z", currency: "EUR", default_rate_cents: 8500, people: [] }
        await stubBackend(tab, testInfo, {
          [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: 0, project_tasks: [] }, pageCount: 1 },
          [`/project/${P}/glance`]: { msg: "ok", data: { open: 0, done: 0, overdue: 0, due_this_week: 0 } },
          [`/project/info/${P}`]: { msg: "ok", data: project },
          [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
          [`/project/memberWithAdminFlag/${P}`]: { msg: "ok", data: { project_admins: [{ user_uuid: SAM.user_uuid }], project_members: [SAM] } },
          [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
          [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
          [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
          [`/project/${P}/statuses`]: { msg: "ok", data: null },
          [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
          [`/project/${P}/tags`]: { msg: "ok", data: [] },
          [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
          [`/project/${P}/forecast`]: { msg: "ok", data: null },
          "/entities": { msg: "ok", data: [] },
          "/user/dm-ai-targets": { msg: "ok", data: [] },
          "/notices": { msg: "ok", data: [] },
          [`/project/${P}/time`]: {
            msg: "ok",
            data: { from: "2026-10-01T00:00:00Z", to: "2026-11-01T00:00:00Z", seconds: 5400, billable_seconds: 5400, entries: 2, running: 0,
              by_person: [{ id: SAM.user_uuid, name: "Sam Rivera", seconds: 5400, billable_seconds: 5400 }], by_task: [], truncated: false },
          },
          // Its saved invoices (components/project/ProjectInvoices): none yet.
          [`/project/${P}/invoices`]: { msg: "ok", data: { invoices: [], next_number: "INV-0001" } },
          // The rates, as business/ProjectRates answers them; a delete stops billing.
          [`/project/${P}/rates`]: (url: URL, r: Request) => {
            if (r.method() === "GET") return { msg: "ok", data: rates }
            writes.push(`${r.method()} ${url.pathname}`)
            rates = { set: false, default_rate_cents: 0, people: [] }
            return { msg: "ok" }
          },
        })
        await tab.goto(`/app/project/${P}?tab=list&tool=time`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        // Hidden from the tree while Rates is open over it (Radix's hideOthers), not gone.
        const time = tab.getByRole("dialog", { name: "Time on Q4 launch", includeHidden: true })
        await expect(time).toBeVisible({ timeout: 120_000 })
        await tidy(tab)
        await press(time.getByRole("button", { name: "Rates", exact: true }))
        const ratesDialog = tab.getByRole("dialog", { name: "Rates" })
        const stop = ratesDialog.getByRole("button", { name: "Stop billing this project" })
        await expect(stop).toBeVisible({ timeout: 30_000 })

        const ask = tab.getByRole("alertdialog", { name: "Stop billing this project?" })
        await press(stop)
        await expect(ask).toBeVisible()
        await press(ask.getByRole("button", { name: "Keep billing" }))
        await expect(ask).toHaveCount(0)
        await stillOpen(ratesDialog)
        await stillOpen(time)
        expect(writes).toEqual([])
        await reviewShot(tab, `confirm-over-sheet-rates-${view.name}`, scheme)

        await press(stop)
        await press(ask.getByRole("button", { name: "Stop billing" }))
        await expect.poll(() => writes, { timeout: 15_000 }).toEqual([`POST /project/${P}/rates/delete`])
        // Stopped, Rates closes itself; Time, under it, stays.
        await expect(ratesDialog).toHaveCount(0, { timeout: 15_000 })
        await stillOpen(time)
      })

      test("an AI teammate's ask, answered, leaves the channel's details open", async ({ browser }, testInfo) => {
        test.setTimeout(300_000)
        const writes: Writes = []
        const tab = await openChannel(browser, testInfo, view, scheme, () => ({
          [`/ch/channelInfoWithMemberAdminFlag/${LAUNCH}`]: { msg: "ok", channel_info: { ...channel, ch_members: [MAYA, ME] } },
          // An agent that replies everywhere: turned on here, it is narrowed to this channel, so it asks first.
          [`/ch/${LAUNCH}/ai-teammates`]: { msg: "ok", data: [{ id: "0c4a0000-0000-4000-8000-0000000000a1", name: "Scout", in_channel: false, global: true }] },
          [`/ch/${LAUNCH}/ai-budget`]: { msg: "ok", data: { max_daily_tokens: 0, tokens_today: 0 } },
          "/ch/ai-teammates": kept(writes),
          "/ai/models": { msg: "ok", data: { models: [] } },
          "/user/usersListNotBelongToChannelId": { msg: "ok", users: [] },
          [`/conversations/channel/${LAUNCH}/broadcasts`]: { msg: "ok", data: { members_may: true, own: false, manages: true } },
          "/guest/links": { msg: "ok", data: [] },
        }))
        if (view.phone) {
          await tab.getByRole("button", { name: "Channel options" }).click()
          await tab.getByRole("button", { name: "Details and members" }).click()
        } else {
          await tab.getByRole("button", { name: "Channel details" }).click()
        }
        const details = tab.locator("[data-channel-details]")
        const add = details.getByRole("switch", { name: "Add Scout to channel" })
        await expect(add).toBeVisible({ timeout: 30_000 })
        await add.scrollIntoViewIfNeeded()

        const ask = tab.getByRole("alertdialog", { name: "Reply only in this channel?" })
        await press(add)
        await expect(ask).toBeVisible()
        await press(ask.getByRole("button", { name: "Keep it everywhere" }))
        await expect(ask).toHaveCount(0)
        await stillOpen(details)
        await expect(add).not.toBeChecked()
        expect(writes).toEqual([])
        await reviewShot(tab, `confirm-over-sheet-ai-teammate-${view.name}`, scheme)

        await press(add)
        await press(ask.getByRole("button", { name: "This channel only" }))
        await expect.poll(() => writes, { timeout: 15_000 }).toEqual(["POST /ch/ai-teammates"])
        await expect(ask).toHaveCount(0)
        await stillOpen(details)
        await expect(details.getByRole("switch", { name: "Remove Scout from channel" })).toBeChecked()
      })

      test("the team crown's ask, answered, leaves the team's sheet open", async ({ browser }, testInfo) => {
        test.setTimeout(300_000)
        const tab = await newTab(browser, testInfo, view, scheme)
        const writes: Writes = []
        const me = { ...SAM, user_is_admin: true }
        const team = { id: "0x7e2", team_uuid: TEAM, team_name: "Design team", team_is_admin: true, team_is_member: true, team_member_count: 2,
          team_members: [{ ...me, user_is_admin: true }, { ...MAYA, user_is_admin: false }], team_projects: [], team_deleted_at: "0001-01-01T00:00:00Z" }
        await stubBackend(tab, testInfo, {
          "/user/profile": { msg: "ok", data: me },
          "/admin/getAllTeamList": { msg: "ok", data: [team], has_more: false },
          [`/team/membersInfo/${TEAM}`]: { msg: "ok", data: team },
          [`/user/usersListWhoDontBelongToTheTeam/${TEAM}`]: { msg: "ok", users: [] },
          "/team/addAdminRole": kept(writes),
        })
        await tab.goto("/app/admin?tab=teams", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const row = tab.getByRole("button", { name: "Open Design team" })
        await expect(row).toBeVisible({ timeout: 120_000 })
        await tidy(tab)
        await press(row)
        const sheet = tab.locator("[data-team-sheet]")
        const crown = sheet.getByRole("button", { name: "Make admin" })
        await expect(crown).toBeVisible({ timeout: 30_000 })

        const ask = tab.getByRole("alertdialog", { name: "Make Maya Chen a team admin?" })
        await press(crown)
        await expect(ask).toBeVisible()
        await press(ask.getByRole("button", { name: "Cancel" }))
        await expect(ask).toHaveCount(0)
        await stillOpen(sheet)
        expect(writes).toEqual([])
        await reviewShot(tab, `confirm-over-sheet-team-crown-${view.name}`, scheme)

        await press(crown)
        await press(ask.getByRole("button", { name: "Make admin" }))
        await expect.poll(() => writes, { timeout: 15_000 }).toEqual(["POST /team/addAdminRole"])
        await expect(ask).toHaveCount(0)
        await stillOpen(sheet)
        await expect(sheet.getByRole("button", { name: "Make admin" })).toHaveCount(0)
      })
    })
  }
}
