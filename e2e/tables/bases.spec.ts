import { expect, test, type Locator, type Page, type Request, type TestInfo, type Browser } from "@playwright/test"

import { SAM, reviewShotInThemes, withStatus } from "../stubbedApp"
import { toast } from "../toasts"
import { TableServer } from "./tableServer"

// airtable-17: tables grouped in bases, each with its own home, audience and
// snapshots, and a table's record templates. The list groups each table under
// its base, a switcher shows one; a base's home holds its tables, a short
// guide and its menu; closing a base to the workspace says what it closes and
// asks first; a snapshot's restore shows what comes back before it writes;
// Move to base says what a move closes; New row starts from a template, and a
// manager keeps a record as one. Every call is answered here, as business/Base
// and business/DataTable answer them; nothing reaches a server. Each at 1280
// and at 390 with touch, shot in light and dark when SHOTS_DIR is set.

const TABLES = "7ab1e5ba-5e00-4000-8000-000000000001"
const LAUNCH = "5b0c1d2e-0000-4000-8000-0000000000aa"
const VENDORS = "0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6"

const fields = [
  { id: "item", name: "Item", type: "text" },
  { id: "stage", name: "Stage", type: "select", config: { options: [{ id: "o_todo000000", label: "To do" }, { id: "o_done000000", label: "Done" }] } },
]

/** A close's 409 in business/Base's words: it counts what it shuts who out of, and names no table. */
const CLOSES = "This closes 1 table to everyone in the workspace but the base's owner and admins, and 1 private table of 1 member to the member who made them: confirm to go on"
/** What the sheet says of it: words from the 409's counts (BaseSheets closeWords), not the server's sentence. */
const ASKS = "Others lose 2 tables: the workspace stops seeing the ones shown to it, and 1 person loses the private ones they made. Only the base's owner and admins keep them."

/** The bases as business/Base answers them: GET /bases, a base's home, its share, its snapshots and their restore. */
class BaseServer {
  readonly asks: { method: string; path: string; body: Record<string, unknown> }[] = []
  private readonly items = [
    { id: TABLES, name: "Tables", visibility: "workspace", general_level: "edit", created_at: "", updated_at: "", tables: 1, mine: false, can_add: true, can_change: false, is_default: true },
    { id: LAUNCH, name: "Launch", icon: "🚀", visibility: "workspace", general_level: "edit", created_by: SAM.user_uuid, created_at: "", updated_at: "", tables: 1, mine: true, can_add: true, can_change: true },
  ]
  constructor(private readonly tables: TableServer) {}

  readonly answer = (url: URL, request: Request) => {
    const parts = url.pathname.slice(url.pathname.indexOf("/bases")).split("/").filter(Boolean)
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
    const method = request.method()
    if (method === "POST") this.asks.push({ method, path: parts.slice(2).join("/"), body })
    if (parts.length === 1) return { data: this.items }
    const item = this.items.find((b) => b.id === parts[1])
    if (!item) return withStatus(404, { msg: "base not found" })
    if (parts.length === 2) {
      const all: { id: string; name: string; base_id?: string }[] = [{ id: this.tables.id, name: this.tables.name, base_id: this.tables.baseId }, ...this.tables.others]
      const inIt = all.filter((t) => (t.base_id ?? TABLES) === item.id).map((t) => ({ id: t.id, name: t.name, visibility: "workspace", created_by: SAM.user_uuid, created_at: "", updated_at: "", base_id: item.id, can_manage: true }))
      return { data: { ...item, table_list: inIt } }
    }
    if (parts[2] === "update") {
      // Closing it while the workspace opens its tables answers what it closes until it is sent again with confirm.
      if (body.visibility === "private" && item.visibility === "workspace" && !body.confirm) return withStatus(409, { msg: CLOSES, loses: { workspace: true, maker: true, tables: 2, makers: 1 } })
      Object.assign(item, { visibility: body.visibility ?? item.visibility, general_level: body.general_level ?? item.general_level })
      return { data: item }
    }
    if (parts[2] === "snapshots" && parts.length === 3) {
      if (method === "POST") return withStatus(201, { data: { id: "s-2", name: body.name, at: new Date().toISOString(), created_by: SAM.user_uuid, tables: 1, skipped: 1 } })
      return { data: [{ id: "s-1", name: "Before Q3", at: new Date(Date.now() - 3_600_000).toISOString(), created_by: SAM.user_uuid, by_name: SAM.user_full_name, tables: 2 }] }
    }
    if (parts[4] === "restore") {
      const preview = body.preview === true
      const result = (rows: number, back: number, removed: number, cells: number) => ({ rows, rows_back: back, rows_removed: removed, cells, skipped: 0, ...(preview ? { preview: true } : { change_set: "c0000009" }) })
      return {
        data: {
          tables: [
            { table_id: this.tables.id, name: this.tables.name, result: result(3, 2, 1, 0) },
            { table_id: VENDORS, name: "Vendors", result: result(2, 0, 0, 4) },
          ],
          skipped: 1,
          ...(preview ? { preview: true } : {}),
        },
      }
    }
    return withStatus(404, { msg: "Not in this test" })
  }
}

async function openList(browser: Browser, testInfo: TestInfo, phone: boolean, path = "/app/tables") {
  const tables = new TableServer(fields, [{ item: "Booth", stage: "To do" }])
  tables.others = [{ id: VENDORS, name: "Vendors", base_id: LAUNCH }]
  const bases = new BaseServer(tables)
  tables.answers = { "/bases": bases.answer }
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL || "http://localhost:3001"),
    ...(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : { viewport: { width: 1280, height: 900 } }),
  })
  const page = await context.newPage()
  await tables.attach(page, testInfo, SAM)
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const press = (target: Locator) => (phone ? target.tap() : target.click())
  return { tables, bases, page, press, close: () => context.close() }
}

/** The first row's record, from its gutter: at 1280 its open button shows under the pointer on its row, so the pointer goes there first. */
async function openRow(page: Page, phone: boolean) {
  const first = page.locator("tbody tr[data-row]").first()
  await expect(first).toContainText("Booth", { timeout: 60_000 })
  const open = page.getByRole("button", { name: "Open row 1" })
  if (phone) return open.tap()
  const box = await first.boundingBox()
  if (!box) throw new Error("no first row")
  await page.mouse.move(box.x + Math.min(24, box.width / 2), box.y + box.height / 2, { steps: 4 })
  await open.click()
}

const widthOf = (phone: boolean) => (phone ? "390 with touch" : "1280")
const shot = (page: Page, name: string) => reviewShotInThemes(page, name)

for (const phone of [false, true]) {
  test(`at ${widthOf(phone)}, the list groups tables by base, one base at a time from the switcher, and opens a base's home`, async ({ browser }, testInfo) => {
    const { tables, page, press, close } = await openList(browser, testInfo, phone)
    const switcher = page.getByRole("group", { name: "Bases" })
    await expect(switcher).toBeVisible({ timeout: 60_000 })
    const tablesBase = page.locator(`[data-base-group="${TABLES}"]`)
    const launch = page.locator(`[data-base-group="${LAUNCH}"]`)
    await expect(tablesBase.getByRole("link", { name: new RegExp(tables.name) })).toBeVisible()
    await expect(launch.getByRole("link", { name: /Vendors/ })).toBeVisible()
    await expect(tablesBase.getByRole("link", { name: /Vendors/ })).toHaveCount(0)
    await expect(launch.getByText("Everyone can add")).toBeVisible()
    await expect(launch.getByText("1 table", { exact: true })).toBeVisible()
    await shot(page, "bases-list")

    await press(switcher.getByRole("button", { name: /Launch/ }))
    await expect(switcher.getByRole("button", { name: /Launch/ })).toHaveAttribute("aria-pressed", "true")
    await expect(tablesBase).toHaveCount(0)
    await expect(launch.getByRole("link", { name: /Vendors/ })).toBeVisible()

    await press(page.getByRole("button", { name: "Open Launch" }))
    await expect(page).toHaveURL(new RegExp(`[?&]base=${LAUNCH}`))
    const home = page.getByRole("dialog", { name: "Launch" })
    await expect(home.getByRole("group", { name: "Base actions" })).toBeVisible({ timeout: 60_000 })
    await expect(home.locator("[data-base-guide]")).toBeVisible()
    await expect(home.getByRole("region", { name: "Tables in this base" }).getByText("Vendors")).toBeVisible()
    // The Launch base holds a table: nothing offers to delete it.
    await expect(home.getByRole("button", { name: /Delete/ })).toHaveCount(0)
    await shot(page, "base-home")
    await close()
  })

  test(`at ${widthOf(phone)}, closing a base to the workspace says what it closes and asks before it does`, async ({ browser }, testInfo) => {
    const { bases, page, press, close } = await openList(browser, testInfo, phone, `/app/tables?base=${LAUNCH}`)
    const home = page.getByRole("dialog", { name: "Launch" })
    await press(home.getByRole("button", { name: /Share/ }))
    const share = page.getByRole("dialog", { name: "Share “Launch”" })
    // Each audience is a card round a hidden radio: a person presses the card's words.
    await press(share.getByText("Only you", { exact: true }))
    await expect(share.getByRole("radio", { name: /Only you/ })).toBeChecked()
    await press(share.getByRole("button", { name: "Save" }))
    await expect(share.getByText(ASKS)).toBeVisible()
    await expect(share.getByText(CLOSES)).toHaveCount(0)
    expect(bases.asks.map((a) => a.body)).toEqual([{ visibility: "private", general_level: "edit" }])
    await shot(page, "base-share-loses")
    await press(share.getByRole("button", { name: "Make it private" }))
    await expect.poll(() => bases.asks.length).toBe(2)
    expect(bases.asks[1].body).toEqual({ visibility: "private", general_level: "edit", confirm: true })
    await close()
  })

  test(`at ${widthOf(phone)}, a snapshot restores only after its preview, which writes nothing, and a new one is taken by name`, async ({ browser }, testInfo) => {
    const { bases, page, press, close } = await openList(browser, testInfo, phone, `/app/tables?base=${LAUNCH}`)
    const home = page.getByRole("dialog", { name: "Launch" })
    await press(home.getByRole("button", { name: /Snapshots/ }))
    const snaps = page.getByRole("dialog", { name: "Snapshots" })
    await expect(snaps.getByText("Before Q3")).toBeVisible({ timeout: 30_000 })

    await snaps.getByRole("textbox", { name: "Snapshot name" }).fill("Before the launch")
    await press(snaps.getByRole("button", { name: "Take" }))
    await expect(toast(page, "Snapshot “Before the launch” taken")).toBeVisible()
    await expect(toast(page, "1 table you can only view was left out.")).toBeVisible()
    expect(bases.asks.map((a) => [a.path, a.body])).toEqual([["snapshots", { name: "Before the launch" }]])
    await shot(page, "base-snapshots")

    await press(snaps.getByRole("button", { name: "Restore Before Q3" }))
    const restore = page.getByRole("dialog", { name: "Restore “Before Q3”?" })
    await expect(restore.getByText("Restores 5 rows in 2 tables")).toBeVisible()
    await expect(restore.getByText(/Columns stay as they are now/)).toBeVisible()
    await expect(restore.getByText("1 table you don't manage stays as it is.")).toBeVisible()
    expect(bases.asks.slice(1).map((a) => a.body)).toEqual([{ preview: true }])
    await shot(page, "base-restore-preview")
    await press(restore.getByRole("button", { name: "Restore", exact: true }))
    await expect(toast(page, "Restored 5 rows in 2 tables")).toBeVisible()
    expect(bases.asks.slice(1).map((a) => a.body)).toEqual([{ preview: true }, {}])
    await close()
  })

  test(`at ${widthOf(phone)}, Move to base says what the move closes, and moves on confirm`, async ({ browser }, testInfo) => {
    const { tables, page, press, close } = await openList(browser, testInfo, phone)
    tables.moveLoses = { workspace: true }
    await expect(page.getByRole("group", { name: "Bases" })).toBeVisible({ timeout: 60_000 })
    // At 1280 a row's More shows under the pointer on its row: the pointer goes there first.
    if (!phone) await page.getByRole("link", { name: new RegExp(tables.name) }).hover()
    await press(page.getByRole("button", { name: `More for ${tables.name}` }))
    await press(page.getByRole("menuitem", { name: "Move to base…" }))
    const move = page.getByRole("dialog", { name: `Move “${tables.name}”` })
    await expect(move.getByRole("radio", { name: /Launch/ })).toHaveAttribute("aria-checked", "true")
    await expect(move.getByRole("radio")).toHaveCount(1)
    await press(move.getByRole("button", { name: "Move", exact: true }))
    await expect(move.getByText("People in the workspace who open it today won't see it in “Launch”.")).toBeVisible()
    await shot(page, "base-move-loses")
    await press(move.getByRole("button", { name: "Move anyway" }))
    await expect(toast(page, "Moved to “Launch”")).toBeVisible()
    expect(tables.moves).toEqual([{ base_id: LAUNCH }, { base_id: LAUNCH, confirm: true }])
    await expect(page.locator(`[data-base-group="${LAUNCH}"]`).getByRole("link", { name: new RegExp(tables.name) })).toBeVisible()
    await close()
  })

  test(`at ${widthOf(phone)}, a table whose base was deleted comes back only into a base its restorer picks`, async ({ browser }, testInfo) => {
    const { tables, page, press, close } = await openList(browser, testInfo, phone)
    tables.trash.push({ table: { id: "t-gone", name: "Old plans", visibility: "workspace", created_by: SAM.user_uuid, created_at: "", updated_at: "", deleted_at: new Date().toISOString() } })
    tables.baseDeleted.add("t-gone")
    await expect(page.getByRole("group", { name: "Bases" })).toBeVisible({ timeout: 60_000 })
    await press(page.getByRole("button", { name: "Trash", exact: true }))
    const trash = page.getByRole("dialog", { name: "Trash" })
    await press(trash.getByRole("button", { name: "Restore Old plans" }))
    const pick = trash.getByRole("region", { name: "Restore “Old plans” into a base" })
    await expect(pick.getByText("“Old plans”: Its base was deleted. Pick a base to restore it into.")).toBeVisible()
    await expect(pick.getByRole("button", { name: /Launch/ })).toBeVisible()
    await shot(page, "trash-pick-base")
    await press(pick.getByRole("button", { name: /Launch/ }))
    await expect(toast(page, "Restored “Old plans”")).toBeVisible()
    expect(tables.tableRestores).toEqual([{ id: "t-gone", body: {} }, { id: "t-gone", body: { base_id: LAUNCH } }])
    await close()
  })

  test(`at ${widthOf(phone)}, New row starts from a record template, and a manager renames one and keeps a record as one`, async ({ browser }, testInfo) => {
    const server = new TableServer(fields, [{ item: "Booth", stage: "To do" }])
    server.rowTemplates = [{ id: "7e000000-0000-4000-8000-000000000001", name: "Weekly check-in", cells: { item: "Check-in", stage: "To do" }, position: 0 }]
    const sam = await server.open(browser, testInfo, SAM, phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {})
    const page = sam.page
    const press = (target: Locator) => (phone ? target.tap() : target.click())

    await press(page.getByRole("button", { name: "Row templates" }))
    const sheet = page.getByRole("dialog", { name: "New row from a template" })
    await expect(sheet.getByRole("button", { name: /Weekly check-in/ })).toBeVisible({ timeout: 30_000 })
    await shot(page, "row-templates")
    await press(sheet.getByRole("button", { name: /Weekly check-in/ }))
    await expect(sheet).toHaveCount(0)
    await expect.poll(() => server.rows.length).toBe(2)
    expect(server.templateAsks).toEqual([{ path: "7e000000-0000-4000-8000-000000000001/use", body: {} }])
    await expect(page.getByText("Check-in", { exact: true }).first()).toBeVisible()

    await press(page.getByRole("button", { name: "Row templates" }))
    await press(page.getByRole("button", { name: "Manage templates" }))
    const manage = page.getByRole("dialog", { name: "Manage templates" })
    const rename = manage.getByRole("textbox", { name: "Name of Weekly check-in" })
    await rename.fill("Weekly sync")
    await rename.blur()
    await expect.poll(() => server.rowTemplates[0].name).toBe("Weekly sync")
    await shot(page, "row-templates-manage")
    await press(manage.getByRole("button", { name: "Close" }).last())
    await expect(manage).toHaveCount(0)

    await openRow(page, phone)
    const record = page.getByRole("dialog", { name: "Booth, a row of Deals" })
    await expect(record).toBeVisible({ timeout: 30_000 })
    if (phone) {
      await press(record.getByRole("button", { name: "More for this row" }))
      await press(page.getByRole("menuitem", { name: "Save as a template" }))
    } else {
      await press(record.getByRole("button", { name: "Save as a template" }))
    }
    const save = page.getByRole("dialog", { name: "Save as a template" })
    await save.getByRole("textbox", { name: "Template name" }).fill("Booth again")
    await shot(page, "row-template-save")
    await press(save.getByRole("button", { name: "Save template" }))
    await expect(toast(page, "Saved “Booth again” as a template")).toBeVisible()
    expect(server.rowTemplates.map((t) => [t.name, t.cells])).toEqual([
      ["Weekly sync", { item: "Check-in", stage: "To do" }],
      ["Booth again", expect.objectContaining({ item: "Booth" })],
    ])
    await sam.close()
  })

  test(`at ${widthOf(phone)}, one who edits the rows but doesn't manage the table uses templates, and is offered nothing to change`, async ({ browser }, testInfo) => {
    const server = new TableServer(fields, [{ item: "Booth", stage: "To do" }])
    server.canManage = false
    server.rowTemplates = [{ id: "7e000000-0000-4000-8000-000000000001", name: "Weekly check-in", cells: { item: "Check-in" }, position: 0 }]
    const sam = await server.open(browser, testInfo, SAM, phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } : {})
    const page = sam.page
    const press = (target: Locator) => (phone ? target.tap() : target.click())
    await press(page.getByRole("button", { name: "Row templates" }))
    const sheet = page.getByRole("dialog", { name: "New row from a template" })
    await expect(sheet.getByRole("button", { name: /Weekly check-in/ })).toBeVisible({ timeout: 30_000 })
    await expect(sheet.getByRole("button", { name: "Manage templates" })).toHaveCount(0)
    await press(sheet.getByRole("button", { name: "Close" }).last())
    await openRow(page, phone)
    const record = page.getByRole("dialog", { name: "Booth, a row of Deals" })
    await expect(record).toBeVisible({ timeout: 30_000 })
    if (phone) {
      await press(record.getByRole("button", { name: "More for this row" }))
      await expect(page.getByRole("menuitem", { name: "Copy a link to this row" })).toBeVisible()
      await expect(page.getByRole("menuitem", { name: "Save as a template" })).toHaveCount(0)
    } else {
      await expect(record.getByRole("button", { name: "Save as a template" })).toHaveCount(0)
    }
    await sam.close()
  })
}
