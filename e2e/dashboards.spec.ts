import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { SAM, SHOT_THEMES, reviewShot, stubBackend, withStatus } from "./stubbedApp"

// Dashboards (B9-b3: jira-08, asana-08, linear-32), on a production build.
// Yours opens with its widgets worked out (a number, a weekly chart and a
// breakdown) laid side by side on a computer and in one column, in the same
// order, on a phone; its keeper adds a widget, which goes in the next free
// place; a reader it is only shared with sees no way to change it, only each
// chart's CSV (B9-b4). With
// SHOTS_DIR set, each is saved for review, light and dark.

const P = "9e0a0000-0000-4000-8000-0000000000b9"
const D = "d0a50000-0000-4000-8000-0000000000b3"
const dashboard = { id: D, scope: "mine", name: "Weekly review", shared: false, created_by: SAM.user_uuid, created_at: "2026-11-02T09:00:00Z", updated_at: "2026-11-02T09:00:00Z" }
const widgets = [
  { id: "a0000000-0000-4000-8000-000000000001", kind: "metric", title: "", query: { measure: "open", weeks: 12 }, x: 0, y: 0, w: 3, h: 2 },
  { id: "a0000000-0000-4000-8000-000000000002", kind: "throughput", title: "", query: { weeks: 4 }, x: 3, y: 0, w: 6, h: 4 },
  { id: "a0000000-0000-4000-8000-000000000003", kind: "breakdown", title: "", query: { by: "project", weeks: 12 }, x: 0, y: 4, w: 6, h: 4 },
]
const counts = { to_do: 4, in_progress: 2, in_review: 1, overdue: 2, done: 5 }
const data = [
  { id: widgets[0].id, kind: "metric", data: { measure: "open", value: 7 } },
  { id: widgets[1].id, kind: "throughput", data: { weeks: ["2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02"], done: [1, 2, 0, 2], added: [3, 1, 1, 0] } },
  { id: widgets[2].id, kind: "breakdown", data: { by: "project", rows: [{ project_uuid: P, project_name: "Spring fair", ...counts }] } },
]

/** The dashboard answered, kept by the reader or only shared with them; every widget added is kept. */
async function open(page: Page, testInfo: TestInfo, theme: "light" | "dark", keeps: boolean) {
  const added: unknown[] = []
  await visit(page, testInfo, theme, {
    [`/project/dashboards/${D}/data`]: { msg: "ok", data: { widgets: data } },
    [`/project/dashboards/${D}/widgets`]: (_: URL, request: { postDataJSON(): unknown }) => {
      const body = request.postDataJSON() as Record<string, unknown>
      added.push(body)
      return { msg: "ok", data: { ...body, id: "a0000000-0000-4000-8000-000000000009" } }
    },
    [`/project/dashboards/${D}`]: { msg: "ok", data: { dashboard: keeps ? dashboard : { ...dashboard, scope: "workspace", shared: true }, widgets, can_keep: keeps } },
    "/project/dashboards": { msg: "ok", data: keeps ? { mine: [dashboard], workspace: [], can_keep_workspace: false } : { mine: [], workspace: [{ ...dashboard, scope: "workspace", shared: true }], can_keep_workspace: false } },
  })
  const number = page.locator(`[data-widget-id="${widgets[0].id}"]`)
  await expect(number).toContainText("7", { timeout: 60_000 })
  await expect(page.locator(`[data-widget-id="${widgets[1].id}"] svg`).first()).toBeVisible()
  await expect(page.locator(`[data-widget-id="${widgets[2].id}"]`).getByRole("row", { name: /Spring fair/ })).toBeVisible()
  return added
}

/**
 * V-1062: a breakdown by SLA, added from the dialog. The server answers it as the Insights report slices work (its
 * states named as business/SLA names them, the work with none keyed ""), or with no slices at all, written as null,
 * where no project the reader reads keeps SLA state.
 */
const NEW = "a0000000-0000-4000-8000-000000000009"
const flat = { n: 0, p25: 0, p50: 0, p85: 0, p95: 0 }
// Each SLA slice carries its urgency rank, as business/Project/insights.go sends it (1 first).
const slaSlice = (key: string, name: string, open: number, done: number, rank: number) => ({ by: "sla", key, name, rank, open, done, overdue: 0, cycle: flat, lead: flat, age: flat })
const SLA_SLICES = [slaSlice("met", "Met", 0, 6, 4), slaSlice("breached", "Breached", 3, 0, 1), slaSlice("", "", 1, 2, 6), slaSlice("at_risk", "At risk", 2, 0, 2), slaSlice("on_track", "On track", 4, 0, 3)]
async function withSla(page: Page, testInfo: TestInfo, theme: string, slices: unknown[] | null) {
  const added: Record<string, unknown>[] = []
  await visit(page, testInfo, theme, {
    [`/project/dashboards/${D}/data`]: () => ({ msg: "ok", data: { widgets: [...data, ...added.map(() => ({ id: NEW, kind: "breakdown", data: { by: "sla", measure: "count", slices } }))] } }),
    [`/project/dashboards/${D}/widgets`]: (_: URL, request: { postDataJSON(): unknown }) => {
      const body = request.postDataJSON() as Record<string, unknown>
      added.push(body)
      return { msg: "ok", data: { ...body, id: NEW } }
    },
    [`/project/dashboards/${D}`]: () => ({ msg: "ok", data: { dashboard, widgets: [...widgets, ...added.map((b) => ({ ...b, id: NEW }))], can_keep: true } }),
    "/project/dashboards": listOf([dashboard]),
  })
  await expect(page.locator(`[data-widget-id="${widgets[0].id}"]`)).toContainText("7", { timeout: 60_000 })
  return added
}

const box = async (page: Page, i: number) => (await page.locator(`[data-widget-id="${widgets[i].id}"]`).boundingBox())!

const listOf = (mine: unknown[]) => ({ msg: "ok", data: { mine, workspace: [], can_keep_workspace: false } })

/** The keeper's dashboard and its figures (an answer, or a function of the request for one that changes or comes late). */
const one = (d: typeof dashboard, w: unknown[], figures: unknown) => ({
  [`/project/dashboards/${D}/data`]: typeof figures === "function" ? figures : { msg: "ok", data: figures },
  [`/project/dashboards/${D}`]: { msg: "ok", data: { dashboard: d, widgets: w, can_keep: true } },
})

/** An answer held until the test lets it go: the page shows itself loading meanwhile. */
function held() {
  let go = () => {}
  const gone = new Promise<void>((resolve) => (go = resolve))
  return { gone, go }
}

/** The page with the shell's reads answered and these. */
async function visit(page: Page, testInfo: TestInfo, theme: string, answers: Record<string, unknown>) {
  await page.addInitScript((t) => {
    localStorage.setItem("ui-theme", t)
    localStorage.setItem("oc_keys_tip_seen", "1")
  }, theme)
  await stubBackend(page, testInfo, {
    "/project/overview": { msg: "ok", data: { projects: [{ project_uuid: P, project_name: "Spring fair", is_admin: 1, open: 7, done: 5, overdue: 2, due_soon: 0 }] } },
    "/goal/list": { msg: "ok", data: { goals: [] } },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: [] },
    ...answers,
  })
  await page.goto("/app/project/dashboards", { waitUntil: "domcontentloaded", timeout: 120_000 })
}

for (const theme of SHOT_THEMES) {
  test.describe(`dashboards at 1280 (${theme})`, () => {
    test.use({ viewport: { width: 1280, height: 860 }, colorScheme: theme })

    test("yours lays its widgets on the grid, and a widget added takes the next free place", async ({ page }, testInfo) => {
      const added = await open(page, testInfo, theme, true)
      const [n, t, b] = [await box(page, 0), await box(page, 1), await box(page, 2)]
      expect(t.x).toBeGreaterThan(n.x + n.width - 1)
      expect(Math.abs(t.y - n.y)).toBeLessThan(2)
      expect(b.y).toBeGreaterThan(t.y + t.height - 1)
      await expect(page.getByText("Only you")).toBeVisible()
      await reviewShot(page, "dashboard-1280", theme)
      await page.getByRole("button", { name: "Add widget" }).first().click()
      const dialog = page.getByRole("dialog", { name: "Add a widget" })
      await dialog.getByRole("combobox", { name: "Number" }).click()
      await page.getByRole("option", { name: "Overdue" }).click()
      await dialog.getByRole("button", { name: "Add widget" }).click()
      await expect.poll(() => added.length).toBe(1)
      expect(added[0]).toMatchObject({ kind: "metric", title: "", query: { measure: "overdue", weeks: 12 }, x: 6, y: 4, w: 3, h: 2 })
      await expect(dialog).toHaveCount(0)
    })

    test("a reader it is shared with reads it and can't change it", async ({ page }, testInfo) => {
      await open(page, testInfo, theme, false)
      await expect(page.getByText("Everyone in the workspace")).toBeVisible()
      await expect(page.getByRole("button", { name: "Add widget" })).toHaveCount(0)
      // B9-b4 (linear-32): each chart's menu offers its CSV to readers too, and nothing that changes it.
      await expect(page.getByRole("button", { name: /: more$/ })).toHaveCount(2)
      await page.getByRole("button", { name: "Done and added: more" }).click()
      await expect(page.getByRole("menuitem", { name: "Download CSV" })).toBeVisible()
      await expect(page.getByRole("menuitem", { name: /Edit|Remove|Move/ })).toHaveCount(0)
      await page.keyboard.press("Escape")
      await expect(page.getByRole("button", { name: "New dashboard" })).toHaveCount(1)
    })
  })

  test.describe(`dashboards at 390 with touch (${theme})`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme })

    test("yours is one column in the same order, and a widget is added from the sheet", async ({ page }, testInfo) => {
      const added = await open(page, testInfo, theme, true)
      const [n, t, b] = [await box(page, 0), await box(page, 1), await box(page, 2)]
      expect(t.y).toBeGreaterThan(n.y + n.height - 1)
      expect(b.y).toBeGreaterThan(t.y + t.height - 1)
      expect(n.width).toBeGreaterThan(300)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
      // DB-114 F1: the phone bar offers no project's Connected or Filter tasks on this page of the projects' own.
      await expect(page.locator("[data-phone-bar]").getByRole("button", { name: "Filter tasks" })).toHaveCount(0)
      await reviewShot(page, "dashboard-390", theme)
      await page.getByRole("button", { name: "Add widget" }).first().tap()
      const sheet = page.getByRole("dialog", { name: "Add a widget" })
      await expect(sheet.getByRole("button", { name: "Add widget" })).toBeInViewport()
      await reviewShot(page, "dashboard-add-sheet", theme)
      await sheet.getByRole("button", { name: "Add widget" }).tap()
      await expect.poll(() => added.length).toBe(1)
      expect(added[0]).toMatchObject({ kind: "metric", query: { measure: "open", weeks: 12 }, x: 6, y: 4, w: 3, h: 2 })
    })

    test("a reader on a phone reads it with no way to add, arrange or remove", async ({ page }, testInfo) => {
      await open(page, testInfo, theme, false)
      await expect(page.getByRole("button", { name: "Add widget" })).toHaveCount(0)
      // Only the charts' CSV (B9-b4).
      await expect(page.getByRole("button", { name: /: more$/ })).toHaveCount(2)
      await expect(page.getByRole("button", { name: "Rename and share" })).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Delete dashboard" })).toHaveCount(0)
      await reviewShot(page, "dashboard-reader", theme)
    })
  })

  // The page's other states (DB-114's GAPS, B9-b3): empty, error, loading and
  // the keyboard's focus, at both widths, each with the page's own words.
  for (const phone of [false, true]) {
    test.describe(`dashboards' states at ${phone ? "390 with touch" : "1280"} (${theme})`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 860 }, colorScheme: theme })

      test("no dashboard yet offers New dashboard", async ({ page }, testInfo) => {
        await visit(page, testInfo, theme, { "/project/dashboards": listOf([]) })
        await expect(page.getByText("No dashboards yet")).toBeVisible({ timeout: 60_000 })
        await expect(page.getByRole("button", { name: "New dashboard" }).first()).toBeVisible()
        await reviewShot(page, "state-empty-list", theme)
      })

      test("an empty dashboard asks its keeper for a widget", async ({ page }, testInfo) => {
        await visit(page, testInfo, theme, { ...one(dashboard, [], { widgets: [] }), "/project/dashboards": listOf([dashboard]) })
        await expect(page.getByText("Nothing on this dashboard yet")).toBeVisible({ timeout: 60_000 })
        await expect(page.getByRole("button", { name: "Add widget" })).toHaveCount(2)
        await reviewShot(page, "state-empty-dashboard", theme)
      })

      test("a list that can't be read offers Try again, which reads it again", async ({ page }, testInfo) => {
        let reads = 0
        await visit(page, testInfo, theme, { ...one(dashboard, widgets, { widgets: data }), "/project/dashboards": () => (++reads === 1 ? withStatus(503, { msg: "unavailable" }) : listOf([dashboard])) })
        const again = page.getByRole("button", { name: "Try again" })
        await expect(again).toBeVisible({ timeout: 60_000 })
        await reviewShot(page, "state-error-list", theme)
        await again.click()
        await expect(page.locator(`[data-widget-id="${widgets[0].id}"]`)).toContainText("7", { timeout: 60_000 })
      })

      test("a dashboard that can't be read offers Try again", async ({ page }, testInfo) => {
        await visit(page, testInfo, theme, { [`/project/dashboards/${D}`]: withStatus(503, { msg: "unavailable" }), "/project/dashboards": listOf([dashboard]) })
        await expect(page.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 60_000 })
        await reviewShot(page, "state-error-dashboard", theme)
      })

      test("a widget the server couldn't work out says why, and figures that didn't come say so", async ({ page }, testInfo) => {
        let fail = false
        const why = "This widget reads a project you can't see."
        await visit(page, testInfo, theme, {
          ...one(dashboard, widgets, () => (fail ? withStatus(503, { msg: "unavailable" }) : { msg: "ok", data: { widgets: [data[0], { id: widgets[1].id, kind: "throughput", error: why }, data[2]] } })),
          "/project/dashboards": listOf([dashboard]),
        })
        await expect(page.locator(`[data-widget-id="${widgets[1].id}"]`).getByRole("status")).toHaveText(why, { timeout: 60_000 })
        await expect(page.locator(`[data-widget-id="${widgets[0].id}"]`)).toContainText("7")
        await reviewShot(page, "state-error-widget", theme)
        fail = true
        await page.reload({ waitUntil: "domcontentloaded" })
        await expect(page.getByText("This widget couldn't load just now.")).toHaveCount(3, { timeout: 60_000 })
        await reviewShot(page, "state-error-figures", theme)
      })

      test("the list, then the widgets' figures, show where they will be while they come", async ({ page }, testInfo) => {
        const list = held()
        const figures = held()
        await visit(page, testInfo, theme, {
          ...one(dashboard, widgets, async () => {
            await figures.gone
            return { msg: "ok", data: { widgets: data } }
          }),
          "/project/dashboards": async () => {
            await list.gone
            return listOf([dashboard])
          },
        })
        await expect(page.locator('div.grid[aria-busy="true"]')).toBeVisible({ timeout: 60_000 })
        await expect(page.locator("[data-dashboard]")).toHaveCount(0)
        await reviewShot(page, "state-loading-list", theme)
        list.go()
        await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("aria-busy", "true", { timeout: 60_000 })
        await reviewShot(page, "state-loading-figures", theme)
        figures.go()
        await expect(page.locator(`[data-widget-id="${widgets[0].id}"]`)).toContainText("7", { timeout: 60_000 })
        await expect(page.locator("[data-dashboard-grid]")).not.toHaveAttribute("aria-busy")
      })

      // V-1320: the app's one chart (SvgChart) is a chunk of its own, outside the page's first load, asked for as the page
      // opens: it comes beside the figures, never after them, so the weekly chart is drawn the moment they land, with no
      // room of its own drawn first.
      test("a chart's code comes as one chunk beside the figures, not in the first load, and no chart waits for it", async ({ page }, testInfo) => {
        const figures = held()
        const chartCode: string[] = []
        page.on("response", async (r) => {
          if (!/\/_next\/static\/chunks\/[^?]+\.js/.test(r.url())) return
          if ((await r.text().catch(() => "")).includes("data-svg-chart")) chartCode.push(r.url())
        })
        await page.addInitScript(() => {
          new MutationObserver((records) => {
            for (const r of records)
              for (const n of r.addedNodes)
                if (n instanceof Element && (n.matches("[data-chart-room]") || n.querySelector("[data-chart-room]"))) (window as unknown as { chartRoom?: boolean }).chartRoom = true
          }).observe(document, { childList: true, subtree: true })
        })
        const doc = page.waitForResponse((r) => r.request().isNavigationRequest(), { timeout: 120_000 })
        await visit(page, testInfo, theme, {
          ...one(dashboard, widgets, async () => {
            await figures.gone
            return { msg: "ok", data: { widgets: data } }
          }),
          "/project/dashboards": listOf([dashboard]),
        })
        const html = await (await doc).text()
        await expect(page.locator("[data-dashboard-grid]")).toHaveAttribute("aria-busy", "true", { timeout: 60_000 })
        // In while the figures are still on their way.
        await expect.poll(() => chartCode.length, { timeout: 30_000 }).toBeGreaterThan(0)
        figures.go()
        await expect(page.locator(`[data-widget-id="${widgets[1].id}"] figure[data-svg-chart] svg`).first()).toBeVisible({ timeout: 60_000 })
        expect(new Set(chartCode).size, "SvgChart's code comes in one chunk").toBe(1)
        expect(html, "and not in the page's first load").not.toContain(new URL(chartCode[0]).pathname.split("/").pop())
        expect(await page.evaluate(() => (window as unknown as { chartRoom?: boolean }).chartRoom ?? false), "no chart drew its room first").toBe(false)
      })

      // The keyboard's focus, on a computer (registered there only: a gate fails on a skip).
      if (!phone) test("the keyboard reaches Add widget and a widget's menu, and shows where it is", async ({ page }, testInfo) => {
        await visit(page, testInfo, theme, { ...one(dashboard, widgets, { widgets: data }), "/project/dashboards": listOf([dashboard]) })
        await expect(page.locator(`[data-widget-id="${widgets[0].id}"]`)).toContainText("7", { timeout: 60_000 })
        // From the control before each, Tab: the ring is the keyboard's (focus-visible), never a click's.
        const add = page.getByRole("button", { name: "Add widget" })
        await page.getByRole("button", { name: "Delete dashboard" }).focus()
        await page.keyboard.press("Tab")
        await expect(add).toBeFocused()
        await reviewShot(page, "state-focus-add", theme)
        const more = page.locator(`[data-widget-id="${widgets[1].id}"]`).getByRole("button", { name: /: more$/ })
        await page.locator(`[data-widget-id="${widgets[0].id}"]`).getByRole("button", { name: /: more$/ }).focus()
        await page.keyboard.press("Tab")
        await expect(more).toBeFocused()
        await reviewShot(page, "state-focus-more", theme)
        await page.keyboard.press("Enter")
        await expect(page.getByRole("menu").getByRole("menuitem").first()).toBeFocused()
        await reviewShot(page, "state-focus-menu", theme)
        await page.keyboard.press("Escape")
        await expect(more).toBeFocused()
      })
    })
  }

  // V-1062: a breakdown by SLA, at both widths, its keys named as the Insights report names them.
  for (const phone of [false, true]) {
    test.describe(`a breakdown by SLA at ${phone ? "390 with touch" : "1280"} (${theme})`, () => {
      test.use(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme } : { viewport: { width: 1280, height: 860 }, colorScheme: theme })
      const press = (l: ReturnType<Page["locator"]>) => (phone ? l.tap() : l.click())
      const addBySla = async (page: Page) => {
        await press(page.getByRole("button", { name: "Add widget" }).first())
        const dialog = page.getByRole("dialog", { name: "Add a widget" })
        await press(dialog.getByRole("combobox", { name: "Shows" }))
        await press(page.getByRole("option", { name: /^Breakdown/ }))
        await press(dialog.getByRole("combobox", { name: "Split" }))
        await press(page.getByRole("option", { name: "By SLA" }))
        await expect(dialog.getByRole("button", { name: "Add widget" })).toBeInViewport()
        if (phone) expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
        await press(dialog.getByRole("button", { name: "Add widget" }))
        await expect(dialog).toHaveCount(0)
      }

      test("is added from the dialog, and names where work stands in the server's rank: Breached, At risk, On track, Met, No SLA", async ({ page }, testInfo) => {
        const added = await withSla(page, testInfo, theme, SLA_SLICES)
        await addBySla(page)
        await expect.poll(() => added.length).toBe(1)
        expect(added[0]).toMatchObject({ kind: "breakdown", query: { by: "sla" } })
        const widget = page.locator(`[data-widget-id="${NEW}"]`)
        await expect(widget).toContainText("By SLA", { timeout: 30_000 })
        await expect(widget.getByRole("columnheader").first()).toHaveText("SLA")
        for (const name of ["Breached", "At risk", "On track", "Met", "No SLA"]) await expect(widget.getByRole("row", { name: new RegExp(`^${name}`) })).toBeVisible()
        const order = await widget.getByRole("row").evaluateAll((rows) => rows.slice(1).map((r) => r.querySelector("td,th")?.textContent))
        expect(order).toEqual(["Breached", "At risk", "On track", "Met", "No SLA"])
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone ? 390 : 1280)
        await widget.scrollIntoViewIfNeeded()
        await reviewShot(page, "dashboard-sla-breakdown", theme)
      })

      test("where no project it reads keeps SLA state (slices written as null), it says so", async ({ page }, testInfo) => {
        await withSla(page, testInfo, theme, null)
        await addBySla(page)
        const widget = page.locator(`[data-widget-id="${NEW}"]`)
        await expect(widget).toContainText("No SLA state to count", { timeout: 30_000 })
        await expect(widget.getByRole("table")).toHaveCount(0)
        await widget.scrollIntoViewIfNeeded()
        await reviewShot(page, "dashboard-sla-empty", theme)
      })
    })
  }
}
