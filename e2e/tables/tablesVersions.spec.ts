import { expect, test, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test"

import { SAM, reviewShotInThemes } from "../stubbedApp"
import { toastRegion } from "../toasts"
import { TableServer } from "./tableServer"

// A table's named versions (gsheets-collab-03 item 3, B15): a name on a time of
// the Row Ledger. A manager finds them under the table's More menu, "Version
// history"; anyone else under the header's Trash button, "Versions". Whoever
// edits the rows names this moment; the one who named a version, or a manager,
// renames or deletes it; a manager puts the table back to one through the
// table's put back to a time, at the version's very time (microseconds kept),
// with the preview's counts first and one write with its Undo. At 1280, and at
// 390 with touch, where every overlay is a sheet with its actions in a pinned
// footer. The versions and the put back are answered here; everything else by
// the table's stub server. Nothing reaches a server.

const TODAY = new Date("2026-11-20T12:00:00")
// A version named to the microsecond, as B1 keeps it: a Date would send .123 and miss it.
const AT = "2026-11-20T09:00:00.123456Z"
const OTHER = "7d0c2b1a-0000-4000-8000-00000000000b"

interface Ask {
  method: string
  path: string
  body: Record<string, unknown>
}

/** Answers the table's versions and its put back to a time, ahead of the table's stub server. */
async function answerVersions(page: Page, server: TableServer): Promise<Ask[]> {
  const asks: Ask[] = []
  const list: Record<string, unknown>[] = [{ id: "v1", table_id: server.id, name: "Before the launch", at: AT, created_by: OTHER, created_at: AT, by_name: "Asha Rao" }]
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) })
  await page.route(
    (url) => url.pathname.includes(`/tables/${server.id}/versions`) || url.pathname.endsWith(`/tables/${server.id}/rows/restore-to`),
    async (route) => {
      const req = route.request()
      const full = new URL(req.url()).pathname
      const path = full.slice(full.indexOf("/tables"))
      const method = req.method()
      const body = (method === "GET" || method === "DELETE" ? {} : (req.postDataJSON() ?? {})) as Record<string, unknown>
      if (method !== "GET") asks.push({ method, path, body })
      if (path.endsWith("/restore-to")) {
        const counts = { rows: 3, rows_back: 0, rows_removed: 0, cells: 4, skipped: 0 }
        return json(route, 200, { data: body.preview ? { ...counts, preview: true } : { ...counts, change_set: "p3", operation: "o3" } })
      }
      const id = path.split("/versions/")[1]
      if (method === "GET") return json(route, 200, { data: { items: list, more: false } })
      if (method === "POST") {
        const made = { id: `v${list.length + 1}`, table_id: server.id, name: body.name, at: TODAY.toISOString(), created_by: SAM.user_uuid, created_at: TODAY.toISOString(), by_name: SAM.user_full_name }
        list.unshift(made)
        return json(route, 201, { data: made })
      }
      const i = list.findIndex((v) => v.id === id)
      if (i < 0) return json(route, 404, { msg: "version not found" })
      if (method === "PATCH") list[i] = { ...list[i], name: body.name }
      const [was] = method === "DELETE" ? list.splice(i, 1) : [list[i]]
      return json(route, 200, { data: was })
    },
  )
  return asks
}

const devices = [
  { name: "1280", touch: false, options: { viewport: { width: 1280, height: 900 } } },
  { name: "390 with touch", touch: true, options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]
const fixClock = (context: BrowserContext) => context.clock.setFixedTime(TODAY)
// The design look: the list, the trash with its switch back, naming a moment and a version's actions, at both widths in both themes (16 frames).
const shot = (name: string, touch: boolean) => `tables-versions-${name}-${touch ? "390" : "1280"}`

for (const device of devices) {
  test(`at ${device.name}, a manager names this moment and puts the table back to a version at its very time`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Q4 headcount" }])
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const asks = await answerVersions(page, server)
    await press(page.getByRole("button", { name: "More", exact: true }))
    await press(page.getByRole("menuitem", { name: "Version history" }))
    const history = page.getByRole("dialog", { name: "Version history" })
    await expect(history.getByText("Before the launch")).toBeVisible({ timeout: 30_000 })
    await reviewShotInThemes(page, shot("list", device.touch))

    // The footer's one button switches to the trash and back: "Trash" in the versions, "Versions" in the trash
    // (at 390 a full-width 44px action in the sheet's footer); the title names the part that shows.
    const toTrash = history.getByRole("button", { name: "Trash", exact: true })
    if (device.touch) {
      const box = (await toTrash.boundingBox())!
      expect(box.height).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeGreaterThan(300)
      await press(toTrash)
    } else {
      // A keyboard reaches it by Tab, and its focus stays on it after the switch.
      for (let i = 0; i < 30 && !(await toTrash.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab")
      await expect(toTrash).toBeFocused()
      await page.keyboard.press("Enter")
    }
    const trash = page.getByRole("dialog", { name: "Trash" })
    const toVersions = trash.getByRole("button", { name: "Versions", exact: true })
    await expect(trash.getByText("The trash is empty")).toBeVisible()
    await expect(trash.getByRole("button", { name: "Put the table back to a time" })).toBeVisible()
    // The tap leaves this same button easing back from its 0.96 press scale (phone.css), which boundingBox counts: read the settled size.
    if (device.touch) await expect.poll(async () => (await toVersions.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    else await expect(toVersions).toBeFocused()
    await reviewShotInThemes(page, shot("trash", device.touch))
    await press(toVersions)
    await expect(history.getByText("Before the launch")).toBeVisible()

    await press(page.getByRole("button", { name: "Name this moment" }))
    const naming = page.getByRole("dialog", { name: "Name this moment" })
    await naming.getByLabel("Name").fill("Launch day")
    await reviewShotInThemes(page, shot("name", device.touch))
    await press(naming.getByRole("button", { name: "Save" }))
    await expect.poll(() => asks.length).toBe(1)
    expect(asks[0]).toEqual({ method: "POST", path: `/tables/${server.id}/versions`, body: { name: "Launch day" } })
    await expect(history.getByText("Launch day")).toBeVisible()

    await press(page.getByRole("button", { name: "More for Before the launch" }))
    const sheet = page.getByRole("dialog", { name: "Before the launch" })
    await expect(sheet.getByRole("button", { name: "Put the table back to this version" })).toBeVisible()
    // On a phone the version's actions are a sheet over the list's sheet, never a popover.
    if (device.touch) await expect(page.locator("[data-vaul-drawer][data-state='open']")).toHaveCount(2)
    await reviewShotInThemes(page, shot("sheet", device.touch))
    await press(sheet.getByRole("button", { name: "Put the table back to this version" }))

    await expect(page.getByRole("button", { name: "Put back 3 rows" })).toBeVisible({ timeout: 30_000 })
    expect(asks[1]).toEqual({ method: "POST", path: `/tables/${server.id}/rows/restore-to`, body: { at: AT, preview: true } })
    await press(page.getByRole("button", { name: "Put back 3 rows" }))
    await expect.poll(() => asks.length).toBe(3)
    expect(asks[2].body).toEqual({ at: AT })
    await expect(toastRegion(page).getByText('Table put back to "Before the launch"')).toBeVisible()
    await expect(toastRegion(page).getByRole("button", { name: "Undo" })).toBeVisible()
    expect(server.writes).toHaveLength(0)
    await sam.close()
  })

  test(`at ${device.name}, an editor finds the versions in the trash, and changes only the one they named`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Q4 headcount" }])
    server.canManage = false
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const asks = await answerVersions(page, server)
    const trash = page.getByRole("button", { name: "Trash", exact: true })
    await expect(trash).toHaveAttribute("title", "Trash and versions")
    await press(trash)
    await press(page.getByRole("dialog", { name: "Trash" }).getByRole("button", { name: "Versions", exact: true }))
    const history = page.getByRole("dialog", { name: "Version history" })
    await expect(history.getByText("Before the launch")).toBeVisible({ timeout: 30_000 })
    // Asha named it: an editor has nothing to do to it.
    await expect(page.getByRole("button", { name: "More for Before the launch" })).toHaveCount(0)

    await press(page.getByRole("button", { name: "Name this moment" }))
    const naming = page.getByRole("dialog", { name: "Name this moment" })
    await naming.getByLabel("Name").fill("Mine")
    await press(naming.getByRole("button", { name: "Save" }))
    await expect(history.getByText("Mine")).toBeVisible()

    await press(page.getByRole("button", { name: "More for Mine" }))
    const sheet = page.getByRole("dialog", { name: "Mine" })
    await expect(sheet.getByRole("button", { name: "Put the table back to this version" })).toHaveCount(0)
    await press(sheet.getByRole("button", { name: "Rename" }))
    const renaming = page.getByRole("dialog", { name: "Rename version" })
    await renaming.getByLabel("Name").fill("Mine, before launch")
    await press(renaming.getByRole("button", { name: "Save" }))
    await expect(history.getByText("Mine, before launch")).toBeVisible()
    expect(asks[1]).toEqual({ method: "PATCH", path: `/tables/${server.id}/versions/v2`, body: { name: "Mine, before launch" } })

    await press(page.getByRole("button", { name: "More for Mine, before launch" }))
    await press(page.getByRole("dialog", { name: "Mine, before launch" }).getByRole("button", { name: "Delete" }))
    const confirm = page.getByRole("alertdialog")
    await expect(confirm).toContainText('Delete version "Mine, before launch"?')
    await expect(confirm).toContainText("every change stays in the table's history")
    await press(confirm.getByRole("button", { name: "Delete version", exact: true }))
    await expect.poll(() => asks.length).toBe(3)
    expect(asks[2]).toEqual({ method: "DELETE", path: `/tables/${server.id}/versions/v2`, body: {} })
    await expect(history.getByText("Mine, before launch")).toHaveCount(0)
    await expect(history.getByText("Before the launch")).toBeVisible()
    expect(server.writes).toHaveLength(0)
    await sam.close()
  })
}
