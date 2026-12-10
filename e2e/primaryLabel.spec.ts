import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"

import { contrastRatio, rgbToHex } from "../lib/color/oklch"
import { inkAndGround } from "./contrast"
import { SAM, reviewShot, stubBackend, untilStill } from "./stubbedApp"

// DESIGN-REVIEWER-7 N2 (HOUSE-1, 9 Dec): the primary button's label on its fill, read as drawn, in light and in
// dark: My tasks' New task, and the new task form's Create task (a dialog at 1280, a sheet on a phone). Every
// primary on screen, at rest, reads at AA (4.5:1); app/paletteContrast.test.ts pins the tokens themselves.

const P = "5a1e7c2d-0b3f-4d6a-8e9c-1f2a3b4c5d6e"
/** A project to add the task to, so the form's picker has one, and My tasks' list, empty (left unanswered, each said it couldn't load). */
const project = { project_uuid: P, project_name: "Website relaunch", project_key: "WEB", project_is_admin: true, project_is_member: true, project_team: { team_name: "Product" }, project_members: [SAM] }

async function openMyTasks(page: Page, testInfo: TestInfo) {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await stubBackend(page, testInfo, {
    "/project/forNewTask": { msg: "ok", data: [project] },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    "/user/assignedTaskList": { msg: "ok", pageCount: 1, data: { user_tasks: [] } },
  })
  await page.goto("/app/myTask", { waitUntil: "domcontentloaded", timeout: 120_000 })
}

/**
 * Every primary button on screen that can be pressed: its label's contrast on its fill, as drawn. One under an open
 * dialog's scrim is passed over (the dialog hides the page from assistive tech, aria-hidden): the scrim dims it.
 */
async function primariesRead(page: Page, where: string) {
  const primaries = page.locator('[data-tone="primary"]:visible:not(:disabled):not([aria-disabled="true"]):not([aria-hidden="true"] *)')
  await expect(primaries.first()).toBeVisible({ timeout: 30_000 })
  // At rest: a dialog still fading in drew its Create task lighter, 4.47:1 against the page under it (house-e2e-green1).
  await untilStill(page)
  const read: string[] = []
  for (const b of await primaries.all()) {
    const { ink, ground } = await inkAndGround(page, b)
    const ratio = contrastRatio(ink, ground)
    const said = `${where} "${((await b.textContent()) ?? "").trim()}" ${rgbToHex(ink)} on ${rgbToHex(ground)} ${ratio.toFixed(2)}:1`
    read.push(said)
    console.log(`PRIMARY ${said}`)
    expect(ratio, said).toBeGreaterThanOrEqual(4.5)
  }
  return read
}

/** The new task form, with a title, so its Create task can be pressed. */
async function newTaskForm(page: Page, open: Locator) {
  await open.click()
  const title = page.getByLabel("Task title")
  await expect(title).toBeVisible({ timeout: 60_000 })
  await title.fill("Draft the launch post")
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`a primary button's label at 1280, ${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 860 }, colorScheme: theme })

    test("reads at AA on its fill: New task, and the form's Create task", async ({ page }, testInfo) => {
      await openMyTasks(page, testInfo)
      const button = page.getByRole("button", { name: "New task" }).filter({ has: page.locator(".kbd") }).first()
      await expect(button).toBeVisible({ timeout: 60_000 })
      await primariesRead(page, "my tasks")
      await reviewShot(page, "primary-label-mytasks", theme)
      await newTaskForm(page, button)
      await primariesRead(page, "new task")
      await reviewShot(page, "primary-label-newtask", theme)
    })
  })

  test.describe(`a primary button's label at 390 by touch, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme })

    test("reads at AA on its fill: the new task sheet's Create task", async ({ page }, testInfo) => {
      await openMyTasks(page, testInfo)
      const options = page.getByRole("button", { name: "Task list options" })
      await expect(options).toBeVisible({ timeout: 60_000 })
      await options.tap()
      const title = page.getByLabel("Task title")
      await page.getByRole("dialog", { name: "My tasks" }).getByRole("button", { name: "Create task" }).tap()
      await expect(title).toBeVisible({ timeout: 60_000 })
      await title.fill("Draft the launch post")
      await primariesRead(page, "new task sheet")
      await reviewShot(page, "primary-label-newtask", theme)
    })
  })
}
