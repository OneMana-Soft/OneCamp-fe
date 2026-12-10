import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { SAM, reviewShot, stubBackend } from "./stubbedApp"
import { SCHEMES, SCREENS, press, screenUse } from "./screens"

/**
 * A QA holder (jira-14: a workspace role of Comment and Status) carries a task
 * from column to column on the board and changes nothing else: no new place in
 * its own column, and on the task only its status (its priority, name and the
 * rest read). The server says what each task lets them do (task_access set_*)
 * and the board and the panel read it. On a computer by mouse and on a phone by
 * touch, light and dark.
 */
const P = "6c2f8b3d-1e4a-4f6b-9c7d-8e9f0a1b2c3d"
const NONE = "0001-01-01T00:00:00Z"
const BEN = { ...SAM, user_uuid: "6c2f8b3d-1e4a-4f6b-9c7d-8e9f0a1b2c01", user_name: "Ben Ortiz", user_full_name: "Ben Ortiz", user_is_admin: false }
const QA_ACCESS = { role: "commenter", view: true, comment: true, create_tasks: false, edit_tasks: "none", delete_tasks: "none", log_time: false, post_updates: false, add_files: false, manage: false, manage_people: false, archive: false }
// What the server answers for each task to a holder of QA: its status, nothing else of it.
const QA_TASK = { edit: false, delete: false, comment: true, log_time: false, restrict: false, set_status: true, set_dates: false, set_assignee: false, set_fields: false, set_plan: false, set_content: false }
const project = { project_uuid: P, project_name: "Q4 launch", project_is_admin: 0, project_is_member: 1, project_members: [SAM, BEN], project_access: QA_ACCESS }

const TASKS = [
  ["Review the pricing page copy", "todo"],
  ["Record the product walkthrough", "todo"],
  ["Plan the webinar", "todo"],
  ["Write the launch announcement", "inProgress"],
].map(([name, status], i) => ({
  task_uuid: `6c2f8b3d-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
  task_key: `Q4-${i + 1}`,
  task_name: name,
  task_status: status,
  task_priority: "medium",
  task_label: "",
  task_due_date: NONE,
  task_start_date: NONE,
  task_created_at: "2026-10-01T09:00:00Z",
  task_status_since: "2026-10-01T09:00:00Z",
  task_deleted_at: NONE,
  task_sub_task_count: 0,
  task_comment_count: 0,
  task_assignee: SAM,
  task_created_by: SAM,
  task_project: { project_uuid: P, project_name: "Q4 launch" },
  task_access: QA_TASK,
}))
const column = (status: string) => TASKS.filter((t) => t.task_status === status)

/** The board as Ben, a QA holder, sees it; returns every write the page sends about tasks or projects. */
async function openBoard(page: Page, testInfo: TestInfo) {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await stubBackend(page, testInfo, {
    "/user/profile": { msg: "ok", data: BEN },
    [`/project/taskListForKanban/${P}`]: {
      msg: "ok",
      data: {
        ...project,
        project_tasks_backlog: [],
        project_tasks_todo: column("todo"),
        project_tasks_in_progress: column("inProgress"),
        project_tasks_in_review: [],
        project_tasks_done: [],
        project_tasks_canceled: [],
        project_tasks_done_count: 0,
        project_tasks_canceled_count: 0,
        project_column_counts: { backlog: 0, todo: 3, inProgress: 1, inReview: 0, done: 0, canceled: 0 },
      },
    },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: false } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    [`/project/${P}/milestones`]: { msg: "ok", data: { milestones: [], can_manage: false } },
    [`/project/${P}/estimates`]: { msg: "ok", data: { scale: null, kinds: [], can_edit: false } },
    [`/project/${P}/forecast`]: {
      msg: "ok",
      data: { project_uuid: P, state: "starting", date: null, optimistic: null, pessimistic: null, by_pace: null, by_links: null, open: 0, unit: "tasks", per_week: 0, weeks: 0, held_by: [], held_count: 0 },
    },
    "/task/info/": (url: URL) => {
      const t = TASKS.find((x) => url.pathname.endsWith(x.task_uuid)) ?? TASKS[0]
      return { msg: "ok", data: { ...t, task_project: project, task_description: "", task_sub_tasks: [], task_comments: [], task_activities: [], task_attachments: [], task_collaborators: [], task_blocked_by: [], task_blocks: [] } }
    },
    "/task/milestone/": { msg: "ok", data: null },
    "/task/moveTask": { msg: "ok", data: {} },
    "/task/updateTaskStatus": { msg: "ok", data: {} },
    "/task/views": { msg: "ok", data: [] },
    "/entities": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: { notices: [] } },
  })
  const writes: { path: string; body: Record<string, unknown> }[] = []
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname
    if (r.method() === "POST" && /\/(task|project)\//.test(path)) writes.push({ path: path.slice(path.search(/\/(task|project)\//)), body: JSON.parse(r.postData() || "{}") })
  })
  await page.goto(`/app/project/${P}?tab=kanban`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.locator('[data-board] [data-column="todo"] [data-task-id]').first()).toBeVisible({ timeout: 60_000 })
  return writes
}

const ids = (page: Page, status: string) => page.locator(`[data-board] [data-column="${status}"] [data-task-id]`).evaluateAll((cards) => cards.map((c) => c.getAttribute("data-task-id")))

/** Drags a card by mouse to a point, past the board's few pixels before a drag starts. */
async function drag(page: Page, from: { x: number; y: number; width: number; height: number }, x: number, y: number) {
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2 + 4, { steps: 3 })
  await page.mouse.move(x, y, { steps: 16 })
  await expect(page.locator(".work-drag-overlay")).toBeVisible()
  await page.mouse.up()
}

for (const screen of SCREENS) {
  for (const scheme of SCHEMES) {
    test.describe(`a QA holder on the board, ${screen.name}, ${scheme}`, () => {
      test.use(screenUse(screen, scheme))

      test("carries a task to another column and changes nothing else", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const writes = await openBoard(page, testInfo)
        const todo = await ids(page, "todo")
        await reviewShot(page, "qa-board", scheme)

        if (screen.hasTouch) {
          // A phone moves a card from its sheet: another column, and nothing for the one it's in.
          const card = page.locator('[data-board] [data-column="todo"] [data-task-id]').first()
          await press(screen, card.getByRole("button", { name: "Card actions" }))
          const sheet = page.locator("[data-card-sheet]")
          await expect(sheet.locator('[aria-current="true"]')).toHaveText("To do")
          await reviewShot(page, "qa-card-sheet", scheme)
          await press(screen, sheet.getByRole("button", { name: "In progress" }))
          await expect.poll(() => writes.map((w) => w.path)).toEqual(["/task/moveTask"])
          expect(writes[0].body).toMatchObject({ task_uuid: TASKS[0].task_uuid, task_status: "inProgress" })
          await expect(page.locator(`[data-board] [data-column="inProgress"] [data-task-id="${TASKS[0].task_uuid}"]`)).toHaveCount(1)
        } else {
          // Into In progress by mouse: its status, which QA may set.
          const card = page.locator(`[data-board] [data-task-id="${TASKS[0].task_uuid}"]`)
          const into = (await page.locator('[data-board] [data-column="inProgress"]').boundingBox())!
          await drag(page, (await card.boundingBox())!, into.x + into.width / 2, into.y + 120)
          await expect.poll(() => writes.map((w) => w.path)).toEqual(["/task/moveTask"])
          expect(writes[0].body).toMatchObject({ task_uuid: TASKS[0].task_uuid, task_status: "inProgress" })
          await expect(page.locator(`[data-board] [data-column="inProgress"] [data-task-id="${TASKS[0].task_uuid}"]`)).toHaveCount(1)
          await reviewShot(page, "qa-card-moved", scheme)

          // A new place in its own column is changing the task, which QA may not: it goes back, and nothing is sent.
          const rest = todo.slice(1)
          const last = page.locator(`[data-board] [data-task-id="${rest[rest.length - 1]}"]`)
          const top = (await page.locator(`[data-board] [data-task-id="${rest[0]}"]`).boundingBox())!
          await drag(page, (await last.boundingBox())!, top.x + top.width / 2, top.y + 4)
          await expect.poll(() => ids(page, "todo")).toEqual(rest)
          expect(writes.map((w) => w.path)).toEqual(["/task/moveTask"])

          // Its page: the status changes, the rest reads.
          await page.locator(`[data-board] [data-task-id="${TASKS[3].task_uuid}"]`).click()
          const panel = page.locator("[data-task-panel]")
          const status = panel.getByRole("button", { name: /^Status: / })
          await expect(status).toBeEnabled({ timeout: 30_000 })
          await expect(panel.getByRole("button", { name: /^Priority: / })).toBeDisabled()
          // Its name reads as words, not a field.
          await expect(panel.getByText(TASKS[3].task_name, { exact: true }).first()).toBeVisible()
          expect(await panel.locator("textarea").evaluateAll((els, name) => els.some((e) => (e as HTMLTextAreaElement).value === name), TASKS[3].task_name)).toBe(false)
          await status.click()
          await page.getByRole("option", { name: /In review/ }).click()
          await expect.poll(() => writes.map((w) => w.path)).toEqual(["/task/moveTask", "/task/updateTaskStatus"])
          expect(writes[1].body).toMatchObject({ task_uuid: TASKS[3].task_uuid, task_status: "inReview" })
        }
        // Nothing else about a task or the project was written.
        expect(writes.filter((w) => !["/task/moveTask", "/task/updateTaskStatus"].includes(w.path))).toEqual([])
      })
    })
  }
}
