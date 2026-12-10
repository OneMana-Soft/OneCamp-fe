// V-1272: the shell holds still while a task opens beside the page. At 1280
// the right panel opened 0 px wide (its title in the document, off the right
// edge) and took its width a frame or more later; in that frame the sheet
// narrowed from 1016 to 567 px, the demo's note wrapped from one line to two
// (40 to 53 px) and pushed the list down 13 px: a page-level layout shift of
// 0.1495 after the title's first frame. Here, from the first frame the title
// is in the document: it is on screen (the panel has its width in that
// frame), and every layout-shift entry after it (Chromium's own, the press's
// hadRecentInput kept) adds up to 0.02 at most, page-level; the notice keeps
// its 40 px, the list its top, and the note's action stays there to press.
// At 390 with touch (the panel is a drawer there) the shell's own entries
// stay under the same bar and the notice keeps its height.
import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { SAM, stubBackend } from "./stubbedApp"

// look's lab has it: an entrance slide is a transform, never a shift.

const P = "9e0a0000-0000-4000-8000-0000000000f8"
const NAMES = ["Plan the spring launch", "Fix sign-in on Safari", "Write the release notes", "Audit the CSV import"]
const id = (i: number) => `7a5c00f8-0000-4000-8000-${String(i + 1).padStart(12, "0")}`
const NONE = "0001-01-01T00:00:00Z"
const project = { project_uuid: P, project_name: "Launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM] }
const tasks = NAMES.map((name, i) => ({
  task_uuid: id(i),
  task_name: name,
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
const LIMIT = 0.02

function answers() {
  const t = tasks[0]
  return {
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: tasks.length, project_tasks: tasks }, pageCount: 1 },
    [`/project/taskListForKanban/${P}`]: {
      msg: "ok",
      data: { ...project, project_tasks_backlog: [], project_tasks_todo: tasks, project_tasks_in_progress: [], project_tasks_in_review: [], project_tasks_done: [], project_tasks_canceled: [], project_tasks_done_count: 0 },
    },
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
    "/task/time/": { msg: "ok", data: null },
    "/task/recurrence/": { msg: "ok", data: null },
    "/task/cycle/": { msg: "ok", data: null },
    "/task/clientReview/": { msg: "ok", data: null },
    // As the API always sends it (business/Release ForTask): both lists, empty here.
    "/task/release/": { msg: "ok", data: { releases: [], options: [], can_edit: true, can_change_released: false } },
    [`/task/info/${t.task_uuid}`]: {
      msg: "ok",
      data: {
        ...t,
        // A description as tasks have them (a paragraph and a list): a phone draws it above the properties.
        task_description: "<p>Three weeks out: the page, the post and the film, who owns each, and the day each one ships. Nothing goes out before the numbers are checked.</p><ul><li><p>The launch page</p></li><li><p>The post</p></li><li><p>The film</p></li></ul>",
        task_project: { ...project },
        task_sub_tasks: [],
        task_comments: [],
        task_activities: [],
        task_attachments: [],
        task_collaborators: [],
        task_blocked_by: [],
        task_blocks: [],
      },
      // What the API sends with the task (?include=, panelIncludes): the panel's parts, its project's statuses and fields
      // among them, so the status row can draw with the task's answer (as it did on bb52db4eb).
      included: {
        cycle: { data: null },
        recurrence: { data: null },
        client_review: { data: null },
        time_summary: { data: { entries: [], seconds: 0, billable_seconds: 0, running: null } },
        statuses: { data: null },
        fields: { data: { fields: [], can_edit: true } },
      },
    },
  }
}

/** A layout shift: when, its score, whether input came just before it, whether it moved anything inside the panel. */
type Shift = { t: number; v: number; recent: boolean; panel: boolean; src: string[] }
type Shell = { shifts: Shift[]; title: number | null; seen: boolean; width: number }

/**
 * In every document: Chromium's layout-shift entries (buffered, hadRecentInput kept), and the first frame the panel's
 * title is in the document, read once that frame is drawn (a task queued from its animation frame): the time, whether
 * the title was on screen in it (inside the viewport, with a width), and the panel's width then.
 */
function watch() {
  type Source = { node?: Node | null }
  const w = window as unknown as { __shell: Shell }
  const s: Shell = (w.__shell = { shifts: [], title: null, seen: false, width: 0 })
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean; sources?: Source[] }[]) {
        const els = (e.sources ?? []).map((x) => x.node).filter((n): n is Element => n instanceof Element)
        s.shifts.push({
          t: e.startTime,
          v: e.value,
          recent: e.hadRecentInput,
          panel: els.some((n) => !!n.closest("[data-task-panel], [data-right-panel]")),
          src: els.map((n) => `${n.tagName.toLowerCase()}${n.id ? "#" + n.id : ""}.${String(n.className).split(/\s+/).slice(0, 2).join(".")}`),
        })
      }
    }).observe({ type: "layout-shift", buffered: true })
  } catch {}
  const read = () => {
    if (s.title !== null) return
    const el = document.querySelector("[data-task-panel] [data-task-body] textarea, [data-task-panel] [data-task-body] p.text-title-2")
    if (!el || !(el instanceof HTMLTextAreaElement ? el.value : (el.textContent ?? "")).trim()) return
    s.title = performance.now()
    const box = el.getBoundingClientRect()
    s.seen = box.width > 0 && box.height > 0 && box.left < innerWidth && box.right > 0 && box.top < innerHeight && box.bottom > 0
    s.width = Math.round(document.querySelector("[data-right-panel]")?.getBoundingClientRect().width ?? 0)
  }
  const tick = () => {
    setTimeout(read, 0)
    if (s.title === null) requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

async function openList(page: Page, testInfo: TestInfo) {
  // The demo's note shows (a first visit): it is the notice that wrapped.
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await page.addInitScript(watch)
  await stubBackend(page, testInfo, answers())
  await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
}

const note = (page: Page) => page.locator("[data-notice]").filter({ hasText: "This demo is shared." })
const listTop = (page: Page) => page.locator('[data-split-view="-1"]').evaluate((el) => Math.round(el.getBoundingClientRect().top))
const height = async (page: Page) => Math.round((await note(page).boundingBox())?.height ?? -1)

/** Once the panel has settled: the entries after the title's first frame, all of them and those outside the panel. */
async function shiftsAfterTitle(page: Page, how: string) {
  const panel = page.locator("[data-task-panel]")
  await expect(panel.locator("[data-task-body]").getByText(NAMES[0]).or(panel.locator("[data-task-body] textarea")).first()).toBeVisible({ timeout: 20_000 })
  await expect(panel.getByText("Three weeks out").first()).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(1500)
  const s = await page.evaluate(() => (window as unknown as { __shell: Shell }).__shell)
  expect(s.title, "the title in the document").not.toBeNull()
  const after = s.shifts.filter((x) => x.t > s.title!)
  const sum = (xs: Shift[]) => +xs.reduce((a, x) => a + x.v, 0).toFixed(4)
  const say = after.map((x) => `+${Math.round(x.t - s.title!)}ms v${x.v.toFixed(4)}${x.recent ? " recent" : ""}${x.panel ? " panel" : ""} ${x.src.join(" | ")}`).join("; ") || "none"
  const r = { page: sum(after), shell: sum(after.filter((x) => !x.panel)), seen: s.seen, width: s.width, said: say }
  console.log(`SHELL ${page.viewportSize()?.width} ${how} page ${r.page} shell ${r.shell} seen ${r.seen} width ${r.width} | ${say}`)
  return r
}

test.describe("opening a task: the shell holds still", () => {
  test.describe("at 1280", () => {
    test.use({ viewport: { width: 1280, height: 800 }, contextOptions: { reducedMotion: "reduce" } })
    test("pressed in the list: the panel has its width in the title's first frame, and nothing moves after it", async ({ page }, testInfo) => {
      await openList(page, testInfo)
      await expect(page.getByText(NAMES[0], { exact: true }).first()).toBeVisible({ timeout: 60_000 })
      await expect(note(page)).toBeVisible({ timeout: 20_000 })
      await page.waitForTimeout(1000)
      const before = { height: await height(page), top: await listTop(page) }
      expect(before.height, "the demo's note, one line").toBe(40)
      await page.getByText(NAMES[0], { exact: true }).first().click()
      const r = await shiftsAfterTitle(page, "press")
      expect(r.seen, `the title on screen in its first frame (the panel ${r.width}px wide then)`).toBe(true)
      expect(r.width, "the panel at its width in that frame").toBeGreaterThanOrEqual(360)
      expect(r.page, `page-level layout shift after the title's first frame (at most ${LIMIT}): ${r.said}`).toBeLessThanOrEqual(LIMIT)
      // The sheet is narrower now; the notice kept its 40px, the list its top, and the note's action is there to press.
      expect(await height(page), "the demo's note beside the open panel").toBe(before.height)
      expect(await listTop(page), "the list's top beside the open panel").toBe(before.top)
      const gotIt = note(page).getByRole("button", { name: "Got it" })
      await expect(gotIt).toBeVisible()
      await gotIt.click({ trial: true })
      await gotIt.click()
      await expect(note(page)).toHaveCount(0)
    })
  })

  test.describe("at 390 with touch", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, contextOptions: { reducedMotion: "reduce" } })
    test("tapped in the list: the shell holds while the task page comes", async ({ page }, testInfo) => {
      await openList(page, testInfo)
      const row = page.locator(`[data-task-id="${tasks[0].task_uuid}"][data-phone-task-row]`)
      await expect(row).toBeVisible({ timeout: 60_000 })
      await page.waitForTimeout(1000)
      const before = (await note(page).count()) ? await height(page) : null
      await row.getByText(NAMES[0]).tap()
      await page.waitForURL(new RegExp(`/app/task/${tasks[0].task_uuid}`), { timeout: 30_000 })
      const r = await shiftsAfterTitle(page, "press")
      // Inside the panel is fluid-18's (e2e/taskPanelSteady.spec.ts); the shell's own entries are this one's.
      expect(r.shell, `layout shift outside the panel after the title's first frame (at most ${LIMIT}): ${r.said}`).toBeLessThanOrEqual(LIMIT)
      if (before !== null && (await note(page).count())) expect(await height(page), "the demo's note on the task page").toBe(before)
    })
  })
})
