import { expect, test, type Request } from "@playwright/test"

import { SAM, TASK_PANEL_READS, reviewShot, stubBackend, type Answers } from "./stubbedApp"

// UX review 7 Dec, § A 9 (UXA2): a done task's header button reopens it only
// on a press that says so. The first press (or a mouse resting on it) says
// "Mark as not done"; the next press reopens it. On a phone a finger's tap
// leaves the button after it lifts and before the click (a finger can't
// hover), and that leave disarmed it: the second tap only armed it again, and
// the task never reopened by touch (CODE-REVIEWER-889, 2).

const P = "9e0a0000-0000-4000-8000-0000000000c9"
const T = "7a5c00c9-0000-4000-8000-000000000001"
const NONE = "0001-01-01T00:00:00Z"
const admin = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = { project_uuid: P, project_name: "Spring launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM], project_access: admin }
const TASK = {
  task_uuid: T,
  task_name: "Write the launch announcement",
  task_status: "done",
  task_priority: "medium",
  task_label: "",
  task_due_date: "",
  task_start_date: "",
  task_created_at: "2026-10-01T09:00:00Z",
  task_status_since: "2026-10-01T09:00:00Z",
  task_deleted_at: NONE,
  task_sub_task_count: 0,
  task_comment_count: 0,
  task_assignee: SAM,
  task_project: { project_uuid: P, project_name: "Spring launch" },
  task_access: { edit: true, delete: true, comment: true, log_time: true },
  task_key: "SL-9",
}

function answers(statuses: string[]): Answers {
  return {
    ...TASK_PANEL_READS,
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: 1, project_tasks: [TASK] }, pageCount: 1 },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    "/link/source/task/": { msg: "ok", data: { docs: [], boards: [] } },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    "/task/views": { msg: "ok", data: [] },
    "/task/updateTaskStatus": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { task_status: string }
      statuses.push(body.task_status)
      return { msg: "ok", data: { ...TASK, task_status: body.task_status } }
    },
    [`/task/info/${T}`]: {
      msg: "ok",
      data: {
        ...TASK,
        task_description: "",
        task_project: { ...project },
        task_sub_tasks: [],
        task_comments: [],
        task_activities: [],
        task_attachments: [],
        task_collaborators: [],
        task_blocked_by: [],
        task_blocks: [],
      },
    },
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [where, use] of [
    ["at 390 by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme }],
    ["at 1280 by mouse", { viewport: { width: 1280, height: 860 }, colorScheme: theme }],
  ] as const) {
    test.describe(`a done task reopens ${where}, ${theme}`, () => {
      test.use(use)
      const phone = use.viewport.width < 500

      test("the first press says Mark as not done, and only the next reopens it", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const statuses: string[] = []
        await stubBackend(page, testInfo, answers(statuses))
        await page.goto(`/app/task/${T}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const done = page.getByRole("button", { name: "Task completed" }).last()
        await expect(done).toBeVisible({ timeout: 60_000 })
        const armed = page.getByRole("button", { name: "Mark as not done" }).last()
        if (phone) {
          // A finger's first tap arms it and reopens nothing.
          await done.tap()
          await expect(armed).toBeVisible({ timeout: 10_000 })
          await page.waitForTimeout(300)
          expect(statuses, "one tap reopens nothing").toEqual([])
          await reviewShot(page, `taskReopen-armed-${use.viewport.width}`, theme)
          // The second tap: its pointer leaves the button before the click, and the press still reopens it.
          await armed.tap()
        } else {
          // A mouse resting on it arms it; moving off lets it go; resting again and a click reopen it.
          await done.hover()
          await expect(armed).toBeVisible({ timeout: 10_000 })
          await reviewShot(page, `taskReopen-armed-${use.viewport.width}`, theme)
          await page.mouse.move(2, 2)
          await expect(page.getByRole("button", { name: "Task completed" }).last()).toBeVisible()
          expect(statuses, "a hover reopens nothing").toEqual([])
          await done.hover()
          await armed.click()
        }
        await expect.poll(() => statuses, { timeout: 15_000, message: "a status write reopens the task" }).toEqual(["todo"])
      })
    })
  }
}
