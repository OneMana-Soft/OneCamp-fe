import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { SAM, reviewShot, stubBackend } from "./stubbedApp"
import { COLD_WAIT_MS, firstMenuRows, holdOpenMenu, markPress, menuWaited, watchFirstMenu } from "./coldChunks"

// slack-11 H4: a message's More menu draws its open body from a chunk of its
// own. A phone's first tap on a comment's More, with no hover before it and
// the chunk still on its way, opens the menu whole: its first drawn frame
// holds every row, never an empty menu that fills later. The task page's
// comments are where a phone draws that menu (touch reveals the toolbar).

// holdChunk's routes go before the page closes, a script still on its way
// and all (messageFocusKeys.spec, 6 Dec 2026).
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }))

const P = "9e0a0000-0000-4000-8000-0000000000e4"
const TASK = "7a5c00e4-0000-4000-8000-000000000001"
const COMMENT = "c0ffee00-0000-4000-8000-0000000000e4"
const FIELDS: string[] = []
const ADMIN = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const day = (offset: number) => {
  const d = new Date()
  d.setHours(17, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d.toISOString()
}

async function openTask(page: Page, testInfo: TestInfo, theme: "light" | "dark") {
  const project = { project_uuid: P, project_name: "Q4 launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM], project_access: ADMIN }
  await page.addInitScript((t) => {
    localStorage.setItem("ui-theme", t)
    localStorage.setItem("oc_keys_tip_seen", "1")
    localStorage.removeItem("oc_task_more_fields")
  }, theme)
  await stubBackend(page, testInfo, {
    [`/task/info/${TASK}`]: {
      msg: "ok",
      data: {
        task_uuid: TASK,
        task_name: "Book the launch retro",
        task_status: "backlog",
        task_priority: "low",
        task_label: "",
        task_start_date: day(7),
        task_due_date: day(9),
        task_created_at: "2026-10-01T09:00:00Z",
        task_status_since: "2026-10-01T09:00:00Z",
        task_deleted_at: "0001-01-01T00:00:00Z",
        task_sub_task_count: 0,
        task_comment_count: 1,
        task_assignee: SAM,
        task_description: "<p>Thirty minutes the week after launch. Invite everyone who shipped something.</p>",
        task_project: project,
        task_sub_tasks: [],
        task_comments: [{ comment_uuid: COMMENT, comment_text: "<p>Room booked for Thursday.</p>", comment_by: SAM, comment_created_at: "2026-10-30T09:00:00Z", comment_reactions: [], comment_attachments: [] }],
        task_activities: [],
        task_attachments: [],
        task_collaborators: [],
        task_blocked_by: [],
        task_blocks: [],
      },
    },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    // The project's own fields, all empty on this task: More fields folds them away and names them.
    [`/project/${P}/fields`]: {
      msg: "ok",
      data: {
        fields: FIELDS.map((name, i) => ({ id: `f${i}`, project_id: P, name, type: "text", options: [], on_card: false, position: i, filter_id: `field:f${i}` })),
        can_edit: true,
      },
    },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    "/task/time/": { msg: "ok", data: null },
    "/task/recurrence/": { msg: "ok", data: null },
    "/task/cycle/": { msg: "ok", data: null },
    "/task/clientReview/": { msg: "ok", data: null },
  })
  await page.goto(`/app/task/${TASK}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText("Room booked for Thursday.")).toBeVisible({ timeout: 60_000 })
}

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

for (const scheme of ["light", "dark"] as const) {
  test(`at 390 with touch ${scheme}, cold: the first tap on a comment's More opens the menu whole on its first frame`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    // The open menu's chunk, which the list fetches ahead at its first quiet moment, is held from before the
    // page loads until after the tap (holdOpenMenu): the tap finds it on its way.
    const held = await holdOpenMenu(page)
    await openTask(page, testInfo, scheme)
    await page.waitForLoadState("networkidle").catch(() => {})
    await page.getByText("Room booked for Thursday.").tap()
    const more = page.getByRole("button", { name: "More actions" })
    await expect(more).toBeVisible({ timeout: 15_000 })
    await watchFirstMenu(page)
    await markPress(page)
    await more.tap()
    held.release()
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible({ timeout: 15_000 })
    const rows = await menu.locator("[data-action]").count()
    expect(rows).toBeGreaterThan(0)
    expect(await firstMenuRows(page), "its first drawn frame holds every row").toBe(rows)
    expect(await menuWaited(page), "the tap found the menu's chunk still on its way: a cold open").toBeGreaterThan(COLD_WAIT_MS)
    await expect(menu.getByText("Edit message")).toBeVisible()
    if (process.env.SHOTS_DIR) await reviewShot(page, "h4-more-cold-390", scheme)
  })
}
