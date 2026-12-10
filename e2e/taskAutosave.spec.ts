import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"

import { SAM, TASK_PANEL_READS, reviewShot, stubBackend, withStatus, type Answers } from "./stubbedApp"

// UX review 7 Dec, § A 7-8 and § A 2 (UXA2): a task's title saves as it is
// typed, on one line, and says "Saved" only once the server has it; a refused
// rename keeps what was typed, "Not saved · Retry", and Retry sends it again.
// A description's link form opens over everything it sits in, the panel
// beside the page, the panel as a sheet over a narrow window (a dialog) and a
// phone's task page, and takes an address typed without its https://. On a
// phone it is the house sheet, its Save in the pinned footer (UXA8, MAIN's
// ruling on UXA2-2's gap). Escape undoes an edit to a task's name, the title's
// and a subtask's: the name as last saved comes back, and nothing is sent.
// With SHOTS_DIR set, each view is also saved for review.

const P = "9e0a0000-0000-4000-8000-0000000000b7"
const T = "7a5c00b7-0000-4000-8000-000000000001"
const NONE = "0001-01-01T00:00:00Z"
const admin = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = { project_uuid: P, project_name: "Spring launch", project_is_admin: 1, project_is_member: 1, project_members: [SAM], project_access: admin }
const NAME = "Write the launch announcement"
const TASK = {
  task_uuid: T,
  task_name: NAME,
  task_status: "inProgress",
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
  task_key: "SL-12",
}
const SUB = {
  ...TASK,
  task_uuid: "7a5c00b7-0000-4000-8000-000000000002",
  task_name: "Draft the first paragraph",
  task_status: "todo",
  task_key: "SL-13",
}
/** The task as its panel reads it; `more` adds to it (its subtasks). */
const info = (more: Record<string, unknown> = {}) => ({
  msg: "ok",
  data: {
    ...TASK,
    task_description: '<p>Read <a href="https://example.com/brief">the brief</a> before the draft.</p>',
    task_project: { ...project },
    task_sub_tasks: [],
    task_comments: [],
    task_activities: [],
    task_attachments: [],
    task_collaborators: [],
    task_blocked_by: [],
    task_blocks: [],
    ...more,
  },
})

/** Each write the test answers, by what it sent: a rename refused or let through, a description kept or refused. */
function writes() {
  const names: string[] = []
  const descs: string[] = []
  // A rename answers when the test lets it (the tick waits for the answer), refused while `refuse` says so; a
  // description is refused while `refuseDesc` says so.
  const gate = { refuse: false, refuseDesc: false, open: Promise.resolve() as Promise<void>, release: () => {} }
  const hold = () => {
    gate.open = new Promise<void>((r) => (gate.release = r))
  }
  const answers: Answers = {
    "/task/updateTaskName": async (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { task_name: string }
      names.push(body.task_name)
      await gate.open
      // A real server's words for its fault (DESIGN-REVIEWER-10): the client says the status's own words under them.
      return gate.refuse ? withStatus(500, { msg: "internal error" }) : { msg: "ok", data: { ...TASK, task_name: body.task_name } }
    },
    "/task/updateTaskDesc": (_url: URL, request: Request) => {
      descs.push(String((request.postDataJSON() as { task_description?: string }).task_description ?? ""))
      return gate.refuseDesc ? withStatus(500, { msg: "Couldn't save the description" }) : { msg: "ok", data: null }
    },
  }
  return { names, descs, gate, hold, answers }
}

/** The task's panel, or a phone's task page; `fromList`, a phone opens it from the project's list, as a finger does. */
async function openTask(page: Page, testInfo: TestInfo, extra: Answers, phone: boolean, fromList = false) {
  const answers: Answers = {
    ...TASK_PANEL_READS,
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: 1, project_tasks: [TASK] }, pageCount: 1 },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    "/link/source/task/": { msg: "ok", data: { docs: [], boards: [] } },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    "/task/views": { msg: "ok", data: [] },
    [`/task/info/${T}`]: info(),
    ...extra,
  }
  await stubBackend(page, testInfo, answers)
  if (phone && !fromList) {
    // A phone opens a task as its page, a sheet over the app's frame.
    await page.goto(`/app/task/${T}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.getByRole("textbox", { name: "Task name", exact: true })).toBeVisible({ timeout: 60_000 })
    return page.locator("[data-task-panel]").last()
  }
  await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const row = page.locator(`[data-task-id="${T}"]`)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await (phone ? row.getByText(NAME, { exact: true }).tap() : row.getByText(NAME, { exact: true }).click())
  const panel = page.locator("[data-task-panel]").last()
  await expect(panel.getByRole("textbox", { name: "Task name", exact: true })).toBeVisible({ timeout: 30_000 })
  return panel
}

/**
 * The link form opened from the description's link: on top where it is drawn, and it takes "onecamp.dev". On a
 * phone it is the house sheet (link-edit-block): its Save in the pinned footer, its address field at 16 px or more
 * (iOS zooms in on a smaller one), and no card under the link as well.
 */
async function linkFormOnTop(page: Page, panel: Locator, descs: string[], phone: boolean, theme?: string) {
  const press = (l: Locator) => (phone ? l.tap() : l.click())
  const link = panel.locator("[data-task-description] a", { hasText: "the brief" })
  await expect(link).toBeVisible({ timeout: 30_000 })
  await press(link)
  const bar = page.locator("[data-link-bar]")
  await press(bar.getByRole("button", { name: "Edit link" }))
  const form = phone ? page.getByRole("dialog", { name: "Edit link" }) : bar
  const host = phone ? "[data-responsive-sheet]" : "[data-link-bar]"
  const field = form.getByLabel("Link")
  const save = phone ? form.locator("[data-sheet-footer]").getByRole("button", { name: "Save" }) : bar.getByRole("button", { name: "Save" })
  await expect(field).toBeVisible()
  if (phone) {
    await expect(form).toHaveAttribute("data-responsive-sheet", "")
    await expect(bar).toHaveCount(0)
    await expect(form.locator("[data-sheet-footer]").getByRole("button", { name: "Cancel" })).toBeVisible()
    expect(parseFloat(await field.evaluate((el) => getComputedStyle(el).fontSize)), "the address field's size, iOS's no-zoom floor").toBeGreaterThanOrEqual(16)
    // The sheet rises: shot once it has come to rest.
    await expect.poll(async () => (await form.boundingBox())?.y ?? -1).toBeGreaterThan(0)
    await page.waitForTimeout(400)
    if (theme) await reviewShot(page, "taskAutosave-link-sheet-390", theme)
  }
  // What a finger or a pointer meets at the form is the form, not a sheet or a scrim over it.
  const onTop = async (l: Locator) =>
    l.evaluate((el, at) => {
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      return !!hit?.closest(at)
    }, host)
  expect(await onTop(field), "the link form's Link field is the element at its own centre").toBe(true)
  expect(await onTop(save), "the form's Save is the element at its own centre").toBe(true)
  await field.fill("onecamp.dev")
  await press(save)
  await expect(page.getByText("That isn't a web, email or phone link.")).toHaveCount(0)
  if (phone) await expect(form).toHaveCount(0)
  await expect(panel.locator("[data-task-description] a", { hasText: "the brief" })).toHaveAttribute("href", "https://onecamp.dev")
  await expect.poll(() => descs.some((d) => d.includes('href="https://onecamp.dev"')), { timeout: 15_000 }).toBe(true)
}

for (const theme of ["light", "dark"] as const) {
  for (const [where, use] of [
    ["at 1280", { viewport: { width: 1280, height: 860 }, colorScheme: theme }],
    ["at 390 by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme }],
  ] as const) {
    test.describe(`a task's title and its link form ${where}, ${theme}`, () => {
      test.use(use)
      const phone = use.viewport.width < 500

      test("the title keeps one line on Enter, says Saved only once the server has it, and a refused rename offers Retry", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const w = writes()
        const panel = await openTask(page, testInfo, w.answers, phone)
        const title = panel.getByRole("textbox", { name: "Task name" })
        const tick = panel.locator("[data-saved-tick]")

        // Refused: what was typed stays, on one line, and Retry is offered.
        w.gate.refuse = true
        await title.click()
        await title.fill("Ship the spring launch")
        await title.press("Enter")
        await expect(title).not.toBeFocused()
        await expect(title).toHaveValue("Ship the spring launch")
        await expect(panel.getByText("Not saved ·")).toBeVisible({ timeout: 15_000 })
        await expect(tick).toHaveCount(0)
        // The tick is the one report (DESIGN-REVIEWER-1): no toast says the refusal again. The tick's own live region
        // says "Not saved. <the server's words>" to a screen reader, so the toasts' list is what counts.
        await page.waitForTimeout(800)
        await expect(page.getByRole("region", { name: /^Notifications/ }).getByRole("listitem")).toHaveCount(0)
        await reviewShot(page, `taskAutosave-refused-${use.viewport.width}`, theme)

        // Retry sends it again; Saved waits for the server's answer.
        w.gate.refuse = false
        w.hold()
        const sent = w.names.length
        const retry = panel.getByRole("button", { name: "Retry" })
        await (phone ? retry.tap() : retry.click())
        await expect.poll(() => w.names.length).toBe(sent + 1)
        expect(w.names.at(-1)).toBe("Ship the spring launch")
        await page.waitForTimeout(600)
        await expect(tick).toHaveCount(0)
        w.gate.release()
        await expect(tick).toBeVisible({ timeout: 15_000 })
        await expect(panel.getByText("Not saved ·")).toHaveCount(0)
        await reviewShot(page, `taskAutosave-saved-${use.viewport.width}`, theme)

        // Enter ends the edit: the title never takes a second line.
        await title.click()
        await title.press("End")
        await title.press("Enter")
        await expect(title).not.toBeFocused()
        expect(await title.inputValue()).not.toContain("\n")
        expect(w.names.every((n) => !n.includes("\n"))).toBe(true)
      })

      test("the description's link form opens on top and takes an address without https://", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const w = writes()
        const panel = await openTask(page, testInfo, w.answers, phone)
        await linkFormOnTop(page, panel, w.descs, phone, theme)
        await reviewShot(page, `taskAutosave-link-${use.viewport.width}`, theme)
      })

      // HOUSE-1 (DESIGN-FIX-1, 9 Dec): a refused change its field says in place ("Not saved · Retry") is said there
      // and nowhere else, the description's as the title's. The Offline Store's interceptor (lib/offline/http) toasted
      // a refused task change at once, before the field could claim it (lib/http/writeSaid), so a production page
      // said a refused description twice; jsdom, with no store open, never saw it.
      test("a refused description is said under it, and by no toast", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const w = writes()
        const panel = await openTask(page, testInfo, w.answers, phone)
        const toasts = page.getByRole("region", { name: /^Notifications/ }).getByRole("listitem")
        w.gate.refuseDesc = true
        const desc = panel.locator("[data-task-description]")
        // At the text's start, clear of its link.
        const text = desc.locator('[contenteditable="true"]')
        await (phone ? text.tap({ position: { x: 6, y: 10 } }) : text.click({ position: { x: 6, y: 10 } }))
        await page.keyboard.press("End")
        await page.keyboard.type(" Today.")
        await expect(desc.getByText("Not saved ·")).toBeVisible({ timeout: 15_000 })
        expect(w.descs.at(-1)).toContain("Today.")
        await page.waitForTimeout(800)
        await expect(toasts).toHaveCount(0)
        await reviewShot(page, `taskAutosave-desc-refused-${use.viewport.width}`, theme)
      })

      // HOUSE-1 (DESIGN-FIX-1): a rename still on its way when the panel closes, refused after, is said by a toast,
      // its place being gone. The title's request went quiet while it was on screen (OWN_ERRORS), so it was said
      // nowhere; now the field claims a refusal only while it is there to say it (hooks/useAutosave).
      // HOUSE-2 (DESIGN-REVIEWER-10): that toast is the failure's only report, so it names what didn't happen, the task
      // by the name it keeps; with the server's real answer it read "Something went wrong", naming nothing.
      test("a rename refused after the panel closed is said by a toast, once", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const w = writes()
        // A phone opens it from the project's list, so its way back is to the list.
        const panel = await openTask(page, testInfo, w.answers, phone, true)
        const press = (l: Locator) => (phone ? l.tap() : l.click())
        const toasts = page.getByRole("region", { name: /^Notifications/ }).getByRole("listitem")
        const title = panel.getByRole("textbox", { name: "Task name", exact: true })
        w.gate.refuse = true
        w.hold()
        await press(title)
        await title.fill("Ship the spring launch")
        await title.press("Enter")
        await expect.poll(() => w.names.at(-1)).toBe("Ship the spring launch")
        // Closed while the rename waits for its answer: the panel's ×, or a phone's Back.
        await press(phone ? page.getByRole("button", { name: "Back", exact: true }).first() : panel.getByRole("button", { name: "Close panel" }))
        await expect(page.getByRole("textbox", { name: "Task name", exact: true })).toHaveCount(0, { timeout: 30_000 })
        w.gate.release()
        const said = toasts.filter({ hasText: `Couldn't rename “${NAME}”` })
        await expect(said).toHaveCount(1, { timeout: 15_000 })
        await expect(said).toContainText("The server hit a problem. Try again in a moment.")
        await page.waitForTimeout(800)
        await expect(said).toHaveCount(1)
        await expect(toasts).toHaveCount(1)
        expect(w.names).toEqual(["Ship the spring launch"])
        await reviewShot(page, `taskAutosave-closed-refused-${use.viewport.width}`, theme)
      })

      // UXA2-2's gap, MAIN's ruling (8 Dec): Escape kept what was typed, and saved it. It puts back the name as last
      // saved (before an edit was sent, as the panel opened; after, the last save), sends nothing, and the panel
      // stays; a subtask's name the same. Enter still saves.
      test("Escape puts back a task's name as last saved and sends nothing; Enter still saves", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const w = writes()
        const panel = await openTask(page, testInfo, { ...w.answers, [`/task/info/${T}`]: info({ task_sub_tasks: [SUB] }) }, phone)
        const title = panel.getByRole("textbox", { name: "Task name", exact: true })

        await title.click()
        await title.fill("Ship it by mistake")
        await title.press("Escape")
        await expect(title).toHaveValue(NAME)
        await expect(title).not.toBeFocused()
        await expect(panel).toBeVisible()
        await page.waitForTimeout(1200)
        expect(w.names, "an undone edit is never sent").toEqual([])

        await title.click()
        await title.fill("Ship the spring launch")
        await expect.poll(() => w.names).toEqual(["Ship the spring launch"])
        await expect(panel.locator("[data-saved-tick]")).toBeVisible({ timeout: 15_000 })
        await title.press("End")
        await title.pressSequentially(" now")
        await title.press("Escape")
        await expect(title).toHaveValue("Ship the spring launch")
        await page.waitForTimeout(1200)
        expect(w.names, "the last save stands, the words after it undone").toEqual(["Ship the spring launch"])
        await reviewShot(page, `taskAutosave-escape-${use.viewport.width}`, theme)

        const step = panel.getByPlaceholder("Subtask name")
        await step.click()
        await step.fill("Draft it twice")
        await step.press("Escape")
        await expect(step).toHaveValue(SUB.task_name)
        await expect(panel).toBeVisible()
        await page.waitForTimeout(1200)
        expect(w.names, "a subtask's undone rename is never sent").toEqual(["Ship the spring launch"])

        await title.click()
        await title.fill("Ship the spring launch today")
        await title.press("Enter")
        await expect.poll(() => w.names.at(-1)).toBe("Ship the spring launch today")
        await expect(title).not.toBeFocused()
        if (!phone) {
          // One press, one thing: with nothing to undo, the next Escape closes the panel.
          await page.keyboard.press("Escape")
          await expect(panel.getByRole("textbox", { name: "Task name", exact: true })).toHaveCount(0)
        }
      })
    })
  }

  // A window under 1100 px draws the right panel as a sheet over the page, a
  // dialog with its scrim (app/app/LayoutContent): the form sat under it.
  test.describe(`the link form over the panel's sheet at 1024, ${theme}`, () => {
    test.use({ viewport: { width: 1024, height: 768 }, colorScheme: theme })
    test("the description's link form opens over the sheet and takes an address without https://", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const w = writes()
      const panel = await openTask(page, testInfo, w.answers, false)
      await expect(page.locator("[data-right-panel-sheet]")).toBeVisible()
      await linkFormOnTop(page, panel, w.descs, false)
      await reviewShot(page, "taskAutosave-link-sheet-1024", theme)
    })
  })
}
