import { expect, test, type Locator, type Page } from "@playwright/test"

import { SAM } from "../stubbedApp"
import { TableServer } from "./tableServer"

// claude-sheets-03: formulas that reach other rows. A share of its column
// ({Price} / SUM(ALL({Price}))) and a lookup of another row
// (LOOKUP("Acme", ALL({Name}), ALL({Price}))) show in the grid as the server
// works them out; the editor lists the other rows' functions and Google
// Sheets' statistics, and says in the server's words why a lookup's key
// can't be the row's own cell. At 1280 and at 390 with touch, light and
// dark; with SHOTS_DIR set, it saves each for the design review.

// The server's words for a lookup keyed by the row's own cell (business/Formula columns.go).
const KEY = `LOOKUP's key is a value written in the formula, like "Acme" or 5; to read another row by this row's own cell, link the rows and read {Link}.{Field}`

const fields = [
  { id: "name", name: "Name", type: "text" },
  { id: "price", name: "Price", type: "number" },
  { id: "share", name: "Share", type: "formula", config: { formula: "{Price} / SUM(ALL({Price})) * 100", result: "number", format: { percent: true } } },
  { id: "acme", name: "Acme price", type: "formula", config: { formula: `LOOKUP("Acme", ALL({Name}), ALL({Price}))`, result: "number", format: { currency: "INR", decimals: 2 } } },
]
// The values the server works out on each read: every row's share of 1,000, and Acme's price on every row.
const rows = () => [
  { name: "Acme", price: 100, share: 10, acme: 100 },
  { name: "Globex", price: 300, share: 30, acme: 100 },
  { name: "Initech", price: 600, share: 60, acme: 100 },
]

async function menuOf(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(`^${name}, .* column\\. Edit column$`) }).click()
}

for (const phone of [false, true]) {
  test(`at ${phone ? "390 with touch" : "1280"}, a share of its column and a lookup of another row, and the editor's functions for them`, async ({ browser }, testInfo) => {
    const at = phone ? 390 : 1280
    const s = new TableServer(fields, rows())
    s.previewErrors.set(`LOOKUP({Name}, ALL({Name}), ALL({Price}))`, KEY)
    const { page, close } = await s.open(browser, testInfo, SAM, phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {})
    if (phone) {
      // The grid on a phone, for its columns' menus.
      await page.evaluate((id) => localStorage.setItem(`onecamp:tableDisplay:${id}`, JSON.stringify({ list: false })), s.id)
      await page.reload({ waitUntil: "domcontentloaded" })
    }
    const press = (l: Locator) => (phone ? l.tap() : l.click())
    const shoot = async (name: string, check: () => Promise<void>) => {
      for (const colorScheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme })
        await check()
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/other-rows-${name}-${at}-${colorScheme}.png`, animations: "disabled" })
      }
      await page.emulateMedia({ colorScheme: "light" })
    }

    // The grid: each row's share, and Acme's price on every row.
    await expect(page.getByText("60%").first()).toBeVisible({ timeout: 60_000 })
    await shoot("grid", async () => {
      await expect(page.getByText("10%").first()).toBeVisible()
      await expect(page.getByText("30%").first()).toBeVisible()
      if (!phone) await expect(page.getByText("₹100.00")).toHaveCount(3)
    })

    // The editor lists the other rows' functions and the statistics.
    await menuOf(page, "Share")
    await press(page.getByText("Formula…", { exact: true }))
    const box = page.getByRole("textbox", { name: "Formula" })
    await expect(box).toHaveValue("{Price} / SUM(ALL({Price})) * 100")
    await press(page.getByRole("button", { name: "Show functions" }))
    await expect(page.getByText("Other rows", { exact: true })).toBeVisible()
    await expect(page.getByText("LOOKUP", { exact: true })).toBeAttached()
    await page.getByText("Statistics", { exact: true }).scrollIntoViewIfNeeded()
    await shoot("functions", async () => {
      await expect(page.getByText("Statistics", { exact: true })).toBeVisible()
      await expect(page.getByText("STDEV", { exact: true })).toBeVisible()
    })

    // A lookup keyed by the row's own cell: the server's words, before Save.
    await box.fill(`LOOKUP({Name}, ALL({Name}), ALL({Price}))`)
    await expect(page.getByText(KEY)).toBeVisible()
    await shoot("lookup-key", async () => {
      await expect(page.getByText(KEY)).toBeVisible()
    })
    // As it's typed, the column's name inside ALL( is offered.
    await box.fill("")
    await box.pressSequentially("SUM(ALL({Pr")
    await expect(page.getByRole("option", { name: /^Price/ })).toBeVisible()
    await close()
  })
}
