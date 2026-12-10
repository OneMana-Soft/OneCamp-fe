import { expect, test, type Locator, type Page } from "@playwright/test"

import { SAM } from "../stubbedApp"
import { toast } from "../toasts"
import { PRIYA, TableServer } from "./tableServer"

// A table's edit rules (gsheets-collab-05, airtable-15's write side). Its owner
// locks a column to one member and leaves each row to its own people, from
// Share; a member the rules refuse finds no editor on that column or on
// someone else's row, and reads why; a write the server refuses anyway shows
// the server's words; the owner still edits everything. At 1280 with a mouse
// and at 390 by touch. The stub keeps the rules as business/DataTable does.
// Nothing reaches a server.

const sizes = [
  { name: "at 1280", options: { viewport: { width: 1280, height: 800 } }, touch: false },
  { name: "at 390, by touch", options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, touch: true },
]

const FIELDS = [
  { id: "item", name: "Item", type: "text" },
  { id: "budget", name: "Budget", type: "number" },
  { id: "owner", name: "Owner", type: "people" },
]
const rowsOf = () => [
  { item: "Booth", budget: 5 },
  { item: "Stage", budget: 9 },
]
// What a server says when a rule it holds refuses a write (business/TableAccess ColumnLocked).
const WORDS = 'The "Item" column is locked: only Sam edit it. Sam (the table\'s owner) or an admin can change that.'

async function pointAt(page: Page, target: Locator) {
  const box = await target.boundingBox()
  if (!box) throw new Error("nothing to point at")
  await page.mouse.move(box.x + Math.min(24, box.width / 2), box.y + box.height / 2, { steps: 4 })
}

/** Row n's record, opened from its gutter: clicked at 1280 (under the pointer), tapped at 390. */
async function openRecord(page: Page, phone: boolean, n: number, title: string) {
  const open = page.getByRole("button", { name: `Open row ${n}`, exact: true })
  if (!phone) await pointAt(page, page.locator("tbody tr[data-row]").nth(n - 1))
  await (phone ? open.tap() : open.click())
  const record = page.getByRole("dialog", { name: new RegExp(`^${title}, a row of`) })
  await expect(record).toBeVisible({ timeout: 30_000 })
  return record
}

for (const size of sizes) {
  const press = (target: Locator) => (size.touch ? target.tap() : target.click())

  test(`${size.name}, the owner locks a column to one member, leaves rows to their own people, and still edits`, async ({ browser }, testInfo) => {
    const server = new TableServer(FIELDS, rowsOf())
    const { page, close } = await server.open(browser, testInfo, SAM, size.options)
    // The invite box's people search, answered with Priya.
    await page.route(
      (url) => url.pathname.endsWith("/doc/searchUsers"),
      (route) => route.fulfill({ status: 200, json: { data: [PRIYA] } }),
    )
    await expect(page.locator("tbody tr[data-row]").first()).toContainText("Booth", { timeout: 60_000 })

    await press(page.getByRole("button", { name: "Share" }))
    const dialog = page.getByRole("dialog")
    const rules = dialog.locator("[data-edit-rules]")
    await expect(rules.getByText(/No column is locked/)).toBeVisible({ timeout: 30_000 })

    await press(rules.getByRole("button", { name: /^Lock a column/ }))
    await press(page.getByRole("menuitem", { name: /^Budget/ }))
    await expect.poll(() => server.editRulesAsks, { timeout: 15_000 }).toEqual([{ rows_by: "anyone", columns: { budget: [] } }])
    const card = rules.locator('[data-locked-column="budget"]')
    await expect(card).toBeVisible()

    const box = card.getByRole("combobox", { name: "Add people" })
    await press(box)
    await box.fill("pri")
    await press(dialog.getByRole("option", { name: /priya/i }))
    await press(card.getByRole("button", { name: "Invite" }))
    await expect.poll(() => server.editRulesAsks.at(-1), { timeout: 15_000 }).toEqual({ rows_by: "anyone", columns: { budget: [PRIYA.user_uuid] } })
    await expect(card.locator("[data-share-row]")).toHaveCount(1)

    await press(rules.getByRole("button", { name: /^Anyone who edits it/ }))
    await press(page.getByRole("menuitem", { name: /^Only a row's own people/ }))
    await expect.poll(() => server.editRulesAsks.at(-1), { timeout: 15_000 }).toEqual({ rows_by: "owner_or_assignee", columns: { budget: [PRIYA.user_uuid] } })
    await press(rules.getByRole("button", { name: /^No people column/ }))
    await press(page.getByRole("menuitem", { name: /^Owner/ }))
    await expect
      .poll(() => server.editRulesAsks.at(-1), { timeout: 15_000 })
      .toEqual({ rows_by: "owner_or_assignee", assignee_field: "owner", columns: { budget: [PRIYA.user_uuid] } })
    await expect(rules.locator('[data-assignee-field="owner"]')).toBeVisible()
    // Nothing wider than the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await press(dialog.getByRole("button", { name: "Done" }))

    // The owner is never ruled: no cell rests locked, and the record edits.
    await expect(page.locator("tbody td[data-locked]")).toHaveCount(0)
    const record = await openRecord(page, size.touch, 2, "Stage")
    await expect(record.locator("[data-row-locked], [data-field-locked]")).toHaveCount(0)
    await expect(record.getByRole("textbox", { name: "Item" })).toBeEditable()
    await close()
  })

  test(`${size.name}, a member the rules refuse finds no editor on a locked column or another's row, sees why, and reads the server's words`, async ({ browser }, testInfo) => {
    const server = new TableServer(FIELDS, rowsOf())
    server.canManage = false
    server.editRules = { rows_by: "owner_or_assignee", assignee_field: "owner", columns: { budget: [SAM.user_uuid] } }
    server.addedBy.set(server.rows[0].id, PRIYA.user_uuid)
    const { page, close } = await server.open(browser, testInfo, PRIYA, size.options)
    const row = (i: number) => page.locator(`tbody tr[data-row="${server.rows[i].id}"]`)
    await expect(row(0)).toContainText("Booth", { timeout: 60_000 })

    // Her own row: its Budget is Sam's alone, its Item hers.
    const budget = row(0).locator('td[data-field="budget"]')
    await expect(budget).toHaveAttribute("data-locked", "")
    await expect(budget).toHaveAttribute("title", /^The "Budget" column is locked: only the people chosen for it edit it\./)
    await expect(row(0).locator('td[data-field="item"][data-locked]')).toHaveCount(0)
    await expect(page.locator('thead [data-column-locked="budget"]')).toHaveCount(1)
    // Sam's row: every cell rests locked, saying why; pressing one opens no editor.
    const theirs = row(1).locator('td[data-field="item"]')
    await expect(theirs).toHaveAttribute("title", /^This row is locked: only the person who added it, or the people in its "Owner" column, edit it\./)
    const box = row(1).getByRole("textbox", { name: "Item" })
    // The mouse clicks the cell's text box. A finger lands on the cell: on a touch screen the text box
    // ignores taps until it has the focus (cellFaces), which a locked cell never gives it.
    await press(size.touch ? theirs : box)
    await expect(box).not.toBeEditable()
    expect(server.writes.filter((w) => w.kind === "patch")).toEqual([])

    // Its record says so once, at the top, and takes no typing.
    const pageOf = (i: number) => page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(`/rows/${server.rows[i].id}/page`))
    const stagePage = pageOf(1)
    const record = await openRecord(page, size.touch, 2, "Stage")
    await expect(record.locator("[data-row-locked]")).toContainText("This row is locked")
    await expect(record.getByRole("textbox", { name: "Item" })).toHaveCount(0)
    // CR-621 L10: nor does it offer the row a page, though this stub's read says "edit" (V-1518's server says "comment").
    await stagePage
    await expect(record.getByLabel("Opening the row's page")).toHaveCount(0)
    await expect(record.getByRole("button", { name: /Write a page for this row/ })).toHaveCount(0)
    await press(record.getByRole("button", { name: "Close" }))
    await expect(record).toBeHidden()

    // A write the server refuses anyway (the rules changed since the page read them) shows its words.
    server.refusedBy = WORDS
    const own = await openRecord(page, size.touch, 1, "Booth")
    const title = own.getByRole("textbox", { name: "Item" })
    await expect(title).toBeEditable()
    // Her own row offers her its page.
    await expect(own.getByRole("button", { name: /Write a page for this row/ })).toBeVisible()
    await title.fill("Booth stand")
    await title.press("Tab")
    // Once, in the toasts: Radix also reads a new toast aloud for a second through a hidden copy outside
    // them, which a match over the whole page would count as a second toast.
    await expect(toast(page, WORDS)).toBeVisible({ timeout: 15_000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await close()
  })
}
