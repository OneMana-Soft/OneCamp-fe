import { expect, test, type Locator } from "@playwright/test"

import { SAM } from "../stubbedApp"
import { PRIYA, TableServer } from "./tableServer"

// Share on a table no one is chosen to edit (V-1459). A server sends who edits
// as people: null when no one is chosen (Go's empty slice), in the table's
// bundle and in its answer to a change, and the Share dialog crashed the whole
// page on it for every table manager. The stub sends null as such a server
// does: the dialog opens, Who can edit reads Only managers, choosing people
// starts from an empty list with the invite box, and inviting a person still
// adds them. At 1280 with a mouse and at 390 by touch. Nothing reaches a server.

const sizes = [
  { name: "at 1280", options: { viewport: { width: 1280, height: 800 } }, touch: false },
  { name: "at 390, by touch", options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, touch: true },
]

for (const size of sizes) {
  const press = (target: Locator) => (size.touch ? target.tap() : target.click())

  test(`${size.name}, Share opens on a table no one is chosen to edit, and choosing a person still works`, async ({ browser }, testInfo) => {
    const server = new TableServer([{ id: "item", name: "Item", type: "text" }], [{ item: "Booth" }])
    server.peopleAsNull = true
    server.editing = { general: "comment", people: [] }
    const crashes: string[] = []
    const { page, close } = await server.open(browser, testInfo, SAM, size.options)
    page.on("pageerror", (e) => crashes.push(e.message))
    // The invite box's people search, answered with Priya (a route added later answers first).
    await page.route(
      (url) => url.pathname.endsWith("/doc/searchUsers"),
      (route) => route.fulfill({ status: 200, json: { data: [PRIYA] } }),
    )

    await press(page.getByRole("button", { name: "Share" }))
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("Who can edit", { exact: true })).toBeVisible({ timeout: 30_000 })
    await expect(dialog.locator('[data-who-can-edit="managers"]')).toBeVisible()
    await expect(dialog.getByRole("button", { name: "Only managers" })).toBeVisible()

    await press(dialog.getByRole("button", { name: "Only managers" }))
    await press(page.getByRole("menuitem", { name: /^Only people I choose/ }))
    // Already at comment: choosing people sends nothing and opens the empty list under its invite box.
    const list = dialog.locator("[data-editing-people]")
    await expect(list).toBeVisible()
    await expect(list.locator("[data-share-row]")).toHaveCount(0)
    expect(server.editingAsks).toEqual([])

    const box = list.getByRole("combobox", { name: "Add people" })
    await press(box)
    await box.fill("pri")
    await press(dialog.getByRole("option", { name: /priya/i }))
    await press(dialog.getByRole("button", { name: "Invite" }))
    await expect.poll(() => server.editingAsks, { timeout: 15_000 }).toEqual([{ add: [PRIYA.user_uuid] }])
    await expect(list.locator("[data-share-row]")).toHaveCount(1)
    await expect(dialog.locator('[data-who-can-edit="people"]')).toBeVisible()

    await expect(page.getByText("Something broke on this page")).toHaveCount(0)
    expect(crashes.filter((m) => /Cannot read properties of (null|undefined)/.test(m))).toEqual([])
    await close()
  })
}
