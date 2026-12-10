import { expect, test, type Page } from "@playwright/test"

import { SAM, reviewShot } from "../stubbedApp"
import { expectTouchSize } from "../touchTarget"
import { stubMarketplace } from "./marketplaceStub"
import { BUILTIN_TABLE_TEMPLATES } from "./tableTemplates"
import { TableServer } from "./tableServer"

// A table template that also makes the project and the channel around its
// tables (gsheets-structure-05, item 2), at 1280 with a mouse and at 390 by
// touch: the preview offers it off by default; ticked, Use template sends the
// team chosen from the ones the member may make projects in, says the project
// and channel are made too, and opens the first table as before. A member who
// may make no project sees it disabled with the reason, and Use template still
// makes the tables alone.

const SALES = { team_uuid: "7e000000-0000-4000-8000-0000000000a1", team_name: "Sales" }
const OPS = { team_uuid: "7e000000-0000-4000-8000-0000000000a2", team_name: "Ops" }
const CRM = BUILTIN_TABLE_TEMPLATES[0]

for (const phone of [false, true]) {
  const device = phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }
  const at = phone ? "at 390 by touch" : "at 1280 with a mouse"
  const press = (l: ReturnType<Page["locator"]>) => (phone ? l.tap() : l.click())

  test(`${at}, a table template also makes its project and channel in the team chosen, and opens its first table`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "deal", name: "Deal", type: "text" }], [{ deal: "Acme renewal" }])
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await server.attach(page, testInfo, SAM)
    const bodies: unknown[] = []
    const installed = await stubMarketplace(page, testInfo, server.id, { bodies, teams: [SALES, OPS] })
    await page.goto("/app/templates?kind=table", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const cards = page.locator('[data-template-card="table"]')
    await expect(cards).toHaveCount(5, { timeout: 60_000 })
    await press(cards.nth(0))
    const dialog = page.getByRole("dialog")
    const box = dialog.getByRole("checkbox", { name: /Also make a project and a channel/ })
    await expect(box).toBeEnabled({ timeout: 30_000 })
    await expect(box).not.toBeChecked()
    const row = dialog.locator("[data-template-around] label")
    expectTouchSize((await row.boundingBox())?.height, "the also-make row")
    await press(row)
    await expect(box).toBeChecked()
    const team = dialog.getByRole("combobox", { name: "Team" })
    await expect(team).toHaveValue(SALES.team_uuid)
    expectTouchSize((await team.boundingBox())?.height, "the team list")
    await team.selectOption(OPS.team_uuid)
    await reviewShot(page, "tpl-around", "light")
    await press(dialog.getByRole("button", { name: /Use template/ }))
    // Exact: the toast's screen-reader announcement holds the same words for a moment.
    await expect(page.getByText(`Opening it now. Its project ${CRM.name} and channel #${CRM.name} are made too.`, { exact: true })).toBeVisible({ timeout: 30_000 })
    await page.waitForURL(`**/app/tables/${server.id}`, { timeout: 60_000 })
    expect(installed).toEqual([CRM.id])
    expect(bodies).toEqual([{ project_team_uuid: OPS.team_uuid }])
    await context.close()
  })

  test(`${at}, a member who may make no project sees why, and Use template makes the tables alone`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "deal", name: "Deal", type: "text" }], [{ deal: "Acme renewal" }])
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await server.attach(page, testInfo, SAM)
    const bodies: unknown[] = []
    const installed = await stubMarketplace(page, testInfo, server.id, { bodies })
    await page.goto("/app/templates?kind=table", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const cards = page.locator('[data-template-card="table"]')
    await expect(cards).toHaveCount(5, { timeout: 60_000 })
    await press(cards.nth(0))
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("There's no team you may make a project in.")).toBeVisible({ timeout: 30_000 })
    await expect(dialog.getByRole("checkbox", { name: /Also make a project and a channel/ })).toBeDisabled()
    await reviewShot(page, "tpl-around-none", "light")
    await press(dialog.getByRole("button", { name: /Use template/ }))
    await page.waitForURL(`**/app/tables/${server.id}`, { timeout: 60_000 })
    expect(installed).toEqual([CRM.id])
    expect(bodies).toEqual([undefined])
    await context.close()
  })
}
