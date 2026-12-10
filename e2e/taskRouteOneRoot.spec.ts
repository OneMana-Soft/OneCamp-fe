import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"

import { logFailures, SAM, stubBackend, TASK_PANEL_READS, withStatus } from "./stubbedApp"

// The task page is a server file that renders TaskRoute, a client export of the task panel's own module
// (components/rightPanel/taskInfoPanel.tsx; its code is components/task/taskRoute.tsx), so the page and the panel's
// lazy group share one client root and Turbopack cuts one set of chunks for both (FLUID-POOL-1, 1 Dec 2026;
// app/app/task/taskPageOneRoot.test.ts). Nothing the reader sees may change with it: every way in still draws the
// same task, at 1280 and at 390 with touch. By its URL (its id and its key), from a list (a press opens the panel
// at 1280, a tap opens the page on a phone), beside in the split view (a computer's; a phone draws no pane and its
// page still works), and a task that isn't there (an id and a key that name nothing). A guest's view of a task is
// e2e/guestApproval.spec.ts, run beside this one. No page error and no failed chunk load in any of them.

const P = "9e0a0000-0000-4000-8000-0000000000f9"
const NAME = "Plan the spring launch"
const OTHER = "Fix sign-in on Safari"
const id = (i: number) => `7a5c00f9-0000-4000-8000-${String(i + 1).padStart(12, "0")}`
const GONE = "7a5c00f9-0000-4000-8000-0000000000ff"
const NONE = "0001-01-01T00:00:00Z"
const project = { project_uuid: P, project_name: "Launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM] }
const tasks = [NAME, OTHER].map((name, i) => ({
  task_uuid: id(i),
  task_name: name,
  task_key: `Q4-${12 + i}`,
  task_status: "todo",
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
  task_project: { project_uuid: P, project_name: "Launch" },
}))
/** Each task's description, and the words that show it was drawn. */
const DESCRIPTIONS = [
  ["Three weeks out: the page, the post and the film, and the day each one ships.", "Three weeks out"],
  ["Safari drops the session after the sign-in redirect: the steps to see it, and the fix.", "Safari drops the session"],
] as const

/** The task panel's read of the i-th task: the task whole, its project, and nothing hung on it. */
function info(i: number) {
  return {
    msg: "ok",
    data: {
      ...tasks[i],
      task_description: `<p>${DESCRIPTIONS[i][0]}</p>`,
      task_project: { ...project },
      task_sub_tasks: [],
      task_comments: [],
      task_activities: [],
      task_attachments: [],
      task_collaborators: [],
      task_blocked_by: [],
      task_blocks: [],
    },
    included: {
      cycle: { data: null },
      recurrence: { data: null },
      client_review: { data: null },
      time_summary: { data: { entries: [], seconds: 0, billable_seconds: 0, running: null } },
      statuses: { data: null },
      fields: { data: { fields: [], can_edit: true } },
    },
  }
}

function answers() {
  const t = tasks[0]
  return {
    ...TASK_PANEL_READS,
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: tasks.length, project_tasks: tasks }, pageCount: 1 },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    "/notices": { msg: "ok", data: [] },
    "/entities": { msg: "ok", data: [] },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/task/release/": { msg: "ok", data: { releases: [], options: [], can_edit: true, can_change_released: false } },
    "/task/resolve/Q4-12": { msg: "ok", data: { task_uuid: t.task_uuid, task_key: "Q4-12" } },
    "/task/resolve/ZZ-9": withStatus(404, { msg: "not found" }),
    [`/task/info/${GONE}`]: withStatus(404, { msg: "not found" }),
    [`/task/info/${t.task_uuid}`]: info(0),
    [`/task/info/${tasks[1].task_uuid}`]: info(1),
  }
}

/** Every page error and every script that failed to load: the page's chunks and the panel's must all come. */
function watchBreaks(page: Page): string[] {
  const breaks: string[] = []
  logFailures(page)
  page.on("pageerror", (e) => breaks.push(`PAGEERROR ${e.message}`))
  page.on("requestfailed", (r) => {
    if (r.resourceType() === "script") breaks.push(`SCRIPT FAILED ${new URL(r.url()).pathname}`)
  })
  page.on("response", (r) => {
    if (r.request().resourceType() === "script" && r.status() >= 400) breaks.push(`SCRIPT ${r.status()} ${new URL(r.url()).pathname}`)
  })
  return breaks
}

async function open(page: Page, testInfo: TestInfo, path: string, split?: string) {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  if (split) {
    await page.addInitScript((kept) => {
      try {
        if (!sessionStorage.getItem("oc_split_layout")) localStorage.setItem("oc_split_layout", kept)
      } catch {
        /* storage blocked */
      }
    }, JSON.stringify({ panes: [{ kind: "task", id: split }], order: [], sizes: {} }))
  }
  const breaks = watchBreaks(page)
  await stubBackend(page, testInfo, answers())
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 })
  return breaks
}

/** The i-th task (the first unless named) drawn whole in its panel: its title, its status and its description. */
async function drawsTheTask(panel: Locator, i = 0) {
  const name = tasks[i].task_name
  await expect(panel.locator("[data-task-body]").getByText(name).or(panel.locator("[data-task-body] textarea")).first()).toBeVisible({ timeout: 60_000 })
  await expect(panel.locator('[data-property="status"]').first()).toBeVisible({ timeout: 20_000 })
  await expect(panel.getByText(DESCRIPTIONS[i][1]).first()).toBeVisible({ timeout: 20_000 })
  const title = panel.locator("[data-task-body] textarea").first()
  if (await title.count()) await expect(title).toHaveValue(name)
}

const onPage = (page: Page) => page.locator("[data-task-page] [data-task-panel]")

for (const [label, viewport, phone] of [
  ["at 1280", { width: 1280, height: 800 }, false],
  ["at 390 with touch", { width: 390, height: 844 }, true],
] as const) {
  test.describe(`the task page and the task panel, one client root, ${label}`, () => {
    // Each screen says its touch, so 1280 is a computer in any project and 390 a phone (BH1-P390).
    test.use({ viewport, isMobile: phone, hasTouch: phone })

    test("by its URL: the task page draws the task", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const breaks = await open(page, testInfo, `/app/task/${tasks[0].task_uuid}`)
      await drawsTheTask(onPage(page))
      expect(breaks, "page errors and failed scripts").toEqual([])
    })

    test("by its key: the task page finds the task and draws it", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const breaks = await open(page, testInfo, "/app/task/Q4-12")
      await drawsTheTask(onPage(page))
      expect(breaks, "page errors and failed scripts").toEqual([])
    })

    test(phone ? "from a list: a tap opens the task page" : "from a list: a press opens the task panel beside the list", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const breaks = await open(page, testInfo, `/app/project/${P}?tab=list`)
      if (phone) {
        const row = page.locator(`[data-task-id="${tasks[0].task_uuid}"][data-phone-task-row]`)
        await expect(row).toBeVisible({ timeout: 60_000 })
        await page.waitForTimeout(1000)
        await row.getByText(NAME).tap()
        await page.waitForURL(new RegExp(`/app/task/${tasks[0].task_uuid}`), { timeout: 30_000 })
        await drawsTheTask(onPage(page))
      } else {
        await expect(page.getByText(NAME, { exact: true }).first()).toBeVisible({ timeout: 60_000 })
        await page.waitForTimeout(1000)
        await page.getByText(NAME, { exact: true }).first().click()
        await drawsTheTask(page.locator("[data-task-panel]").first())
        expect(new URL(page.url()).pathname, "the list stays the page").toBe(`/app/project/${P}`)
        await expect(page.locator("[data-task-page]")).toHaveCount(0)
      }
      expect(breaks, "page errors and failed scripts").toEqual([])
    })

    if (phone) {
      test("beside: a split view kept from a computer draws no pane on a phone, and the task page still draws", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const breaks = await open(page, testInfo, `/app/task/${tasks[0].task_uuid}`, tasks[0].task_uuid)
        await drawsTheTask(onPage(page))
        await expect(page.locator("section[data-split-view]")).toHaveCount(0)
        expect(breaks, "page errors and failed scripts").toEqual([])
      })
    } else {
      test("beside: the split view's pane draws the task's panel", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const breaks = await open(page, testInfo, `/app/project/${P}?tab=list`, tasks[0].task_uuid)
        const pane = page.locator("section[data-split-view]")
        await expect(pane).toHaveCount(1, { timeout: 60_000 })
        await drawsTheTask(pane.locator("[data-task-panel]").first())
        expect(breaks, "page errors and failed scripts").toEqual([])
      })

      // The split view never draws a pane for the item the page shows (store/slice/splitSlice.ts: restoreSplit
      // and setHere drop it), so the pane holds the list's other task: the page and a pane each draw a task panel.
      test("beside: the task page with another task in a pane draws each in its own", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const breaks = await open(page, testInfo, `/app/task/${tasks[0].task_uuid}`, tasks[1].task_uuid)
        await drawsTheTask(onPage(page))
        const pane = page.locator("section[data-split-view]")
        await expect(pane).toHaveCount(1, { timeout: 60_000 })
        await drawsTheTask(pane.locator("[data-task-panel]").first(), 1)
        expect(breaks, "page errors and failed scripts").toEqual([])
      })
    }

    test("a task that isn't there: an id says so with the way back to My Tasks", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const breaks = await open(page, testInfo, `/app/task/${GONE}`)
      const gone = page.locator("[data-task-page] [data-load-failure=gone]")
      await expect(gone).toBeVisible({ timeout: 60_000 })
      await expect(gone).toContainText("kept to a few people")
      await expect(gone.getByRole("link", { name: "Back to My Tasks" })).toBeVisible()
      expect(breaks, "page errors and failed scripts").toEqual([])
    })

    test("a task that isn't there: a key says there's no such task, with the way back", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const breaks = await open(page, testInfo, "/app/task/ZZ-9")
      const gone = page.locator("[data-task-page] [data-load-failure=gone]")
      await expect(gone).toBeVisible({ timeout: 60_000 })
      await expect(gone).toContainText("There's no task ZZ-9 that you can open")
      await expect(gone.getByRole("link", { name: "Back to My Tasks" })).toBeVisible()
      expect(breaks, "page errors and failed scripts").toEqual([])
    })
  })
}
