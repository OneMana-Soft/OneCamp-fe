import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { SHOT_THEMES, reviewShot, stubBackend } from "./stubbedApp"

// UX-PROJECTS-H2 (PROJECTS-19): a member starts a project in their team. With
// the workspace's "Who can make projects" at Team members, New project lists
// the teams its reader may start projects in (GET /team/forNewProject); it
// listed the teams they admin, and told a member "you don't have one yet". New
// project shows on a phone's projects page to everyone, as on a computer: the
// dialog says what to do with no team. Sam here admins no team.

const WEB = { team_uuid: "9e0a0000-0000-4000-8000-0000000000f1", team_name: "Web" }
const MADE = "9e0a0000-0000-4000-8000-0000000000f2"

async function open(page: Page, testInfo: TestInfo, made: Record<string, unknown>[]) {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await stubBackend(page, testInfo, {
    // A project of theirs, so the page's own New project is the one pressed (its top bar's, on a phone).
    "/project/overview": { msg: "ok", data: { projects: [{ project_uuid: "9e0a0000-0000-4000-8000-0000000000f0", project_name: "Help centre", is_admin: 0, open: 3, done: 1, overdue: 0, due_soon: 0 }] } },
    "/project/milestones": { msg: "ok", data: { projects: {} } },
    "/project/forecasts": { msg: "ok", data: {} },
    "/project/templates": { msg: "ok", data: [] },
    "/goal/list": { msg: "ok", data: { goals: [] } },
    "/notices": { msg: "ok", data: [] },
    "/team/forNewProject": { msg: "ok", data: [WEB] },
    "/team/teamListByAdminUID": { msg: "ok", data: [] },
    "/project/createProject": (_url: URL, request: Request) => {
      made.push(request.postDataJSON() as Record<string, unknown>)
      return { msg: "Created project!", data: { project_uuid: MADE, project_name: "Spring campaign" } }
    },
    [`/project/info/${MADE}`]: { msg: "ok", data: { project_uuid: MADE, project_name: "Spring campaign", project_is_admin: 1, project_is_member: 1, project_members: [] } },
  })
  await page.goto("/app/project", { waitUntil: "domcontentloaded", timeout: 120_000 })
}

const SIZES = [
  ["1280", { viewport: { width: 1280, height: 860 } }],
  ["390 touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
] as const

for (const theme of SHOT_THEMES) {
  for (const [size, use] of SIZES) {
    test.describe(`New project for a team's member at ${size}, ${theme}`, () => {
      test.use({ ...use, colorScheme: theme })

      test("a member starts a project in their team", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const made: Record<string, unknown>[] = []
        await open(page, testInfo, made)
        if (size === "1280") await page.getByRole("button", { name: "New project" }).first().click()
        else {
          // A member's phone has New project in its top bar, as an admin's (UX-PROJECTS-H2): it was the admin's alone.
          const entry = page.locator("[data-phone-topbar]").getByRole("button", { name: "New project" })
          await expect(entry).toBeVisible({ timeout: 60_000 })
          await entry.tap()
        }
        const dialog = page.getByRole("dialog", { name: "New project" })
        await expect(dialog).toBeVisible({ timeout: 60_000 })
        if (size !== "1280") {
          // On a phone it is a sheet from the bottom edge, with Create in a footer pinned to its foot.
          await expect(dialog).toHaveAttribute("data-v3-sheet", "")
          // Measured once the sheet has risen (it rises over 220ms).
          const view = page.viewportSize()!
          const gaps = async () => {
            const box = (await dialog.boundingBox())!
            const foot = (await dialog.locator("[data-dialog-footer]").boundingBox())!
            return [Math.abs(box.y + box.height - view.height) <= 2, box.y + box.height - (foot.y + foot.height) <= 24]
          }
          await expect.poll(gaps, { timeout: 5_000 }).toEqual([true, true])
          await expect(dialog.locator("[data-dialog-footer]").getByRole("button", { name: "Create project" })).toBeVisible()
          await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible()
        }
        // Their one team, chosen for them.
        await expect(dialog.getByRole("button", { name: "Web" })).toBeVisible()
        await dialog.getByLabel("Name").fill("Spring campaign")
        await reviewShot(page, "new-project-member", theme)
        await dialog.getByRole("button", { name: "Create project" }).click()
        await expect.poll(() => made.length, { timeout: 20_000 }).toBe(1)
        expect(made[0]).toMatchObject({ project_name: "Spring campaign", project_team_uuid: WEB.team_uuid })
      })
    })
  }
}
