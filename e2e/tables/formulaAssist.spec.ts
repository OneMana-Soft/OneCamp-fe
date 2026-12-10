import { expect, test, type Locator, type Page } from "@playwright/test"

import { SAM } from "../stubbedApp"
import { TableServer } from "./tableServer"

// claude-sheets-03 item 3 (gsheets-ai-01): the AI writes and fixes a formula
// in a table's formula editor. Write with AI asks in words; Fix with AI shows
// while the formula can't be read and sends it with why. The server's
// answer (stubbed: TableServer.assists) is offered with its preview, put in
// the box only by Use, and never saved. A dialog at 1280, a sheet with its
// actions pinned at the foot at 390 with touch; keyboard reachable; light and
// dark; with SHOTS_DIR set, it saves each for the design review.

const fields = [
  { id: "name", name: "Name", type: "text" },
  { id: "price", name: "Price", type: "number" },
  { id: "share", name: "Share", type: "formula", config: { formula: "{Price} * 2", result: "number" } },
]
const rows = () => [
  { name: "Acme", price: 100, share: 200 },
  { name: "Globex", price: 300, share: 600 },
  { name: "Initech", price: 600, share: 1200 },
]
const ASK = "each row's share of the total price, as a percent"
const WRITTEN = "{Price} / SUM(ALL({Price})) * 100"
// The server's words for a bracket left open (business/Formula).
const OPEN = "A ( has no closing )"

async function menuOf(page: Page, name: string) {
  await page.getByRole("button", { name: new RegExp(`^${name}, .* column\\. Edit column$`) }).click()
}

for (const phone of [false, true]) {
  test(`at ${phone ? "390 with touch" : "1280"}, the AI writes a formula from words and fixes one that can't be read, offered before anything changes`, async ({ browser }, testInfo) => {
    const at = phone ? 390 : 1280
    const s = new TableServer(fields, rows())
    s.features = { ai: true }
    s.previewErrors.set("SUM({Price}", OPEN)
    s.assists.set(ASK, { formula: WRITTEN, why: "Each row's price over the column's total, times 100", preview: { result: "number", values: [10, 30, 60] } })
    s.assists.set("SUM({Price}", { formula: "SUM({Price})", why: "Closes the bracket", preview: { result: "number", values: [100, 300, 600] } })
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
        if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/formula-assist-${name}-${at}-${colorScheme}.png`, animations: "disabled" })
      }
      await page.emulateMedia({ colorScheme: "light" })
    }

    await expect(page.getByText("Initech").first()).toBeVisible({ timeout: 60_000 })
    await menuOf(page, "Share")
    await press(page.getByText("Formula…", { exact: true }))
    const box = page.getByRole("textbox", { name: "Formula" })
    // The same box under an open dialog, which takes the rest of the page out
    // of the accessibility tree, so no role finds it there.
    const boxUnderDialog = page.locator('textarea[aria-label="Formula"]')
    await expect(box).toHaveValue("{Price} * 2")
    const writeButton = page.getByRole("button", { name: "Write with AI" })
    const fixButton = page.getByRole("button", { name: "Fix with AI" })
    await expect(writeButton).toBeVisible()
    // The formula reads: nothing to fix.
    await expect(fixButton).toHaveCount(0)

    // Write: from the keyboard at 1280, the ask box takes the keys at once.
    if (phone) await writeButton.tap()
    else {
      await writeButton.focus()
      await page.keyboard.press("Enter")
    }
    const dialog = page.getByRole("dialog", { name: "Write a formula with AI" })
    await expect(dialog).toBeVisible()
    const ask = dialog.getByRole("textbox", { name: "What should it work out?" })
    if (!phone) await expect(ask).toBeFocused()
    await ask.fill(ASK)
    await shoot("ask", async () => {
      await expect(dialog.getByRole("button", { name: "Write formula" })).toBeEnabled()
    })
    await press(dialog.getByRole("button", { name: "Write formula" }))
    await expect(dialog.getByText("Each row's price over the column's total, times 100")).toBeVisible()
    await expect(dialog.getByText("Gives a number: 10, 30, 60")).toBeVisible()
    const use = dialog.getByRole("button", { name: "Use this formula" })
    // On a phone its actions stay pinned at the sheet's foot, in view.
    await expect(use).toBeInViewport()
    await shoot("answer", async () => {
      await expect(use).toBeInViewport()
    })
    // Offered, not applied: the box holds what it held until Use.
    await expect(boxUnderDialog).toHaveValue("{Price} * 2")
    await press(use)
    await expect(dialog).toHaveCount(0)
    await expect(box).toHaveValue(WRITTEN)

    // Fix: shown once the formula can't be read; sent with why, at once.
    await box.fill("SUM({Price}")
    await expect(page.getByText(OPEN).first()).toBeVisible()
    await expect(fixButton).toBeVisible()
    await press(fixButton)
    const fix = page.getByRole("dialog", { name: "Fix this formula with AI" })
    await expect(fix.getByText("Closes the bracket")).toBeVisible()
    await expect(fix.getByText(OPEN)).toBeVisible()
    await shoot("fix", async () => {
      await expect(fix.getByText("Gives a number: 100, 300, 600")).toBeVisible()
    })
    if (phone) await press(fix.getByRole("button", { name: "Cancel" }))
    else await page.keyboard.press("Escape")
    await expect(fix).toHaveCount(0)
    await expect(box).toHaveValue("SUM({Price}")
    await press(fixButton)
    await press(page.getByRole("dialog", { name: "Fix this formula with AI" }).getByRole("button", { name: "Use this formula" }))
    await expect(box).toHaveValue("SUM({Price})")

    // What the editor asked, and nothing saved: the field is saved only by Save formula.
    expect(s.assistAsks).toEqual([
      { ask: ASK, formula: "{Price} * 2", field_id: "share" },
      { ask: "", formula: "SUM({Price}", field_id: "share" },
      { ask: "", formula: "SUM({Price}", field_id: "share" },
    ])
    expect(s.writes.filter((w) => w.kind === "field")).toEqual([])
    await close()
  })
}
