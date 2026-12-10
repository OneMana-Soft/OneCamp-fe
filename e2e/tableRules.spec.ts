import { expect, test, type Browser, type Page, type TestInfo } from "@playwright/test"

import { SAM } from "./stubbedApp"
import { PRIYA, TableServer } from "./tables/tableServer"

// A table's automations (#83, rules83; airtable-09). The table's toolbar opens
// its rules: the project's one rules dialog and builder (RulesDialog,
// RuleBuilder's row catalogue) on the table's rows. A keeper makes a rule
// (when a row's Paid changes, if it's ticked, set its Stage to Won), and it
// reads back as one sentence; someone who only reads the table sees the
// rules and what they did, never the controls that change them; a paused
// rule's notice (?rules=1) opens it. At 1280 and on a phone (the sheet, its
// actions pinned in its footer), light and dark.

const DEAL = "0b7e8a51-3c2d-4e1f-9a8b-7c6d5e4f3a21"
const STAGE = "1c8f9b62-4d3e-4f20-8b9c-8d7e6f5a4b32"
const PAID = "2d9a0c73-5e4f-4031-9cad-9e8f7a6b5c43"
const FIELDS = [
  { id: DEAL, name: "Deal", type: "text" },
  { id: STAGE, name: "Stage", type: "select", config: { options: [{ id: "o1", label: "Lead" }, { id: "o2", label: "Won" }] } },
  { id: PAID, name: "Paid", type: "checkbox" },
]
const ROWS = [{ [DEAL]: "Acme renewal", [STAGE]: "Lead", [PAID]: false }]
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const CLOSE_PAID = {
  id: "r1", name: "Close paid deals", is_active: true, created_by: SAM.user_uuid, trigger_type: "row_changed", trigger_config: { fields: [PAID] },
  conditions: { match: "all", items: [{ field: `cell:${PAID}`, op: "is", value: "true" }] }, actions: [{ type: "set_cells", cells: { [STAGE]: "Won" } }],
  else_actions: [], run_count: 12, last_run_at: ago(5), updated_at: ago(60),
}

/** A shot for the design review, when SHOTS_DIR asks for them. */
async function shot(page: Page, name: string, theme: string) {
  const dir = process.env.SHOTS_DIR
  if (!dir) return
  await page.screenshot({ path: `${dir}/${name}-${page.viewportSize()?.width}-${theme}.png` })
}

/** The button is in the window, whole, once the sheet has settled: a pinned footer's action is never under the fold. */
async function inView(page: Page, name: RegExp | string) {
  const vp = page.viewportSize()!
  const button = page.getByRole("button", { name }).last()
  await expect.poll(async () => {
    const box = await button.boundingBox()
    return box ? box.y + box.height : Infinity
  }, { timeout: 10_000 }).toBeLessThanOrEqual(vp.height + 0.5)
  expect((await button.boundingBox())!.y).toBeGreaterThanOrEqual(0)
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

for (const theme of ["light", "dark"] as const) {
  for (const [label, use] of [
    ["at 1280", { viewport: { width: 1280, height: 860 }, colorScheme: theme }],
    ["on a phone", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme }],
  ] as const) {
    test.describe(`a table's automations ${label}, ${theme}`, () => {
      const open = (browser: Browser, testInfo: TestInfo, server: TableServer, person = SAM) =>
        server.open(browser, testInfo, person, use, undefined, (context) => context.addInitScript((t) => localStorage.setItem("ui-theme", t), theme))

      test("the toolbar opens them, and a keeper makes a rule on the row's cells that reads back as one sentence", async ({ browser }, testInfo) => {
        test.setTimeout(240_000)
        const server = new TableServer(FIELDS, ROWS)
        const { page, close } = await open(browser, testInfo, server)
        await page.getByRole("button", { name: "Automations" }).click()
        const box = page.locator("[data-table-rules]")
        await expect(box.getByText("No automations yet")).toBeVisible({ timeout: 60_000 })
        await inView(page, /New rule/)
        await shot(page, "table-rules-empty", theme)
        await page.getByRole("button", { name: /New rule/ }).click()
        const builder = page.locator("[data-rule-builder]")
        await builder.getByRole("combobox", { name: "Trigger" }).click()
        await page.getByRole("option", { name: "A row changes" }).click()
        await builder.getByRole("group", { name: "Which fields" }).getByRole("button", { name: /Paid/ }).click()
        await builder.getByRole("button", { name: /Add a condition/ }).click()
        const cond = builder.locator("[data-rule-condition]")
        await cond.getByRole("combobox", { name: "Field" }).click()
        await page.getByRole("option", { name: "Paid" }).click()
        await expect(cond.getByRole("combobox", { name: "Value" })).toHaveText("Ticked")
        const then = builder.locator("[data-rule-action]").first()
        // A new step sets the first field a rule can write (Deal); the keeper picks Stage.
        await then.getByRole("combobox", { name: "Field" }).click()
        await page.getByRole("option", { name: "Stage" }).click()
        await then.getByRole("combobox", { name: "Stage's new value" }).click()
        await page.getByRole("option", { name: "Won" }).click()
        await expect(builder.getByLabel("Name", { exact: true })).toHaveValue("A row's Paid changes: set Stage to ‘Won’")
        // The sentence's parts are spaced by its styles, not by spaces in its text.
        const sentence = builder.locator("[data-workflow-sentence]").first()
        await expect(sentence).toContainText("Paid is ticked")
        await expect(sentence).toContainText("set Stage to ‘Won’")
        await inView(page, "Make rule")
        await noSideScroll(page)
        await shot(page, "table-rules-builder", theme)
        await page.getByRole("button", { name: "Make rule" }).click()
        await expect(box.getByText("A row's Paid changes: set Stage to ‘Won’")).toBeVisible()
        expect(server.ruleWrites).toHaveLength(1)
        const sent = server.ruleWrites[0].body as { trigger_type: string; trigger_config: unknown; conditions: { items: unknown[] }; actions: unknown[] }
        expect(sent.trigger_type).toBe("row_changed")
        expect(sent.trigger_config).toMatchObject({ fields: [PAID] })
        expect(sent.conditions.items).toEqual([{ field: `cell:${PAID}`, op: "is", value: "true" }])
        expect(sent.actions).toEqual([{ type: "set_cells", cells: { [STAGE]: "Won" } }])
        await expect(box.getByRole("switch", { name: /Turn off/ })).toBeVisible()
        await shot(page, "table-rules-list", theme)
        await close()
      })

      test("someone who only reads the table sees its rules and what they did, never the controls; a notice's ?rules=1 opens them", async ({ browser }, testInfo) => {
        test.setTimeout(240_000)
        const server = new TableServer(FIELDS, ROWS)
        server.canManage = false
        server.rules.push(CLOSE_PAID)
        server.ruleRuns.push(
          { id: "x1", workflow_id: "r1", trigger: "row_changed", subject_id: "00000000-0000-4000-8000-000000000000", subject: "Acme renewal", status: "ok", branch: "then", steps: [{ type: "set_cells", status: "ok" }], started_at: ago(5) },
          { id: "x2", workflow_id: "r1", trigger: "row_changed", subject: "", status: "skipped", error: "Skipped: 5 more rows changed at once", steps: [], started_at: ago(30) },
        )
        const { page, close } = await open(browser, testInfo, server, PRIYA)
        await page.goto(`/app/tables/${server.id}?rules=1`, { waitUntil: "domcontentloaded" })
        const box = page.locator("[data-table-rules]")
        const row = box.locator("[data-rule-row='r1']")
        await expect(row).toBeVisible({ timeout: 60_000 })
        await expect(row.locator("[data-workflow-sentence]")).toContainText("Paid is ticked")
        await expect(row.getByText("12 runs")).toBeVisible()
        await expect(box.getByRole("switch")).toHaveCount(0)
        await expect(page.getByRole("button", { name: /New rule/ })).toHaveCount(0)
        await page.getByRole("radio", { name: /History/ }).click()
        const runs = page.getByRole("list", { name: "Runs" })
        await expect(runs.getByRole("link", { name: "Acme renewal" })).toHaveAttribute("href", `/app/tables/${server.id}?row=00000000-0000-4000-8000-000000000000`)
        await expect(runs.getByText("5 more rows changed at once")).toBeVisible()
        await expect(runs.getByRole("button", { name: /Undo/ })).toHaveCount(0)
        await noSideScroll(page)
        await shot(page, "table-rules-history-reader", theme)
        // Closed, the address asks no more: a reload keeps it shut.
        await page.getByRole("button", { name: "Close" }).last().click()
        await expect(box).toHaveCount(0)
        await expect.poll(() => new URL(page.url()).searchParams.has("rules")).toBe(false)
        expect(server.ruleWrites).toHaveLength(0)
        await close()
      })
    })
  }
}
