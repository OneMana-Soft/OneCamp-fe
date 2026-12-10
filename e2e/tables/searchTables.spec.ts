import { expect, test, type BrowserContext, type Request } from "@playwright/test"

import { SAM, reviewShot } from "../stubbedApp"
import { afterOf, TableServer } from "./tableServer"

// Tables and their rows in search (notion-db-13). The search page and ⌘K list
// a row the server found by its cells' words, named by its naming field with
// its table's name ("Row in Vendors"), and a tap opens its record over its
// table (?row=, the deep link a hit carries). A view the server reads in
// windows searches there too (Row Query): the find box asks the server for the
// rows with every word in some cell, and the page never reads every row nor
// offers Load all. At 1280 and at 390 by touch, light and dark.

const fields = [
  { id: "item", name: "Vendor", type: "text" },
  { id: "city", name: "City", type: "text" },
]

/** The server's hits for "Pune": the row found by its City, and its table found by its name. */
function hitsFor(server: TableServer) {
  const row = server.rows[0]
  return [
    { type: "row", row: { row_uuid: row.id, row_table_id: server.id, row_title: "Acme Corp", row_table_name: "Vendors" } },
    { type: "table", table: { table_uuid: server.id, table_name: "Vendors" } },
  ]
}

/** The search page's and ⌘K's answers, as business/GlobalSearch gives them. */
function searchAnswers(server: TableServer) {
  return {
    "/query/search": (_url: URL, request: Request) => ({
      data: {
        page: hitsFor(server),
        totals: { row: 1, table: 1 },
        total: 2,
        has_more: false,
        notes: [],
        query: { runs: true, issues: [], text: (request.postDataJSON() as { q: string }).q },
      },
    }),
    "/search/unifiedSearch": { msg: "ok", data: { page: hitsFor(server) } },
  }
}

for (const theme of ["light", "dark"] as const) {
  for (const [where, use] of [
    ["on a phone, by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: theme }],
    ["at 1280", { viewport: { width: 1280, height: 900 }, colorScheme: theme }],
  ] as const) {
    test.describe(`${where}, ${theme}`, () => {
      const phone = use.viewport.width < 500
      /** The app in this theme from its first paint. */
      const themed = (context: BrowserContext) => context.addInitScript((t) => localStorage.setItem("ui-theme", t), theme)

      test("the search page lists a row by its cells' words, named with its table, and a tap opens its record over its table", async ({ browser }, testInfo) => {
        const server = new TableServer(fields, [{ item: "Acme Corp", city: "Pune" }, { item: "Globex", city: "Leeds" }])
        server.answers = searchAnswers(server)
        const sam = await server.open(browser, testInfo, SAM, use, undefined, themed)
        const page = sam.page
        await page.goto("/app/search?query=Pune", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const deepLink = `/app/tables/${server.id}?row=${server.rows[0].id}`
        const hit = page.locator(`[data-search-result][href="${deepLink}"]`)
        await expect(hit).toBeVisible({ timeout: 60_000 })
        await expect(hit).toContainText("Acme Corp")
        // The row's context line is its result's, beside the title link.
        await expect(page.locator("[data-search-row]").filter({ has: hit })).toContainText("Row in Vendors")
        await expect(page.locator(`[data-search-result][href="/app/tables/${server.id}"]`)).toContainText("Vendors")
        await reviewShot(page, "search-table-row", theme)
        if (phone) await hit.tap()
        else await hit.click()
        await page.waitForURL((u) => u.pathname === `/app/tables/${server.id}` && u.searchParams.get("row") === server.rows[0].id, { timeout: 60_000 })
        const record = page.locator("[data-record-panel]")
        await expect(record).toBeVisible({ timeout: 60_000 })
        await expect(record.locator("textarea").first()).toHaveValue("Acme Corp")
        await sam.close()
      })

      test("⌘K lists the row under its table's name, and choosing it opens its record; its link opens it straight", async ({ browser }, testInfo) => {
        const server = new TableServer(fields, [{ item: "Acme Corp", city: "Pune" }, { item: "Globex", city: "Leeds" }])
        server.answers = searchAnswers(server)
        const sam = await server.open(browser, testInfo, SAM, use, undefined, themed)
        const page = sam.page
        await page.keyboard.press("ControlOrMeta+k")
        const palette = page.getByRole("dialog", { name: "Search, jump, or ask" })
        await expect(palette).toBeVisible({ timeout: 30_000 })
        await palette.locator("[cmdk-input]").pressSequentially("Pune")
        const item = palette.locator("[cmdk-item]").filter({ hasText: "Acme Corp" })
        await expect(item).toBeVisible({ timeout: 30_000 })
        await expect(item).toContainText("Vendors")
        await reviewShot(page, "palette-table-row", theme)
        if (phone) await item.tap()
        else await item.click()
        await page.waitForURL((u) => u.searchParams.get("row") === server.rows[0].id, { timeout: 60_000 })
        await expect(page.locator("[data-record-panel]")).toBeVisible({ timeout: 60_000 })

        // The hit's link itself, opened afresh: the record over its table.
        await page.goto(`/app/tables/${server.id}?row=${server.rows[1].id}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await expect(page.locator("[data-record-panel]")).toBeVisible({ timeout: 60_000 })
        await expect(page.locator("[data-record-panel]").locator("textarea").first()).toHaveValue("Globex")
        await sam.close()
      })

      test("a view read in windows searches on the server: only the rows with the words, no Load all, never every row read", async ({ browser }, testInfo) => {
        const server = new TableServer(fields, Array.from({ length: 1200 }, (_, i) => ({ item: `Line ${i}`, city: i === 777 ? "Quokka Bay" : "Leeds" })))
        server.answersQuery = true
        const sam = await server.open(browser, testInfo, SAM, use, undefined, themed)
        const page = sam.page
        const windows = () => server.queries.filter((q) => !q.count)
        await expect.poll(() => windows().map((q) => afterOf(q.cursor)), { timeout: 30_000 }).toEqual([""])
        const open = page.getByRole("button", { name: "Search rows (/)" })
        if (phone) await open.tap()
        else await open.click()
        await page.getByRole("textbox", { name: "Search rows" }).fill("quokka BAY")
        // Asked once typing pauses, with the view's rules: the words go to the server.
        await expect.poll(() => server.queries.map((q) => q.spec?.search ?? ""), { timeout: 30_000 }).toContain("quokka BAY")
        // One row is shown, the one with the words: each shown row has one Vendor cell.
        const vendors = page.getByRole("textbox", { name: "Vendor" })
        await expect(vendors).toHaveCount(1, { timeout: 30_000 })
        await expect(vendors).toHaveValue("Line 777")
        await expect(page.getByRole("button", { name: "Load all" })).toHaveCount(0)
        // The count is the server's: the one row with the words, of the table's every row.
        await expect(page.locator("[data-rows-shown]")).toHaveText("Showing 1 of 1,200 rows")
        // No read past the first windows: the 1,200 rows never come to the page.
        const searched = windows().filter((q) => q.spec?.search)
        expect(searched.every((q) => q.n <= 500)).toBe(true)
        await reviewShot(page, "table-view-search", theme)
        await sam.close()
      })
    })
  }
}
