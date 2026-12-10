import { expect, test } from "@playwright/test"

import { SAM, SHOT_THEMES, reviewShot, withStatus } from "../stubbedApp"
import { CollabRelay } from "./collabRelay"
import { openDocAs } from "./twoPeople"
import { toast } from "../toasts"

// V-1417: a to-do made a task in a doc asks "Make a task in…" with the
// projects the reader may add tasks to (GET /project/forNewTask, as New task
// since UX-PROJECTS-H2), a member's projects as well as an admin's; with none,
// it says why and whom to ask; when they can't load, Try again. At 1280 (⌘⇧Enter)
// and on a phone (the bar's "Make it a task", a sheet), in both themes.

const DOC = "c1d0c000-0000-4000-8000-0000000014a1"
const PROJECT = "c1d0c000-0000-4000-8000-0000000014a2"
const TASK = "c1d0c000-0000-4000-8000-0000000014a3"
const NONE = "No project you can add tasks to yet. Ask a project's admin to add you."

for (const theme of SHOT_THEMES) {
  for (const phone of [false, true]) {
    const width = phone ? 390 : 1280
    test(`"Make a task in…" lists the projects you may add tasks to, at ${width}, ${theme}`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const made: string[] = []
      for (const kind of ["listed", "none", "failed"] as const) {
        const tab = await openDocAs(browser, testInfo, new CollabRelay(), SAM, { id: DOC, title: "Notes" }, {
          phone,
          storage: { "ui-theme": theme },
          answers: {
            "/project/forNewTask":
              kind === "failed" ? withStatus(503, { msg: "Unavailable" }) : { msg: "ok", data: kind === "none" ? [] : [{ project_uuid: PROJECT, project_name: "Launch" }] },
            "/doc/todoTask": () => {
              made.push("made")
              return { msg: "ok", data: { task_uuid: TASK } }
            },
          },
        })
        const { page, body } = tab
        // An empty doc's start layer covers its body on a phone: the caret goes in by focus.
        await body.focus()
        await page.keyboard.type("[] Write the notes")
        await expect(body.locator("li.task-item")).toHaveCount(1)
        if (phone) await page.getByRole("button", { name: "Make it a task" }).tap()
        else await page.keyboard.press("Control+Shift+Enter")

        const dialog = page.getByRole("dialog", { name: "Make a task in…" })
        await expect(dialog).toBeVisible({ timeout: 30_000 })
        await expect(dialog).toContainText("These are the projects you may add tasks to.")
        await expect(dialog).not.toContainText("projects you run")
        if (kind === "listed") {
          const launch = dialog.getByRole("option", { name: /Launch/ })
          await expect(launch).toBeVisible({ timeout: 15_000 })
          await reviewShot(page, "v1417-picker-listed", theme)
          await (phone ? launch.tap() : launch.click())
          await expect(toast(page, "Made the task in Launch").first()).toBeVisible({ timeout: 15_000 })
          expect(made).toEqual(["made"])
        } else if (kind === "none") {
          await expect(dialog.getByText(NONE)).toBeVisible({ timeout: 15_000 })
          await reviewShot(page, "v1417-picker-none", theme)
        } else {
          await expect(dialog.getByRole("button", { name: /Couldn't load your projects/ })).toBeVisible({ timeout: 15_000 })
          await reviewShot(page, "v1417-picker-failed", theme)
        }
        // Nothing runs past the screen's width.
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await tab.close()
      }
    })
  }
}
