import { expect, test, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test"

import { SAM, reviewShotInThemes } from "../stubbedApp"
import { toast, toastRegion } from "../toasts"
import { TableServer } from "./tableServer"

// Putting back from the Row Ledger (gsheets-collab-03, claude-sheets-02). A
// row's history puts the row, or one cell of it, back to how it was after an
// earlier change; the table's trash puts the whole table back to a time,
// reading first what would change, and saying how many rows go back before
// one write. Past the cap the server refuses before anything is written, and
// its reason (the limit, and what to do instead) is shown, with nothing sent.
// At 1280, and at 390 with touch, where both are sheets with their actions in
// a pinned footer. The put back endpoints are answered here; everything else
// by the table's stub server. Nothing reaches a server.

const ROW = "00000000-0000-4000-8000-000000000000"
const REFUSAL = "Over 20,000 changes since then to put back at once: pick a later time"
// Today, as the date picker opens on it: the day before is in its month.
const TODAY = new Date("2026-11-20T12:00:00")

interface PutBackAsk {
  path: string
  body: Record<string, unknown>
}

/** Answers a row's history and both put backs, ahead of the table's stub server (a route added later answers first). */
async function answerPutBack(page: Page, server: TableServer, opts: { refuse?: boolean } = {}): Promise<PutBackAsk[]> {
  const asks: PutBackAsk[] = []
  const at = (minutes: number) => new Date(TODAY.getTime() - minutes * 60_000).toISOString()
  const history = {
    items: [
      { change_set: "c3", kind: "edit", actor_kind: "person", actor_name: SAM.user_full_name, at: at(5), changes: [{ field: "item", before: "Q4 plan", after: "Q4 headcount" }] },
      { change_set: "c2", kind: "edit", actor_kind: "person", actor_name: SAM.user_full_name, at: at(60), changes: [{ field: "item", before: "Q4", after: "Q4 plan" }] },
      { change_set: "c1", kind: "create", actor_kind: "person", actor_name: SAM.user_full_name, at: at(120), changes: [{ event: "created" }, { field: "item", after: "Q4" }] },
    ],
    more: false,
  }
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
  await page.route(
    (url) => url.pathname.includes(`/tables/${server.id}/rows/`) && /\/(history|restore|restore-to)$/.test(url.pathname),
    async (route) => {
      const req = route.request()
      const full = new URL(req.url()).pathname
      // The API's own prefix, if any, comes off: paths are kept from /tables on.
      const path = full.slice(full.indexOf("/tables"))
      if (path.endsWith("/history")) return json(route, 200, { data: history })
      const body = (req.postDataJSON() ?? {}) as Record<string, unknown>
      asks.push({ path, body })
      if (path.endsWith("/restore-to")) {
        if (opts.refuse) return json(route, 400, { msg: REFUSAL })
        const counts = { rows: 3, rows_back: 1, rows_removed: 2, cells: 6, skipped: 0 }
        return json(route, 200, { data: body.preview ? { ...counts, preview: true } : { ...counts, change_set: "p2", operation: "o2" } })
      }
      return json(route, 200, { data: { change_set: "p1", rows: 1, rows_back: 0, rows_removed: 0, cells: 1, skipped: 0 } })
    },
  )
  return asks
}

const devices = [
  { name: "1280", touch: false, options: { viewport: { width: 1280, height: 900 } } },
  { name: "390 with touch", touch: true, options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]

const fixClock = (context: BrowserContext) => context.clock.setFixedTime(TODAY)

for (const device of devices) {
  test(`at ${device.name}, a row's history puts the row back to an earlier change, one write with its Undo`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Q4 headcount" }])
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const asks = await answerPutBack(page, server)

    const open = page.getByRole("button", { name: "Open row 1" })
    // With a mouse the row's open button shows on the row's hover only (group-hover), so the pointer goes over it first.
    if (!device.touch) await open.hover({ force: true })
    await press(open)
    await expect(page.locator("[data-record-panel]")).toBeVisible()
    const history = page.getByRole("region", { name: "History" })
    // The history is folded until it's asked for: opening it is what reads it.
    await press(history.getByRole("button", { name: "History" }))
    await expect(history.getByText("Q4 plan").first()).toBeVisible({ timeout: 30_000 })
    // The newest change is how the row is now: nothing to put back to there.
    const rowBack = history.getByRole("button", { name: "Put the row back to how it was after this change" })
    await expect(rowBack).toHaveCount(2)
    await reviewShotInThemes(page, `tables-restore-row-${device.touch ? "390" : "1280"}`)

    await press(rowBack.first())
    await expect.poll(() => asks.length).toBe(1)
    expect(asks[0].path).toBe(`/tables/${server.id}/rows/${ROW}/restore`)
    expect(asks[0].body).toEqual({ change_set: "c2" })
    // Read on the toast list (e2e/toasts): while the toast opens, Radix repeats its words outside it for about a second.
    await expect(toast(page, "Row put back")).toBeVisible()
    await expect(toastRegion(page).getByRole("button", { name: "Undo" })).toBeVisible()
    // With the toast up, the put back is still the one write: nothing more to it, and nothing to the table's rows.
    expect(asks).toHaveLength(1)
    expect(server.writes).toHaveLength(0)
    await sam.close()
  })

  test(`at ${device.name}, the table goes back to a time: what would change first, then that many rows in one write`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Q4 headcount" }])
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const asks = await answerPutBack(page, server)

    await openPutBackToTime(page, press)
    await pickYesterday(page, press)
    // The 3 rows are the 2 that go to the trash and the 1 that comes back: none was edited since, so no line counts them again.
    await expect(page.getByText("2 rows added since go to the trash.")).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText("1 row deleted since comes back.")).toBeVisible()
    await expect(page.getByText(/^[\d,]+ rows? changed since then/)).toHaveCount(0)
    expect(asks.map((a) => a.body.preview)).toEqual([true])
    const confirm = page.getByRole("button", { name: "Put back 3 rows" })
    if (device.touch) await expect(page.locator("[data-vaul-drawer][data-state='open']")).toHaveCount(1)
    await reviewShotInThemes(page, `tables-restore-time-${device.touch ? "390" : "1280"}`)

    await press(confirm)
    await expect.poll(() => asks.length).toBe(2)
    expect(asks[1].path).toBe(`/tables/${server.id}/rows/restore-to`)
    expect(asks[1].body.preview).toBeUndefined()
    expect(asks[1].body.at).toBe(asks[0].body.at)
    await expect(toastRegion(page).getByText(/^Table put back to /)).toBeVisible()
    // Its Undo is in the toast, where a phone can reach it (a phone has no Ctrl+Z).
    await expect(toastRegion(page).getByRole("button", { name: "Undo" })).toBeVisible()
    expect(asks).toHaveLength(2)
    await sam.close()
  })

  test(`at ${device.name}, a put back past the cap is refused with its reason, and nothing is written`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Q4 headcount" }])
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const asks = await answerPutBack(page, server, { refuse: true })

    await openPutBackToTime(page, press)
    await pickYesterday(page, press)
    await expect(page.getByRole("alert").filter({ hasText: REFUSAL })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("button", { name: "Put back", exact: true })).toBeDisabled()
    await reviewShotInThemes(page, `tables-restore-refused-${device.touch ? "390" : "1280"}`)
    // Only the preview was asked, and nothing was written.
    expect(asks.every((a) => a.body.preview === true)).toBe(true)
    expect(server.writes).toHaveLength(0)
    await sam.close()
  })
}

/** The table's trash, then its put back to a time: a manager's (the stub's reader manages the table). */
async function openPutBackToTime(page: Page, press: (target: Locator) => Promise<void>) {
  await press(page.getByRole("button", { name: "More", exact: true }))
  await press(page.getByRole("menuitem", { name: "Trash" }))
  await press(page.getByRole("button", { name: "Put the table back to a time" }))
  await expect(page.getByRole("group", { name: "Back to" })).toBeVisible({ timeout: 30_000 })
}

/** Yesterday, at the first time the list offers. */
async function pickYesterday(page: Page, press: (target: Locator) => Promise<void>) {
  const fields = page.getByRole("group", { name: "Back to" })
  await press(fields.getByRole("button", { name: /^Date/ }))
  const month = page.getByRole("grid").last()
  await expect(month).toBeVisible({ timeout: 30_000 })
  await press(month.locator("button").filter({ hasText: /^19$/ }).first())
  await expect(page.getByRole("grid")).toHaveCount(0)
  await press(fields.getByRole("button", { name: /^Time/ }))
  const times = page.getByRole("listbox", { name: "Time" })
  await expect(times).toBeVisible()
  await press(times.getByRole("option").first())
  await expect(times).toBeHidden()
}
