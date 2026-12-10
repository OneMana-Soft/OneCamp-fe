import { expect, test, type Locator, type Page, type Request } from "@playwright/test"

import { POST, VIEWS, openChannel, type View } from "./channelPage"
import { hoverWhenReachable } from "./menuReach"
import { SCHEMES } from "./screens"
import { holdUntil, settled } from "./sheetLayout"
import { SAM, expectEveryCallAnswered, reviewShot } from "./stubbedApp"
import { toast } from "./toasts"

/**
 * The chat door (forms06, asana-06): Make a task from a message is as it was; where the project picked takes
 * triage (New task's list marks it project_triage), "Send to triage" sits beside Create and sends the message with
 * the task (task_send_to_triage), and the reply under the message says it was sent to triage. A project with
 * triage off offers no such button. On a phone the dialog is a sheet whose actions, the new button among them,
 * stand whole at its foot.
 */
const DESK = "9e0b0000-0000-4000-8000-0000000060a1"
const SITE = "9e0b0000-0000-4000-8000-0000000060a2"
const project = (uuid: string, name: string, triage = false) => ({
  project_uuid: uuid, project_name: name, project_team: { team_name: "Support" }, project_is_admin: false, project_is_member: true, project_members: [SAM],
  ...(triage ? { project_triage: { on: true } } : {}),
})
const MADE = "9e0b0000-0000-4000-8000-0000000060b1"

/** The message's actions: its More menu on a computer, its sheet (a long press) on a phone; then Make a task. */
async function makeATask(tab: Page, view: View) {
  const row = tab.locator("[data-message-row]").filter({ hasText: "Staging is green." }).first()
  if (view.phone) {
    const actions = tab.locator("[data-message-sheet]")
    await holdUntil(tab, row.getByText("Staging is green."), actions)
    await actions.getByRole("button", { name: "Make a task" }).tap()
  } else {
    await hoverWhenReachable(row)
    await row.getByRole("button", { name: "More actions" }).click()
    await tab.getByRole("menuitem", { name: "Make a task" }).click()
  }
}

/** Picks a project in the form's project chip (named or not yet). */
async function pickProject(tab: Page, view: View, dialog: Locator, name: string) {
  const chip = dialog.getByRole("button", { name: /^(Project: |Pick a project)/ }).first()
  await (view.phone ? chip.tap() : chip.click())
  const option = tab.getByRole("option", { name })
  await (view.phone ? option.tap() : option.click())
  await expect(dialog.getByRole("button", { name: `Project: ${name}` }).first()).toBeVisible()
}

for (const view of VIEWS) {
  for (const scheme of SCHEMES) {
    test(`at ${view.name}, ${scheme}: a message is sent to triage where the project takes it, and only there`, async ({ browser }, testInfo) => {
      test.setTimeout(300_000)
      const made: Record<string, unknown>[] = []
      const replies: Record<string, unknown>[] = []
      const tab = await openChannel(browser, testInfo, view, scheme, () => ({
        "/project/forNewTask": { msg: "ok", data: [project(SITE, "Website"), project(DESK, "Help desk", true)] },
        [`/project/${DESK}/statuses`]: { msg: "ok", data: null },
        [`/project/${SITE}/statuses`]: { msg: "ok", data: null },
        [`/project/${DESK}/task-templates`]: { msg: "ok", data: { templates: [], defaults: {}, can_manage: false } },
        [`/project/${SITE}/task-templates`]: { msg: "ok", data: { templates: [], defaults: {}, can_manage: false } },
        [`/chat-threads/${POST.post_uuid}/follow`]: { msg: "ok", data: { root: POST.post_uuid, following: false, follow: "auto" } },
        "/task/createTask": (_url: URL, request: Request) => {
          made.push(JSON.parse(request.postData() ?? "{}"))
          return { msg: "ok", task_uuid: MADE, triage: true }
        },
        "/po/createComment": (_url: URL, request: Request) => {
          replies.push(JSON.parse(request.postData() ?? "{}"))
          return { msg: "ok" }
        },
      }))
      await makeATask(tab, view)
      const dialog = tab.getByRole("dialog", { name: "Make a task" })
      await expect(dialog).toBeVisible({ timeout: 60_000 })
      const send = dialog.getByRole("button", { name: "Send to triage" })
      const create = dialog.getByRole("button", { name: "Create task" })

      // A project with triage off: Create alone.
      await pickProject(tab, view, dialog, "Website")
      await expect(create).toBeVisible()
      await expect(send).toHaveCount(0)

      // One that takes triage: Send to triage beside Create, both whole on the screen, on one row.
      await pickProject(tab, view, dialog, "Help desk")
      await expect(send).toBeVisible()
      await expect(send).toBeInViewport({ ratio: 1 })
      await expect(create).toBeInViewport({ ratio: 1 })
      const [a, b] = [await send.boundingBox(), await create.boundingBox()]
      expect(Math.abs((a?.y ?? 0) - (b?.y ?? 0)), "Send to triage and Create on one row").toBeLessThanOrEqual(4)
      expect((a?.x ?? 0) + (a?.width ?? 0), "Send to triage before Create").toBeLessThanOrEqual(b?.x ?? 0)
      if (view.phone) {
        // A sheet: the dialog risen from the screen's foot, its actions at its own foot.
        await settled(dialog)
        const box = await dialog.boundingBox()
        expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - view.viewport.height), "the sheet stands on the screen's foot").toBeLessThanOrEqual(2)
        expect((box?.y ?? 0) + (box?.height ?? 0) - ((b?.y ?? 0) + (b?.height ?? 0)), "the actions at the sheet's foot").toBeLessThanOrEqual(64)
        // The two have a row of their own; Create more keeps its words above them (a bare switch says nothing).
        await expect(dialog.getByText("Create more", { exact: true })).toBeInViewport({ ratio: 1 })
      }
      await reviewShot(tab, "triage-chat-door-dialog", scheme)

      await (view.phone ? send.tap() : send.click())
      await expect.poll(() => made.length).toBe(1)
      expect(made[0]).toMatchObject({ task_project_uuid: DESK, task_send_to_triage: { kind: "post", id: POST.post_uuid } })
      await expect(toast(tab, "Sent to triage")).toBeVisible({ timeout: 20_000 })
      await expect.poll(() => replies.length).toBe(1)
      expect(replies[0]).toMatchObject({ post_id: POST.post_uuid })
      expect(String(replies[0].comment_text_html)).toContain("Sent this to triage")
      await expect(dialog).toBeHidden()
      await expectEveryCallAnswered(tab)
      await tab.context().close()
    })
  }
}
