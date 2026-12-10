import { expect, test, type BrowserContext, type Locator, type Page, type Route } from "@playwright/test"

import { SAM, reviewShotInThemes } from "../stubbedApp"
import { TableServer } from "./tableServer"

// What changed since you last looked (claude-sheets-02). OneCamp's AI changed
// a cell for Sam from chat (the AI is stubbed: its change is the row's value
// and the server's answer about it, never a model). Opening the table marks
// that cell (a soft dusk tint and a dot, in both themes; pointing at it or
// focusing it says "Changed by AI for Sam Rivera · …"), and the header says
// "Changes since you looked (1)". Its list says who changed what, from what to
// what, and goes to the cell; opening it moves Sam's seen point to the newest
// change listed, and "Mark all seen" clears the marks. At 1280 on the grid,
// and at 390 with touch on the phone's list (more than four fields), where the
// list is a sheet with "Mark all seen" pinned in its foot. The changes'
// endpoints are answered here; everything else by the table's stub server.

const ROW = "00000000-0000-4000-8000-000000000000"
const NAME = "a1111111-2222-4333-8444-555555555555"
const STATUS = "b1111111-2222-4333-8444-555555555555"
const TODAY = new Date("2026-12-06T12:00:00Z")
const AT = new Date(TODAY.getTime() - 2 * 60_000).toISOString()

interface Seen {
  body: Record<string, unknown>
}

/** Answers what changed since Sam looked: one cell the AI changed for him, until he marks it all seen. */
async function answerChanges(page: Page, server: TableServer): Promise<Seen[]> {
  const seen: Seen[] = []
  let cleared = false
  const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) })
  await page.route(
    (url) => url.pathname.includes(`/tables/${server.id}/changes`),
    async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path.endsWith("/changes/seen")) {
        const body = (req.postDataJSON() ?? {}) as Record<string, unknown>
        seen.push({ body })
        // The point moves to the newest change Sam was shown (c1): what's after it is new, and nothing is.
        if (body.upto_set === "c1") cleared = true
        return json(route, { data: { seen_at: TODAY.toISOString() } })
      }
      if (path.endsWith("/changes/marks")) {
        return json(route, { data: cleared ? [] : [{ row_id: ROW, field: STATUS, actor_kind: "ai", actor_id: SAM.user_uuid, actor_name: SAM.user_full_name, at: AT }] })
      }
      const item = { change_set: "c1", seq: 1, kind: "edit", actor_kind: "ai", actor_id: SAM.user_uuid, actor_name: SAM.user_full_name, at: AT, row_id: ROW, change: { field: STATUS, before: "Open", after: "Paid" } }
      return json(route, { data: cleared ? { count: 0, items: [], more: false } : { count: 1, items: [item], more: false } })
    },
  )
  return seen
}

const devices = [
  { name: "1280", touch: false, options: { viewport: { width: 1280, height: 900 } } },
  { name: "390 with touch", touch: true, options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]

const fixClock = (context: BrowserContext) => context.clock.setFixedTime(TODAY)

/** The marked element's ::before (a grid cell) or ::after (a list's row): its content and the element's background. */
function markOf(el: Locator, pseudo: "::before" | "::after") {
  return el.evaluate((node, p) => ({ content: getComputedStyle(node, p).content, tint: getComputedStyle(node).backgroundImage }), pseudo)
}

for (const device of devices) {
  test(`at ${device.name}, what the AI changed is marked and listed, the list goes to the cell, and Mark all seen clears it`, async ({ browser }, testInfo) => {
    const fields = [
      { id: NAME, name: "Vendor", type: "text" },
      { id: STATUS, name: "Status", type: "text" },
      { id: "c1111111-2222-4333-8444-555555555555", name: "City", type: "text" },
      { id: "d1111111-2222-4333-8444-555555555555", name: "Owner", type: "text" },
      { id: "e1111111-2222-4333-8444-555555555555", name: "Notes", type: "text" },
    ]
    const server = new TableServer(fields, [{ [NAME]: "Acme", [STATUS]: "Paid" }, { [NAME]: "Birch", [STATUS]: "Open" }])
    const sam = await server.open(browser, testInfo, SAM, device.options, undefined, fixClock)
    const page = sam.page
    const press = (target: Locator) => (device.touch ? target.tap() : target.click())
    const seen = await answerChanges(page, server)
    await page.reload({ waitUntil: "domcontentloaded" })

    const chip = page.getByRole("button", { name: "Changes since you looked (1)" })
    await expect(chip).toBeVisible({ timeout: 30_000 })
    // The mark: on the grid the AI's cell, on the phone's list its row; Birch's row is not marked.
    const marked = device.touch ? page.locator(`li[data-row="${ROW}"]`) : page.locator(`tr[data-row="${ROW}"] > td[data-field="${STATUS}"]`)
    const plain = device.touch ? page.locator(`li[data-row="00000000-0000-4000-8000-000000000001"]`) : page.locator(`tr[data-row="00000000-0000-4000-8000-000000000001"] > td[data-field="${STATUS}"]`)
    const pseudo = device.touch ? "::after" : "::before"
    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme })
      await expect.poll(async () => (await markOf(marked, pseudo)).tint, { timeout: 15_000 }).toContain("gradient")
      expect((await markOf(marked, pseudo)).content).toBe('""')
      expect((await markOf(plain, pseudo)).tint).toBe("none")
    }
    // The list's row holds its dot: positioned, so the ::after sits on its own row, not on an ancestor (CR846 FIX 1).
    if (device.touch) expect(await marked.evaluate((n) => getComputedStyle(n).position)).not.toBe("static")
    if (!device.touch) {
      // Pointing at it says who changed it and when: never the colour alone.
      await marked.hover()
      await expect.poll(async () => (await markOf(marked, "::before")).content).toBe('"Changed by AI for Sam Rivera · 2m ago"')
    }
    await reviewShotInThemes(page, `tables-changes-marked-${device.touch ? "390" : "1280"}`)

    await press(chip)
    const list = page.getByRole("list", { name: "Changes since you looked" })
    await expect(list.getByText("AI for Sam Rivera changed Status from Open to Paid")).toBeVisible()
    await expect(list.getByText("Acme")).toBeVisible()
    // Opening the list is seeing it, up to its newest change.
    await expect.poll(() => seen.length).toBe(1)
    expect(seen[0].body).toEqual({ upto_set: "c1" })
    const markAll = page.getByRole("button", { name: "Mark all seen" })
    await expect(markAll).toBeVisible()
    if (device.touch) {
      // The sheet's foot is pinned: Mark all seen sits at the bottom of the screen.
      const box = await markAll.boundingBox()
      expect(box && box.y + box.height).toBeGreaterThan(844 - 120)
    }
    await reviewShotInThemes(page, `tables-changes-list-${device.touch ? "390" : "1280"}`)

    // Go to the cell: the list closes; the grid takes the focus to it, the phone opens the row's record.
    await press(list.getByRole("button", { name: "Go to Acme" }))
    await expect(list).toBeHidden()
    if (device.touch) await expect(page.locator("[data-record-panel]")).toBeVisible()
    else await expect(marked).toBeFocused({ timeout: 10_000 }).catch(async () => expect(marked.locator(":focus")).toHaveCount(1))
    // The visit keeps its marks after the list moved the seen point.
    expect((await markOf(marked, pseudo)).tint).toContain("gradient")
    if (device.touch) {
      await page.keyboard.press("Escape")
      await expect(page.locator("[data-record-panel]")).toBeHidden()
    }

    await press(chip)
    await press(page.getByRole("button", { name: "Mark all seen" }))
    await expect.poll(() => seen.length).toBe(2)
    // Up to the newest change the list showed, never the click's moment (MAIN R2).
    expect(seen[1].body).toEqual({ upto_set: "c1" })
    await expect(chip).toBeHidden()
    await expect.poll(async () => (await markOf(marked, pseudo)).tint).toBe("none")
    await sam.close()
  })
}
