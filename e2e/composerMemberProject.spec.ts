import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { SAM, SHOT_THEMES, reviewShot, stubBackend, withStatus } from "./stubbedApp"

// UX-PROJECTS-H2 (PROJECTS-20, -15): New task lists the projects its reader
// may add tasks to (GET /project/forNewTask), a member's as well as an
// admin's. It read the projects they admin, so Sam, a member of Q4 launch and
// an admin of nothing (as the demo's visitor is), had no project to make a
// task in from My tasks, and no one to give it to. The project's people come
// with Sam first, as Me.

const P = "9e0a0000-0000-4000-8000-0000000000f3"
const MAYA = { user_uuid: "8a1d2c3b-4e5f-4a6b-8c7d-9e0f1a2b3c4d", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com", user_is_admin: false }
const project = { project_uuid: P, project_name: "Q4 launch", project_key: "Q4", project_team: { team_name: "Product" }, project_members: [MAYA, SAM] }

async function open(page: Page, testInfo: TestInfo, made: Record<string, unknown>[], at: string, forNewTask: unknown = { msg: "ok", data: [project] }) {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await stubBackend(page, testInfo, {
    "/project/forNewTask": forNewTask,
    "/project/projectListByAdminUID": { msg: "ok", data: [] },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: false } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    [`/project/${P}/task-templates`]: { msg: "ok", data: { templates: [], defaults: {}, can_manage: false } },
    "/user/assignedTaskList": { msg: "ok", pageCount: 1, data: { user_tasks: [] } },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    "/approvals/waiting": { msg: "ok", data: { items: [] } },
    "/task/createTask": (_url: URL, request: Request) => {
      made.push(request.postDataJSON() as Record<string, unknown>)
      return { msg: "Created task!", data: { task_uuid: "7a5c00f3-0000-4000-8000-000000000001" } }
    },
  })
  await page.goto(at, { waitUntil: "domcontentloaded", timeout: 120_000 })
}

for (const theme of SHOT_THEMES) {
  test.describe(`New task in a member's project at 1280, ${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 860 }, colorScheme: theme })

    test("from My tasks, a member makes a task in their project, theirs at first, with Me first among its people", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const made: Record<string, unknown>[] = []
      await open(page, testInfo, made, "/app/myTask")
      await page.getByRole("button", { name: "New task" }).first().click()
      const chips = page.locator("[data-create-chips]")
      await expect(page.getByRole("button", { name: /Q4 launch/ }).first()).toBeVisible({ timeout: 60_000 })
      await expect(chips.getByRole("button", { name: `Assignee: ${SAM.user_name}` })).toBeVisible()
      await chips.getByRole("button", { name: `Assignee: ${SAM.user_name}` }).click()
      const rows = page.getByRole("listbox").getByRole("option")
      await expect(rows.first()).toContainText("Me")
      await expect(rows.nth(1)).toContainText("maya")
      await reviewShot(page, "composer-me-first", theme)
      await page.keyboard.press("Escape")
      await page.getByLabel("Task title").fill("Book the venue")
      await page.getByRole("button", { name: "Create task" }).click()
      await expect.poll(() => made.length, { timeout: 20_000 }).toBe(1)
      expect(made[0]).toMatchObject({ task_project_uuid: P, task_assignee_uuid: SAM.user_uuid })
    })
  })

  test.describe(`New task in a member's project at 390 touch, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme })

    test("on a phone's New task page, a member's project is there to pick", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const made: Record<string, unknown>[] = []
      await open(page, testInfo, made, "/app/create/task")
      await expect(page.getByRole("button", { name: /Q4 launch/ }).first()).toBeVisible({ timeout: 60_000 })
      await page.getByLabel("Task title").fill("Book the venue")
      await reviewShot(page, "composer-member-phone", theme)
      await page.getByRole("button", { name: "Create task" }).tap()
      await expect.poll(() => made.length, { timeout: 20_000 }).toBe(1)
      expect(made[0]).toMatchObject({ task_project_uuid: P })
    })

    // The words sit in the top bar beside nothing to pick: they wrap inside
    // the phone's width, and the page never scrolls sideways.
    const fitsThePhone = async (page: Page, words: ReturnType<Page["getByText"]>) => {
      const box = (await words.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    }

    test("on a phone's New task page, no project to add tasks to says why and whom to ask, and Create waits", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const made: Record<string, unknown>[] = []
      await open(page, testInfo, made, "/app/create/task", { msg: "ok", data: [] })
      const why = page.getByText("No project you can add tasks to yet. Ask a project's admin to add you.")
      await expect(why).toBeVisible({ timeout: 60_000 })
      await fitsThePhone(page, why)
      expect((await why.boundingBox())!.height).toBeGreaterThan(20)
      await page.getByLabel("Task title").fill("Book the venue")
      await expect(page.getByRole("button", { name: "Create task" })).toBeDisabled()
      await reviewShot(page, "composer-empty", theme)
      expect(made).toHaveLength(0)
    })

    test("on a phone's New task page, projects that couldn't load say so, and Try again brings them", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const made: Record<string, unknown>[] = []
      // Every read fails until Sam asks again (the page's own later tries too).
      let down = true
      await open(page, testInfo, made, "/app/create/task", () => (down ? withStatus(503, { msg: "unavailable" }) : { msg: "ok", data: [project] }))
      const retry = page.getByRole("button", { name: /Couldn't load your projects\. Try again/ })
      await expect(retry).toBeVisible({ timeout: 60_000 })
      await fitsThePhone(page, retry)
      await reviewShot(page, "composer-503", theme)
      await expect(page.getByRole("button", { name: /Q4 launch/ })).toHaveCount(0)
      down = false
      await retry.tap()
      await expect(page.getByRole("button", { name: /Q4 launch/ }).first()).toBeVisible({ timeout: 20_000 })
      await expect(retry).toHaveCount(0)
    })
  })
}
