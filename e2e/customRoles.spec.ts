import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { SAM, reviewShot, stubBackend, withStatus } from "./stubbedApp"
import { takesAFinger } from "./menuReach"
import { SCHEMES, SCREENS, press, screenUse, type Screen } from "./screens"

/**
 * The workspace's own project roles (jira-14): a workspace admin makes one in
 * Settings › Permissions (a sheet on a phone, its actions pinned in view) and
 * removes one once asked; a project's admin gives one to someone from the
 * project's members, the roles read only when the picker opens; and a
 * status's rule is kept to roles, the workspace's own among them, worded by
 * their names. On a computer and on a phone by touch, light and dark.
 */
const ADMIN = { ...SAM, user_is_admin: true }
const P = "4b1e7a2c-0d3f-4e5a-8b6c-7d8e9f0a1b2c"
const BEN = { user_uuid: "5b1e7a2c-0d3f-4e5a-8b6c-7d8e9f0a1b01", user_name: "Ben Ortiz", user_full_name: "Ben Ortiz", user_project_role: "member" }
const IVY = { user_uuid: "5b1e7a2c-0d3f-4e5a-8b6c-7d8e9f0a1b02", user_name: "Ivy Park", user_full_name: "Ivy Park", user_project_role: "viewer" }
const access = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = {
  project_uuid: P,
  project_name: "Q4 launch",
  project_is_admin: 1,
  project_is_member: 1,
  project_created_by: { ...SAM },
  project_members: [{ ...SAM, user_is_admin: true, user_project_role: "admin" }, BEN, IVY],
  project_access: access,
}

type Role = { id: string; name: string; adds: string[] }

/** The workspace's roles as the server keeps them, and every write and read of them. */
function workspaceRoles(start: Role[]) {
  const roles = [...start]
  const writes: Array<{ method: string; path: string; body: unknown }> = []
  let reads = 0
  let next = 1
  const list = () => {
    reads++
    return { msg: "ok", data: { roles, capabilities: [], most: 30 } }
  }
  const admin = (url: URL, request: Request) => {
    const path = url.pathname.slice(url.pathname.indexOf("/admin/workRoles"))
    const body = request.postDataJSON?.() ?? null
    writes.push({ method: request.method(), path, body })
    const id = path.split("/")[3]
    if (!id) {
      const role = { id: `r-new-${next++}`, ...(body as Omit<Role, "id">) }
      roles.push(role)
      return { msg: "Role made.", data: role }
    }
    const at = roles.findIndex((r) => r.id === id)
    if (at < 0) return withStatus(404, { msg: "that role was removed" })
    if (path.endsWith("/delete")) {
      roles.splice(at, 1)
      return { msg: "Role removed." }
    }
    roles[at] = { id, ...(body as Omit<Role, "id">) }
    return { msg: "Role saved.", data: roles[at] }
  }
  return { list, admin, writes, reads: () => reads }
}

/** A footer's action is whole in the window once the sheet has settled: never under the fold. */
async function inView(page: Page, name: string) {
  const vp = page.viewportSize()!
  const button = page.getByRole("button", { name, exact: true }).last()
  await expect
    .poll(async () => {
      const box = await button.boundingBox()
      return box ? box.y + box.height : Infinity
    }, { timeout: 10_000 })
    .toBeLessThanOrEqual(vp.height + 0.5)
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

async function openProject(page: Page, testInfo: TestInfo, ws: ReturnType<typeof workspaceRoles>, extra: Record<string, unknown> = {}) {
  await stubBackend(page, testInfo, {
    "/user/profile": { msg: "ok", data: ADMIN },
    "/workRoles": ws.list,
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: 0, project_tasks: [] }, pageCount: 1 },
    [`/project/taskListForKanban/${P}`]: {
      msg: "ok",
      data: { ...project, project_tasks_backlog: [], project_tasks_todo: [], project_tasks_in_progress: [], project_tasks_in_review: [], project_tasks_done: [], project_tasks_canceled: [] },
    },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/memberWithAdminFlag/${P}`]: { msg: "ok", data: project },
    "/user/usersListWhoDontBelongToTheProjectButBelongToTheTeam": { msg: "ok", data: [] },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    "/notices": { msg: "ok", data: { notices: [] } },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    ...extra,
  })
}

const QA: Role = { id: "r-qa", name: "QA", adds: ["comment", "set_status"] }
const REPORTER: Role = { id: "r-rep", name: "Reporter", adds: ["create_tasks"] }

for (const scheme of SCHEMES) {
  for (const screen of SCREENS) {
    test.describe(`custom project roles, ${screen.name}, ${scheme}`, () => {
      test.use(screenUse(screen as Screen, scheme))
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((t) => {
          localStorage.setItem("ui-theme", t)
          localStorage.setItem("oc_keys_tip_seen", "1")
        }, scheme)
      })

      test("an admin makes a role from what it adds, and removes one once asked", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const ws = workspaceRoles([REPORTER])
        // The Projects card's own read (its policies) answered, so the shots show no failed load beside the roles.
        await stubBackend(page, testInfo, { "/user/profile": { msg: "ok", data: ADMIN }, "/workRoles": ws.list, "/admin/workRoles": ws.admin, "/admin/policies": { msg: "ok", data: [] } })
        await page.goto("/app/admin?tab=permissions", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const section = page.locator("#permissions-project-roles")
        const roles = section.getByRole("list", { name: "Project roles" })
        await expect(roles.getByRole("listitem", { name: "Reporter" })).toBeVisible({ timeout: 60_000 })
        await expect(roles.getByRole("listitem", { name: "Reporter" }).getByRole("listitem")).toHaveText(["Add tasks"])

        const make = section.getByRole("button", { name: "Make a role" })
        await make.scrollIntoViewIfNeeded()
        if (screen.hasTouch) expect(await takesAFinger(make)).toBe(true)
        await press(screen, make)
        const dialog = page.getByRole("dialog", { name: "Make a role" })
        await expect(dialog).toBeVisible()
        await dialog.getByLabel("Name").fill("QA")
        for (const c of ["Comment", "Status", "Log time"]) await press(screen, dialog.getByRole("button", { name: c, exact: true }))
        await expect(dialog.getByText("Reads, and: comment, status, log time.")).toBeVisible()
        await inView(page, "Make the role")
        await noSideScroll(page)
        await reviewShot(page, "custom-roles-make", scheme)
        await press(screen, page.getByRole("button", { name: "Make the role", exact: true }))
        await expect(dialog).toHaveCount(0)
        await expect(roles.getByRole("listitem", { name: "QA" }).getByRole("listitem")).toHaveText(["Comment", "Status", "Log time"])
        expect(ws.writes.at(-1)).toEqual({ method: "POST", path: "/admin/workRoles", body: { name: "QA", adds: ["comment", "set_status", "log_time"] } })
        await reviewShot(page, "custom-roles-list", scheme)

        // Removing one asks first, and says where its holders fall.
        await press(screen, roles.getByRole("button", { name: "Remove Reporter" }))
        const ask = page.getByRole("alertdialog").or(page.getByRole("dialog", { name: "Remove the Reporter role?" }))
        await expect(ask.getByText(/falls back to Viewer/)).toBeVisible()
        await press(screen, ask.getByRole("button", { name: "Remove role" }))
        await expect(roles.getByRole("listitem", { name: "Reporter" })).toHaveCount(0)
        expect(ws.writes.at(-1)).toMatchObject({ method: "POST", path: "/admin/workRoles/r-rep/delete" })
      })

      test("a project's admin gives someone a workspace role from its members, read only when the picker opens", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const ws = workspaceRoles([QA, REPORTER])
        const given: unknown[] = []
        await openProject(page, testInfo, ws, {
          [`/project/${P}/members/`]: (_url: URL, request: Request) => {
            given.push(request.postDataJSON())
            return { msg: "ok", data: { user_uuid: BEN.user_uuid, role: "commenter", custom_role_id: QA.id, custom_role_name: QA.name } }
          },
        })
        await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const actions = page.getByRole("button", { name: "Project actions" }).first()
        await expect(actions).toBeVisible({ timeout: 60_000 })
        await press(screen, actions)
        await press(screen, page.getByRole("menuitem", { name: "Project members" }).or(page.getByRole("button", { name: "Project members" })).first())
        const ben = page.getByRole("button", { name: "Ben Ortiz's role: Member" })
        await expect(ben).toBeVisible({ timeout: 30_000 })
        // The members list came without the workspace's roles.
        expect(ws.reads()).toBe(0)
        await press(screen, ben)
        const qa = page.getByRole("menuitemradio", { name: /^QA/ })
        await expect(qa).toBeVisible()
        expect(ws.reads()).toBe(1)
        await expect(qa).toContainText("Reads, and: comment, status")
        // A menu row is no button (takesAFinger reads buttons): on a phone the sheet's row is a finger's height.
        if (screen.hasTouch) expect((await qa.boundingBox())!.height, "the role's row is a finger's reach").toBeGreaterThanOrEqual(44)
        await reviewShot(page, "custom-roles-picker", scheme)
        await press(screen, qa)
        await expect(page.getByRole("button", { name: "Ben Ortiz's role: QA" })).toBeVisible()
        expect(given).toEqual([{ role: "custom:r-qa" }])
        await noSideScroll(page)
      })

      test("a status kept to roles names the workspace's own and is worded by their names", async ({ page }, testInfo) => {
        test.setTimeout(180_000)
        const ws = workspaceRoles([QA])
        let saved: Array<Record<string, unknown>> = []
        await openProject(page, testInfo, ws, {
          [`/project/${P}/rules/runs`]: { msg: "ok", data: [] },
          [`/project/${P}/rules`]: { msg: "ok", data: { rules: [], can_manage: true, templates: [], max: 50, agents: false } },
          [`/project/${P}/forms`]: { msg: "ok", data: { forms: [], can_edit: true } },
          [`/project/${P}/statusRules`]: (_url: URL, request: Request) => {
            if (request.method() !== "POST") return { msg: "ok", data: { rules: saved, can_manage: true, max: 40 } }
            const input = request.postDataJSON() as { status: string }
            const rule = { ...input, project_id: P, updated_by: SAM.user_uuid, updated_at: new Date().toISOString() }
            saved = [...saved.filter((r) => r.status !== input.status), rule]
            return { msg: "ok", data: rule }
          },
        })
        await page.goto(`/app/project/${P}?tab=kanban&tool=rules`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await expect(page.locator("[data-project-rules]")).toBeVisible({ timeout: 60_000 })
        await press(screen, page.getByRole("radio", { name: /Statuses/ }))
        const done = page.locator("[data-status-rule='done']")
        await press(screen, done.getByRole("button", { name: /Add a rule/ }))
        const editor = done.locator("[data-status-rule-editor]")
        expect(ws.reads()).toBe(0)
        await press(screen, editor.getByRole("radio", { name: "Roles" }))
        const chips = editor.getByRole("group", { name: "Roles" })
        await expect(chips.getByRole("button")).toHaveText(["Members", "Commenters", "Viewers", "QA"])
        await press(screen, chips.getByRole("button", { name: "QA" }))
        await press(screen, chips.getByRole("button", { name: "Members" }))
        await noSideScroll(page)
        await reviewShot(page, "custom-roles-status-rule", scheme)
        await press(screen, editor.getByRole("button", { name: "Save" }))
        await expect(done.getByText("Admins and QA, Members")).toBeVisible()
        expect(saved[0]).toMatchObject({ status: "done", who: "roles", roles: ["r-qa", "member"] })
      })
    })
  }
}
