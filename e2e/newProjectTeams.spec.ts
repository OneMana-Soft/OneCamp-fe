import { expect, test, type Page } from "@playwright/test"

import { reviewShot, stubBackend, withStatus, type Answers } from "./stubbedApp"
import { expectNoToast } from "./toasts"
import { overlapping, reachesIn } from "./touchReach"
import { expectTouchSize } from "./touchTarget"

// New project's teams are the ones the member may start a project in, by the
// workspace's "Who can make projects" (GET /team/forNewProject, V-1270), at
// 1280 with a mouse and at 390 by touch. Sam is a member who admins no team
// (/team/teamListByAdminUID lists none), in a workspace whose rule lets
// members make projects: New project offers their teams, and Create makes the
// project in the one picked. With no team to pick it says so in words; a read
// that failed says so and tries again.

const OPS = { team_uuid: "7e000000-0000-4000-8000-0000000000b1", team_name: "Ops" }
const STUDIO = { team_uuid: "7e000000-0000-4000-8000-0000000000b2", team_name: "Studio" }
const PROJECT = "9a000000-0000-4000-8000-0000000000c1"
const OVERVIEW: Answers = {
  "/project/overview": { msg: "ok", data: { projects: [] } },
  "/goal/list": { msg: "ok", data: { goals: [] } },
  "/notices": { msg: "ok", data: [] },
  "/project/templates": { msg: "ok", data: [] },
  // The teams Sam admins: none. New project read only these, so it offered none.
  "/team/teamListByAdminUID": { msg: "ok", data: [] },
}

for (const phone of [false, true]) {
  const device = phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }
  const at = phone ? "at 390 by touch" : "at 1280 with a mouse"
  const press = (l: ReturnType<Page["locator"]>) => (phone ? l.tap() : l.click())

  const newProject = async (browser: import("@playwright/test").Browser, testInfo: import("@playwright/test").TestInfo, answers: Answers) => {
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await stubBackend(page, testInfo, { ...OVERVIEW, ...answers })
    await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
    await page.goto("/app/project", { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.getByText("No projects yet")).toBeVisible({ timeout: 60_000 })
    await press(page.getByRole("button", { name: "New project", exact: true }).filter({ visible: true }).last())
    const dialog = page.getByRole("dialog", { name: "New project" })
    await expect(dialog).toBeVisible({ timeout: 30_000 })
    return { context, page, dialog }
  }

  test(`${at}, a member the rule lets make projects picks one of their teams and makes the project there`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const bodies: unknown[] = []
    const { context, page, dialog } = await newProject(browser, testInfo, {
      "/team/forNewProject": { msg: "ok", data: [OPS, STUDIO] },
      "/project/createProject": (_url: URL, request: { postDataJSON: () => unknown }) => {
        bodies.push(request.postDataJSON())
        return { msg: "ok", data: { project_uuid: PROJECT, project_name: "Acme site" } }
      },
    })
    await dialog.getByLabel("Name").fill("Acme site")
    const pick = dialog.getByRole("button", { name: "Select team" })
    await expect(pick).toBeVisible({ timeout: 30_000 })
    if (phone) {
      // A finger reaches the picker by the touch target rule (app/phone.css), not its drawn box, and no other control shares it.
      const reaches = await reachesIn(page, "#create-project-dialog")
      const reach = reaches.find((r) => r.name === "Select team")
      expectTouchSize(reach && reach.bottom - reach.top, "the team picker's reach")
      expect(overlapping(reaches).filter((pair) => pair.includes("Select team"))).toEqual([])
    }
    await press(pick)
    await press(page.getByRole("option", { name: "Studio" }))
    await expect(dialog.getByRole("button", { name: "Studio" })).toBeVisible()
    await reviewShot(page, `new-project-teams-${phone ? "390" : "1280"}`, "light")
    await press(dialog.getByRole("button", { name: "Create project" }))
    await page.waitForURL(`**/app/project/${PROJECT}`, { timeout: 60_000 })
    expect(bodies).toEqual([expect.objectContaining({ project_name: "Acme site", project_team_uuid: STUDIO.team_uuid })])
    await context.close()
  })

  test(`${at}, with no team they may make a project in, it says so in words, with no picker`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const { context, page, dialog } = await newProject(browser, testInfo, { "/team/forNewProject": { msg: "ok", data: [] } })
    await expect(dialog.getByText("There's no team you may make a project in.")).toBeVisible({ timeout: 30_000 })
    await expect(dialog.getByText(/Ask a team's admin/)).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Select team" })).toHaveCount(0)
    // Sam isn't a workspace admin, and only one may make a team.
    await expect(dialog.getByRole("button", { name: "Create a team first" })).toHaveCount(0)
    await dialog.getByLabel("Name").fill("Acme site")
    await expect(dialog.getByRole("button", { name: "Create project" })).toBeDisabled()
    await reviewShot(page, `new-project-no-team-${phone ? "390" : "1280"}`, "light")
    await context.close()
  })

  test(`${at}, teams that didn't load say so, and Try again brings them`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    let failing = true
    const { context, page, dialog } = await newProject(browser, testInfo, {
      "/team/forNewProject": () => (failing ? withStatus(500, { msg: "Couldn't load the teams." }) : { msg: "ok", data: [STUDIO] }),
    })
    const retry = dialog.getByRole("button", { name: /Couldn't load your teams/ })
    await expect(retry).toBeVisible({ timeout: 30_000 })
    await expect(dialog.getByText(/There's no team|don't have one yet/)).toHaveCount(0)
    // Said once, in place: the failed read raises no toast over it.
    await expectNoToast(page, "Couldn't load the teams")
    if (phone) expectTouchSize((await retry.boundingBox())?.height, "Try again")
    await reviewShot(page, `new-project-teams-failed-${phone ? "390" : "1280"}`, "light")
    failing = false
    await press(retry)
    await expect(dialog.getByRole("button", { name: "Studio" })).toBeVisible({ timeout: 30_000 })
    await context.close()
  })
}
