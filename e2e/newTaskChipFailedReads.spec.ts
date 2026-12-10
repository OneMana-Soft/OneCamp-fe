import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"

import { SAM, expectEveryCallAnswered, stubBackend, withStatus } from "./stubbedApp"

// New task's Status and Type menus on a failed read (UX review A27, MAIN CR 4923): the status picker offered the six
// built-in statuses as the project's, and the Type picker stayed at "Loading types…". Each says the failure in the
// app's compact error state with Try again. The menus are drawn in the chip row, whose mask cuts whatever is drawn
// past the row's box, its hit area too (newTaskChipMenus.spec.ts): the whole state shows, Try again takes the press
// and reads again, by mouse at 1280 and by touch on a phone, light and dark.

const P = "7c3e1a2b-4d5f-4e6a-9b8c-0d1e2f3a4b5c"
const project = {
  project_uuid: P,
  project_name: "Q4 launch",
  project_key: "Q4",
  project_is_admin: true,
  project_is_member: true,
  project_team: { team_name: "Product" },
  project_members: [SAM],
}
const type = (builtin: string, name: string) => ({ id: `type-${builtin}`, builtin, name, icon: builtin })
const failed = withStatus(500, { msg: "Something went wrong" })

async function stub(page: Page, testInfo: TestInfo, fail: { statuses: boolean; types: boolean }) {
  await stubBackend(page, testInfo, {
    "/project/forNewTask": { msg: "ok", data: [project] },
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: 0, project_tasks: [] }, pageCount: 1 },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: () => (fail.statuses ? failed : { msg: "ok", data: null }),
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: false } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: () => (fail.types ? failed : { msg: "ok", data: [type("task", "Task"), type("bug", "Bug"), type("request", "Request")], icons: [] }),
    [`/project/${P}/task-templates`]: { msg: "ok", data: { templates: [], defaults: {}, can_manage: true } },
    "/user/assignedTaskList": { msg: "ok", pageCount: 1, data: { user_tasks: [] } },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    "/approvals/waiting": { msg: "ok", data: { items: [] } },
  })
}

/** Whether a press at the middle of `loc` lands on it: nothing drawn over it, and nothing cuts it off. */
const reachable = (loc: Locator) =>
  loc.evaluate((el) => {
    const box = el.getBoundingClientRect()
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return !!hit && el.contains(hit)
  })

for (const theme of ["light", "dark"] as const) {
  for (const [label, use] of [
    ["at 1280", { viewport: { width: 1280, height: 860 } }],
    ["on a phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ] as const) {
    test.describe(`New task's Status and Type menus on a failed read ${label}, ${theme}`, () => {
      test.use({ ...use, colorScheme: theme })

      test("each says the read failed, whole, and its Try again reads again", async ({ page }, testInfo) => {
        const phone = label === "on a phone"
        const press = (loc: Locator) => (phone ? loc.tap() : loc.click())
        const fail = { statuses: true, types: true }
        await stub(page, testInfo, fail)
        await page.goto(`/app/create/task?project=${P}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const chips = page.locator("[data-create-chips]")
        await expect(chips.getByRole("button", { name: /^Type: / })).toBeVisible({ timeout: 60_000 })

        for (const [chip, what, key, row] of [
          [/^Status: /, "this project's statuses", "statuses", /^Cancelled/],
          [/^Type: /, "this project's types", "types", /^Request/],
        ] as const) {
          await press(chips.getByRole("button", { name: chip }).first())
          const menu = page.getByRole("dialog").last()
          const title = menu.getByText(`Couldn't load ${what}`)
          await expect(title).toBeVisible({ timeout: 15_000 })
          const again = menu.getByRole("button", { name: "Try again" })
          await expect(again).toBeVisible()
          // Within the screen, and not cut by the chip row's mask: the press lands on it.
          const box = await again.boundingBox()
          const width = page.viewportSize()!.width
          expect(box && box.x >= 0 && box.x + box.width <= width, `${what}'s Try again within ${width} px`).toBe(true)
          await expect.poll(() => reachable(title), { message: `${what}'s words`, timeout: 5_000 }).toBe(true)
          await expect.poll(() => reachable(again), { message: `${what}'s Try again`, timeout: 5_000 }).toBe(true)
          // Try again reads again: the list comes, and the failure goes.
          fail[key] = false
          await press(again)
          await expect(menu.getByRole("option", { name: row }).last()).toBeVisible({ timeout: 15_000 })
          await expect(menu.getByText(`Couldn't load ${what}`)).toHaveCount(0)
          await page.keyboard.press("Escape")
          await expect(page.getByRole("dialog")).toHaveCount(phone ? 0 : 1)
        }
        await expectEveryCallAnswered(page)
      })
    })
  }
}
