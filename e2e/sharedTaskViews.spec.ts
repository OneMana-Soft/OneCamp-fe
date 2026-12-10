import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { SAM, reviewShot, stubBackend } from "./stubbedApp"

// Shared views, grouping by any field and a project's default view (linear-30,
// 6 Dec 2026). Sam saves what the list shows (grouped by a custom field, then
// by assignee) as a view everyone in the project sees, and stars it: it is in
// the sidebar's Starred, opening the list through it. Ana, a member, finds it
// among the project's views (not hers to delete), and the project's default
// lands when she opens the list; the view she chooses herself wins for her
// until Reset forgets it. On a phone the shared view is in the filter drawer.
// The server's rule (who reads, changes, deletes a view) is the integration
// suite's (tests/integration/task_views_shared_test.go); here it is answered.

const P = "9e0a0000-0000-4000-8000-0000000030a1"
const F = "f1e1d000-0000-4000-8000-0000000030f1"
const NONE = "0001-01-01T00:00:00Z"
const ANA = { user_uuid: "5a7e0000-0000-4000-8000-0000000030a2", user_name: "ana", user_full_name: "Ana Ruiz", user_email_id: "ana@example.com", user_is_admin: false }
const ADMIN = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const MEMBER = { ...ADMIN, role: "member", manage: false, manage_people: false, archive: false, delete_tasks: "own" }
const STAGES = [
  { id: "o-design", label: "Design", color: "violet" },
  { id: "o-build", label: "Build", color: "teal" },
]
const FIELD = { id: F, project_id: P, name: "Stage", type: "select", options: STAGES, on_card: false, position: 1, filter_id: `field:${F}` }

// Eight tasks: Design and Build, each split between Sam and Ana; two with no stage.
const TASKS = Array.from({ length: 8 }, (_, i) => ({
  task_uuid: `7a5c0030-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
  task_name: `Task ${i + 1}`,
  task_status: "todo",
  task_priority: i % 2 ? "high" : "low",
  task_label: "",
  task_due_date: "",
  task_start_date: "",
  task_rank: (i + 1) * 1024,
  task_created_at: "2026-11-01T09:00:00Z",
  task_status_since: "2026-11-01T09:00:00Z",
  task_deleted_at: NONE,
  task_sub_task_count: 0,
  task_comment_count: 0,
  task_assignee: i % 2 ? ANA : SAM,
  task_fields: i < 6 ? { [F]: i < 3 ? "o-design" : "o-build" } : {},
  task_project: { project_uuid: P, project_name: "Q4 launch" },
  task_access: { edit: true, delete: true, comment: true, log_time: true },
}))

type View = { id: string; scope: string; name: string; state: Record<string, unknown>; owner_id: string; visibility: string; is_default: boolean }
type Server = { views: View[]; stars: { resource_uuid: string; title: string; href: string }[]; saved: Record<string, unknown>[]; reads?: number; deleted?: string[] }

const DEFAULT_VIEW: View = {
  id: "v-default",
  scope: `project:${P}`,
  name: "By priority",
  state: { filters: [], sort: [], display: { grouping: "priority" } },
  owner_id: SAM.user_uuid,
  visibility: "project",
  is_default: true,
}

/** What the server says the reader may do with a view: the owner all of it, a member only read it. */
const rightsFor = (v: View, who: typeof SAM) => {
  const own = v.owner_id === who.user_uuid
  return { read: true, change: own, delete: own, make_default: false }
}

async function openList(page: Page, testInfo: TestInfo, server: Server, who: typeof SAM) {
  await page.addInitScript(() => {
    localStorage.setItem("oc_keys_tip_seen", "1")
    // The demo's corner card opens after ninety seconds on a page: turned down already (components/banner/DemoLeadPrompt),
    // as other walks seed it. (It did not take the phone's filter sheet: the bin did, as the filters' form's submit,
    // components/task/savedTaskViews.tsx.)
    localStorage.setItem("onecamp:demo-lead-dismissed", "1")
  })
  const project = { project_uuid: P, project_name: "Q4 launch", project_is_admin: who === SAM ? 1 : 0, project_is_member: 1, project_members: [SAM, ANA], project_access: who === SAM ? ADMIN : MEMBER }
  await stubBackend(page, testInfo, {
    "/user/profile": { msg: "ok", data: who },
    // The list's first page names the project's default view: the list reads its views only then, for ?view=, or for her own last one.
    [`/project/taskList/${P}`]: () => ({ msg: "ok", data: { ...project, project_task_count: TASKS.length, project_tasks: TASKS }, pageCount: 1, default_view: server.views.find((v) => v.is_default)?.id }),
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [FIELD], can_edit: who === SAM } },
    // The project page's other reads, answered empty, so a review shot (SHOTS_DIR) never meets the stub's toast.
    "/notices": { msg: "ok", data: [] },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/forecast`]: { msg: "ok", data: null },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    [`/project/${P}/releases`]: { msg: "ok", data: { releases: [], can_edit: false } },
    // A row the pointer rests on warms its task: answered with that row's own task.
    "/task/info/": (url: URL) => ({ msg: "ok", data: { ...(TASKS.find((t) => url.pathname.endsWith(t.task_uuid)) ?? TASKS[0]), task_project: project } }),
    "/task/views/update": { msg: "ok", data: null },
    "/task/views/delete": (_url: URL, request: Request) => {
      const { id } = request.postDataJSON() as { id: string }
      server.deleted = [...(server.deleted ?? []), id]
      server.views = server.views.filter((v) => v.id !== id)
      return { msg: "ok", data: null }
    },
    "/task/views": (_url: URL, request: Request) => {
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { scope: string; name: string; state: Record<string, unknown>; visibility: string }
        server.saved.push(body)
        const v: View = { id: `v-${server.views.length + 1}`, ...body, owner_id: who.user_uuid, is_default: false }
        server.views.push(v)
        return { msg: "ok", data: { ...v, rights: rightsFor(v, who) } }
      }
      server.reads = (server.reads ?? 0) + 1
      return { msg: "ok", data: server.views.map((v) => ({ ...v, rights: rightsFor(v, who) })), save: { personal: true, project: true }, make_default: who === SAM }
    },
    "/places": (url: URL, request: Request) => {
      if (request.method() === "POST") {
        const body = request.postDataJSON() as { resource_uuid: string }
        const v = server.views.find((x) => x.id === body.resource_uuid)
        const star = { resource_uuid: body.resource_uuid, title: v?.name ?? "", href: `/app/project/${P}?view=${body.resource_uuid}` }
        server.stars.push(star)
        return { msg: "ok", data: { kind: "star", resource_kind: "task_view", position: "", ...star } }
      }
      if (request.method() === "DELETE") server.stars = server.stars.filter((s) => s.resource_uuid !== url.searchParams.get("resource_uuid"))
      return { msg: "ok", data: { places: server.stars.map((s) => ({ kind: "star", resource_kind: "task_view", position: "", ...s })) } }
    },
    // The sidebar's own read carries the stars beside the profile (useHydrateUserSidebar).
    "/user/sidebarNav": () => ({ msg: "ok", data: {}, starred: server.stars.map((s) => ({ kind: "star", resource_kind: "task_view", position: "", ...s })) }),
    "/entities": { msg: "ok", data: [{ kind: "project", id: P, access: "view", data: { project_name: "Q4 launch" }, topic: `project/${P}` }] },
  })
  await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText("Task 1", { exact: true }).first()).toBeVisible({ timeout: 60_000 })
}

/** The list's groups, by the names their headers carry, in order. */
const groupNames = (page: Page) => page.locator("[data-grouped-list] section[data-group]").evaluateAll((s) => s.map((x) => x.getAttribute("aria-label")))

async function display(page: Page) {
  await page.getByRole("button", { name: "Display", exact: true }).click()
  await expect(page.getByRole("combobox", { name: "Grouping", exact: true })).toBeVisible()
}

async function choose(page: Page, select: string, option: string) {
  await page.getByRole("combobox", { name: select, exact: true }).click()
  await page.getByRole("option", { name: option, exact: true }).click()
}

for (const theme of ["light", "dark"] as const) {
  test.describe(`shared task views at 1280, ${theme}`, () => {
    test.use({ viewport: { width: 1280, height: 900 }, colorScheme: theme })

    test("Sam groups by a custom field, sub-groups by assignee, saves it for the project and stars it into the sidebar", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const server: Server = { views: [], stars: [], saved: [] }
      await openList(page, testInfo, server, SAM)
      // A plain open (no default, no view asked for or opened before) never reads the views; Display does.
      expect(server.reads ?? 0).toBe(0)
      await display(page)
      await choose(page, "Grouping", "Stage")
      // In the field's own order, the tasks with none last.
      await expect.poll(() => groupNames(page)).toEqual(["Design", "Build", "No Stage"])
      await choose(page, "Sub-grouping", "Assignee")
      // Each stage split by who has the work, under its stage's header.
      await expect.poll(async () => (await groupNames(page)).length).toBeGreaterThan(3)
      await expect(page.locator("[data-grouped-list] [data-group-header]").filter({ hasText: "Design" }).first()).toBeVisible()
      // A sub-group by assignee is named by the person's display name ("ana": lib/personName displayNameOf).
      // Its count follows the name with no space between ("ana1"), so no word boundary after it.
      await expect(page.locator("[data-grouped-list] [data-group-header]").filter({ hasText: /\bana(?![a-z])/i }).first()).toBeVisible()
      await page.getByRole("button", { name: "Save as view…" }).click()
      await page.getByRole("textbox", { name: "View name" }).fill("Stage by person")
      await choose(page, "Who sees it", "Everyone in the project")
      await page.getByRole("button", { name: "Save", exact: true }).click()
      await expect.poll(() => server.saved.length).toBe(1)
      expect(server.saved[0]).toMatchObject({ scope: `project:${P}`, name: "Stage by person", visibility: "project", state: { display: { grouping: `field:${F}`, subGrouping: "assignee" } } })
      // The view's own menu: a star puts it in the sidebar, opening the list through it.
      await page.getByRole("button", { name: "Stage by person: more" }).click()
      await page.getByRole("menuitem", { name: "Star in the sidebar" }).click()
      await expect.poll(() => server.stars.map((s) => s.resource_uuid)).toEqual(["v-1"])
      await page.keyboard.press("Escape")
      const starred = page.getByRole("complementary", { name: "Sidebar" }).getByRole("region", { name: "Starred" })
      await expect(starred.getByRole("link", { name: "Stage by person" })).toHaveAttribute("href", `/app/project/${P}?view=v-1`)
      await reviewShot(page, "views-saved", theme)
    })

    // UX review A20: Display's Delete view took a shared view from everyone at one click.
    test("Sam's Delete view asks who loses the view, and deletes it only on yes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const server: Server = { views: [DEFAULT_VIEW], stars: [], saved: [] }
      await openList(page, testInfo, server, SAM)
      const more = page.getByRole("button", { name: "By priority: more" })
      // Display stays open under its ask (DR-4 / CR-893, 9 Dec: it closed as the confirm took the focus, and Cancel
      // landed on the bare list): the ask is about a row in it, and either answer comes back to it.
      const menu = page.locator("[data-display-menu]")
      const remove = async () => {
        await more.click()
        await page.getByRole("menuitem", { name: "Delete view" }).click()
      }
      await display(page)
      await remove()
      const ask = page.getByRole("alertdialog", { name: "Delete the view “By priority”?" })
      await expect(ask).toContainText("Everyone in the project loses it, and the project's list stops opening on it.")
      await expect(menu).toBeVisible()
      await reviewShot(page, "views-delete-ask", theme)
      await ask.getByRole("button", { name: "Cancel" }).click()
      await expect(ask).toHaveCount(0)
      await expect(menu).toBeVisible()
      await expect(more).toBeVisible()
      expect(server.deleted ?? []).toEqual([])
      await remove()
      await ask.getByRole("button", { name: "Delete view" }).click()
      await expect.poll(() => server.deleted).toEqual(["v-default"])
      await expect(menu).toBeVisible()
    })

    test("Ana, a member: the project's default lands, the shared view is listed (not hers to delete), her own choice wins until Reset", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const shared: View = { ...DEFAULT_VIEW, id: "v-stage", name: "Stage by person", is_default: false, state: { filters: [], sort: [], display: { grouping: `field:${F}` } } }
      const server: Server = { views: [DEFAULT_VIEW, shared], stars: [], saved: [] }
      await openList(page, testInfo, server, ANA)
      // The project's default: grouped by priority as it opens.
      await expect.poll(() => groupNames(page)).toEqual(["High", "Low"])
      await display(page)
      const row = page.getByRole("listitem").filter({ hasText: "By priority" })
      await expect(row.getByText("Default", { exact: true })).toBeVisible()
      // Sam's view, shared with the project: hers to use, not to delete.
      await page.getByRole("button", { name: "Stage by person: more" }).click()
      await expect(page.getByRole("menuitem", { name: "Star in the sidebar" })).toBeVisible()
      await expect(page.getByRole("menuitem", { name: "Delete view" })).toHaveCount(0)
      await page.keyboard.press("Escape")
      // The row's first button applies the view (its name carries the glyph's "Everyone in the project").
      await page.getByRole("listitem").filter({ hasText: "Stage by person" }).getByRole("button").first().click()
      await expect.poll(() => groupNames(page)).toEqual(["Design", "Build", "No Stage"])
      await reviewShot(page, "views-member", theme)
      // Her own last view wins for her as the list opens again.
      await page.reload({ waitUntil: "domcontentloaded" })
      await expect.poll(() => groupNames(page), { timeout: 60_000 }).toEqual(["Design", "Build", "No Stage"])
      // Reset forgets it: the project's default applies again.
      await display(page)
      await page.getByRole("button", { name: "Reset", exact: true }).click()
      // The list's display keeps the view last opened (hooks/useListDisplay); Reset clears it.
      await expect.poll(() => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "{}").view ?? null, `oc_list_display:project:${P}`)).toBeNull()
      await page.reload({ waitUntil: "domcontentloaded" })
      await expect.poll(() => groupNames(page), { timeout: 60_000 }).toEqual(["High", "Low"])
    })
  })

  test.describe(`shared task views on a phone, ${theme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: theme })

    // UX review A19 and A20: in the filter drawer a view picked over a tick not applied dropped it, and the bin
    // deleted a view, shared or not, at one tap. Each asks now, over the drawer, which stays open.
    test("Sam's view picked over a tick not applied asks first; the bin asks before it deletes", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const server: Server = { views: [DEFAULT_VIEW], stars: [], saved: [] }
      await openList(page, testInfo, server, SAM)
      await page.getByRole("button", { name: "Filter tasks" }).tap()
      const drawer = page.getByRole("dialog")
      await drawer.getByText("Priority", { exact: true }).tap()
      await drawer.getByRole("checkbox", { name: "High" }).tap()
      await drawer.getByText("Views", { exact: true }).tap()
      await page.getByRole("list", { name: "Saved views" }).getByRole("button", { name: "By priority", exact: true }).tap()
      const use = page.getByRole("alertdialog", { name: "Use this view instead?" })
      await expect(use).toContainText("The filters and sort you picked here and haven't applied are dropped.")
      await reviewShot(page, "views-phone-use-ask", theme)
      await use.getByRole("button", { name: "Keep my picks" }).tap()
      await expect(use).toHaveCount(0)
      await expect(drawer.getByText("Sort and filter")).toBeVisible()
      await page.getByRole("button", { name: "Delete view By priority" }).tap()
      const ask = page.getByRole("alertdialog", { name: "Delete the view “By priority”?" })
      await expect(ask).toContainText("Everyone in the project loses it")
      await reviewShot(page, "views-phone-delete-ask", theme)
      await ask.getByRole("button", { name: "Cancel" }).tap()
      await expect(ask).toHaveCount(0)
      expect(server.deleted ?? []).toEqual([])
      await page.getByRole("button", { name: "Delete view By priority" }).tap()
      await ask.getByRole("button", { name: "Delete view" }).tap()
      await expect.poll(() => server.deleted).toEqual(["v-default"])
      await expect(drawer.getByText("Sort and filter")).toBeVisible()
      // The tick not applied is still there: the bin is no submit of the filters' form, which applied it and closed the sheet.
      await drawer.getByText("Priority", { exact: true }).tap()
      await expect(drawer.getByRole("checkbox", { name: "High" })).toBeChecked()
    })

    test("Ana finds Sam's shared view in the filter drawer, without a delete of hers", async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const server: Server = { views: [DEFAULT_VIEW], stars: [], saved: [] }
      await openList(page, testInfo, server, ANA)
      await page.getByRole("button", { name: "Filter tasks" }).tap()
      // The drawer opens on Sort: its Views tab lists the saved views.
      await page.getByRole("dialog").getByText("Views", { exact: true }).tap()
      const views = page.getByRole("list", { name: "Saved views" })
      await expect(views.getByRole("button", { name: "By priority", exact: true })).toBeVisible()
      await expect(page.getByRole("button", { name: "Delete view By priority" })).toHaveCount(0)
      await reviewShot(page, "views-phone", theme)
    })
  })
}
