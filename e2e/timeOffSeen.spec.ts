import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test"
import { SAM, reviewShot, stubBackend } from "./stubbedApp"

// Time off is seen where people work (calendar basecamp-37 W). Sam writes to
// Maya while she's away: the DM carries the server's one person-away line and
// the bar above the message box says it ("Maya is away until Tuesday 1
// December."), her profile says "Away until …" on its status row, and a task
// due while she's away carries a small away mark by its due date in the project's
// list and on its Timeline bar, said to a screen reader. The web shows away
// only where the server sent it. At 1280 and at 390 with touch, light and
// dark; with SHOTS_DIR a few frames for the design look.

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const BACK = day(6)
const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "Maya Chen", user_full_name: "Maya Chen", user_email_id: "maya@example.com", user_status: "offline", away_until: BACK }
const HELLO = "0c4a0000-0000-4000-8000-000000000031"
const LINE = "0c4a0000-0000-4000-8000-000000000032"
const chats = [
  { chat_uuid: HELLO, chat_from: MAYA, chat_to: SAM, chat_created_at: new Date(Date.now() - 900_000).toISOString(), chat_comment_count: 0, chat_body_text: "<p>Back after the review.</p>", chat_reactions: [], chat_attachments: [] },
  {
    chat_uuid: LINE, chat_from: SAM, chat_to: MAYA, chat_created_at: new Date(Date.now() - 600_000).toISOString(), chat_comment_count: 0, chat_body_text: "<p>Maya Chen is away.</p>", chat_reactions: [], chat_attachments: [],
    chat_kind: "system", chat_system: JSON.stringify({ kind: "person.away", actor: MAYA.user_uuid, back: BACK }),
  },
]
const DM = {
  "/command/catalog": { msg: "ok", data: { commands: [] } },
  "/message/scheduled": { msg: "ok", data: [] },
  "/user/notificationStatus": { msg: "ok", data: { reason: "away", back: BACK } },
  "/event/status/": { msg: "ok", data: {} },
  "/ai/voice-input": { msg: "ok", data: {} },
  "/pins": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
  "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
  [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
  [`/dm/latestChat/${MAYA.user_uuid}`]: { msg: "ok", data: { chats, has_more: false } },
  "/dm/": { msg: "ok", data: [] },
  "/user/dm-ai-suggestions": { msg: "ok", data: [] },
}

const P = "9e0a0000-0000-4000-8000-0000000000d7"
const NONE = "0001-01-01T00:00:00Z"
const at = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString()
const admin = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = { project_uuid: P, project_name: "Q4 launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM, MAYA], project_access: admin }
const task = (i: number, name: string, start: number, due: number, extra: Record<string, unknown> = {}) => ({
  task_uuid: `7a1e0000-0000-4000-8000-00000000003${i}`, task_name: name, task_status: "todo", task_priority: "medium", task_created_at: at(-30), task_deleted_at: NONE,
  task_key: `Q4-${i + 1}`, task_start_date: at(start), task_due_date: at(due), task_assignee: SAM, ...extra,
})
const AWAY_TASK = "Record the product walkthrough"
const TASKS = [task(0, "Write the launch announcement", -2, 2), task(1, AWAY_TASK, 1, 4, { task_assignee: MAYA, due_while_away: true }), task(2, "Plan the webinar", 3, 9)]
const PROJECT = {
  [`/project/${P}/milestones`]: { msg: "ok", data: { milestones: [], can_manage: true } },
  [`/project/${P}/timeline`]: { msg: "ok", data: { tasks: TASKS, total: TASKS.length, can_edit: true, project_access: admin } },
  [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: TASKS.length, project_tasks: TASKS }, pageCount: 1 },
  [`/project/info/${P}`]: { msg: "ok", data: project },
  [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
  [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
  [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
  [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
  [`/project/${P}/statuses`]: { msg: "ok", data: null },
  [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
  [`/project/${P}/tags`]: { msg: "ok", data: [] },
  [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
}

const views = [
  { name: "1280", viewport: { width: 1280, height: 860 }, phone: false },
  { name: "390", viewport: { width: 390, height: 844 }, phone: true },
] as const
type View = (typeof views)[number]
const AWAY = /^Maya is away until \w+day \d{1,2} \w+\.$/

async function open(browser: Browser, testInfo: TestInfo, view: View, scheme: "light" | "dark", answers: Record<string, unknown>, path: string) {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme,
    ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
  })
  const page = await context.newPage()
  await stubBackend(page, testInfo, answers)
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 })
  return { context, page }
}

/** Nothing wider than the page: no sideways scroll at 390. */
async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1)
}

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`time off at ${view.name} ${scheme}`, () => {
      test("a DM to someone away: the line, the bar and her profile say until when", async ({ browser }, testInfo) => {
        const { context, page } = await open(browser, testInfo, view, scheme, DM, `/app/chat/${MAYA.user_uuid}`)
        await expect(page.locator(`#msg-${HELLO}`).getByText("Back after the review.")).toBeVisible({ timeout: 60_000 })
        const line = page.locator("[data-system-line]").filter({ hasText: "is away" })
        await expect(line).toHaveCount(1)
        await expect(line).toHaveText(AWAY)
        // The bar says it in the sentence a hold uses, and offers Notify anyway as for every hold:
        // the server holds her pushes for the whole time off and takes the urgent ping then.
        await expect(page.getByRole("status").getByText(AWAY)).toBeVisible()
        await expect(page.getByRole("status").getByRole("button", { name: "Notify anyway" })).toBeVisible()
        if (view.phone) await noSidewaysScroll(page)
        await reviewShot(page, "b37w-dm", scheme)

        // Her profile: the header's name on a phone, her name on her message at a desk.
        if (view.phone) await page.getByRole("button", { name: "Maya Chen, profile" }).first().tap()
        else await page.locator(`#msg-${HELLO}`).getByText("Maya Chen", { exact: true }).first().click()
        const away = page.locator("[data-profile-away]")
        await expect(away).toBeVisible({ timeout: 30_000 })
        await expect(away).toHaveText(/^Away until \w+day \d{1,2} \w+$/)
        if (view.phone) await noSidewaysScroll(page)
        if ((view.phone && scheme === "dark") || (!view.phone && scheme === "light")) await reviewShot(page, "b37w-profile", scheme)
        await context.close()
      })

      test("a task due while its assignee is away: an away mark by its due date and on its Timeline bar", async ({ browser }, testInfo) => {
        const { context, page } = await open(browser, testInfo, view, scheme, PROJECT, `/app/project/${P}?tab=list`)
        const mark = page.getByRole("img", { name: "Due while Maya is away" })
        await expect(mark.first()).toBeVisible({ timeout: 60_000 })
        await expect(mark).toHaveCount(1)
        if (view.phone) await noSidewaysScroll(page)
        if ((view.phone && scheme === "dark") || (!view.phone && scheme === "light")) await reviewShot(page, "b37w-list", scheme)

        await page.goto(`/app/project/${P}?tab=timeline`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const bar = page.locator("[data-bar]").filter({ has: page.locator("[data-due-away]") })
        await expect(page.locator(`[aria-label*="due while Maya is away"]`).first()).toBeAttached({ timeout: 60_000 })
        await expect(page.locator(`[aria-label^="${AWAY_TASK}"]`).first()).toHaveAttribute("aria-label", /due while Maya is away/)
        // Only Maya's task carries it.
        await expect(page.locator(`[aria-label*="due while"]`)).toHaveCount(1)
        expect(await bar.count()).toBeLessThanOrEqual(1)
        if ((view.phone && scheme === "light") || (!view.phone && scheme === "dark")) await reviewShot(page, "b37w-timeline", scheme)
        await context.close()
      })
    })
  }
}
