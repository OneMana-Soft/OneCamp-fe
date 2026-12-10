import { expect, test, type Page } from "@playwright/test"

import { SAM, reviewShot } from "../stubbedApp"
import { expectTouchSize } from "../touchTarget"
import { stubMarketplace as marketplace } from "./marketplaceStub"
import { BUILTIN_TABLE_TEMPLATES, MAKES } from "./tableTemplates"
import { TableServer } from "./tableServer"

// OneCamp's table templates (gsheets-structure-05), at 1280 with a mouse and
// at 390 by touch: the Templates gallery lists the five as the API does
// (business/Marketplace tableTemplates.go), each with the tables it makes;
// New table's "From a template…" opens that gallery on its tables
// (?kind=table); using one makes them and opens the first (here the stubbed
// table, as the server answers its id); an install the server refuses says
// why, and nothing opens.

for (const phone of [false, true]) {
  const device = phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }
  const at = phone ? "at 390 by touch" : "at 1280 with a mouse"
  const press = (page: Page, sel: Parameters<Page["locator"]>[0] | ReturnType<Page["locator"]>) => {
    const l = typeof sel === "string" ? page.locator(sel) : sel
    return phone ? l.tap() : l.click()
  }

  test(`${at}, the gallery lists the five table templates with their tables, and using one opens its first table`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "deal", name: "Deal", type: "text" }], [{ deal: "Acme renewal" }])
    server.name = "Deals"
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await server.attach(page, testInfo, SAM)
    const installed = await marketplace(page, testInfo, server.id)
    await page.goto("/app/templates?kind=table", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const cards = page.locator('[data-template-card="table"]')
    await expect(cards).toHaveCount(5, { timeout: 60_000 })
    for (const [i, t] of BUILTIN_TABLE_TEMPLATES.entries()) {
      await expect(cards.nth(i)).toContainText(t.name)
      await expect(cards.nth(i)).toContainText(MAKES[i])
    }
    await reviewShot(page, "tpl-gallery", "light")
    await press(page, cards.nth(0))
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText(MAKES[0])
    await expect(dialog.getByRole("button", { name: /Remove/ })).toHaveCount(0)
    await reviewShot(page, "tpl-gallery-crm", "light")
    await press(page, dialog.getByRole("button", { name: /Use template/ }))
    await page.waitForURL(`**/app/tables/${server.id}`, { timeout: 60_000 })
    await expect(page.locator("[data-table-page]")).toBeVisible({ timeout: 60_000 })
    expect(installed).toEqual([BUILTIN_TABLE_TEMPLATES[0].id])
    await context.close()
  })

  test(`${at}, New table's "From a template…" opens the gallery on its tables, and the one used opens its first table`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Category", type: "text" }], [{ item: "Travel" }])
    server.name = "Categories"
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await server.attach(page, testInfo, SAM)
    const installed = await marketplace(page, testInfo, server.id)
    await page.goto("/app/tables", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const more = page.getByRole("button", { name: "More ways to start a table" })
    await expect(more).toBeVisible({ timeout: 60_000 })
    if (phone) expectTouchSize((await more.boundingBox())?.height, "New table's chevron")
    await press(page, more)
    // New base… (airtable-17) beside it: a base groups tables.
    await expect(page.getByRole("menuitem")).toHaveText(["From a template…", "New base…"])
    await reviewShot(page, "tpl-newtable", "light")
    await press(page, page.getByRole("menuitem", { name: /From a template/ }))
    await page.waitForURL("**/app/templates?kind=table", { timeout: 60_000 })
    // The gallery as a page, on its tables: no overlay over it, nothing wider than the screen.
    await expect(page.getByRole("button", { name: "Tables" })).toHaveAttribute("aria-pressed", "true", { timeout: 60_000 })
    const cards = page.locator('[data-template-card="table"]')
    await expect(cards).toHaveCount(5, { timeout: 60_000 })
    await expect(page.getByRole("dialog")).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(phone ? 390 : 1280)
    if (phone) expectTouchSize((await cards.nth(4).boundingBox())?.height, "a template's card")
    await press(page, cards.nth(4))
    const dialog = page.getByRole("dialog")
    await expect(dialog).toContainText(MAKES[4])
    const use = dialog.getByRole("button", { name: /Use template/ })
    await use.scrollIntoViewIfNeeded()
    await expect(use).toBeInViewport()
    await reviewShot(page, "tpl-from-newtable", "light")
    await press(page, use)
    await page.waitForURL(`**/app/tables/${server.id}`, { timeout: 60_000 })
    await expect(page.locator("[data-table-page]")).toBeVisible({ timeout: 60_000 })
    expect(installed).toEqual([BUILTIN_TABLE_TEMPLATES[4].id])
    await context.close()
  })

  test(`${at}, an install the server refuses says why, and nothing opens`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "One" }])
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device })
    const page = await context.newPage()
    await server.attach(page, testInfo, SAM)
    const installed = await marketplace(page, testInfo, server.id, { refuse: "Tables can't be made in this workspace just now." })
    await page.goto("/app/templates?kind=table", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const cards = page.locator('[data-template-card="table"]')
    await expect(cards).toHaveCount(5, { timeout: 60_000 })
    await press(page, cards.nth(1))
    await press(page, page.getByRole("dialog").getByRole("button", { name: /Use template/ }))
    // Exact: the toast's screen-reader announcement holds the same words for a moment.
    await expect(page.getByText("Tables can't be made in this workspace just now.", { exact: true })).toBeVisible({ timeout: 30_000 })
    expect(installed).toEqual([BUILTIN_TABLE_TEMPLATES[1].id])
    expect(new URL(page.url()).pathname).toBe("/app/templates")
    await context.close()
  })
}
