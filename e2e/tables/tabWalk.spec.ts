import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test"

import { SAM, SHOT_THEMES, reviewShot } from "../stubbedApp"
import { TableServer } from "./tableServer"

// V-1152: in the grid, Tab moves the active cell, as Airtable's does. Tab from a cell went into that cell's own chips
// (a link cell's links, its Unlink and its "+") in the browser's order, because the grid had no Tab of its own: from the
// Launch budget's Task cell it landed on the "Record the produ..." chip, not the next cell. Now Tab goes to the next cell
// (Shift+Tab back), a row's end to the next row's first cell; in a cell being typed in it saves what was typed, as Enter
// does, and moves on; from the grid's last cell it lets the focus out. The chips are a cell's inside: Enter goes in to
// them, Escape comes back out. Each cell the focus reaches comes out from under the frozen column (V-1072), both ways
// and across the wrap. A phone's tap still edits a cell; a keyboard there walks the same.

const fields = [
  { id: "item", name: "Item", type: "text" },
  { id: "task", name: "Task", type: "relation", config: { relation_target: "task" } },
  { id: "cost", name: "Cost", type: "number" },
  { id: "stage", name: "Stage", type: "select", config: { options: [{ id: "o_todo000000", label: "To do" }] } },
  { id: "owner", name: "Owner", type: "text" },
  { id: "venue", name: "Venue", type: "text" },
  { id: "notes", name: "Notes", type: "text" },
  { id: "due", name: "Due", type: "date" },
  { id: "budget", name: "Budget", type: "number" },
]
const LAST = fields.length - 1
const CHIP = "Record the product video"
// A first press on a cell at rest is held till the grid's live cells land (DataTableGrid's hold), which on a
// loaded machine can outrun an expect's 5 s (CR-498's l.156 ruling): the first press waits as long as the rows do.
const FIRST_PRESS = 30_000
const rows = () => [
  { item: "Launch film", task: [{ id: "k_film", type: "task", label: CHIP }], cost: 1200, stage: "To do", owner: "Sam", venue: "Studio", notes: "Two takes", due: "2026-12-01", budget: 5000 },
  { item: "Booth", task: [{ id: "k_booth", type: "task", label: "Book the hall" }], cost: 300, owner: "Priya", venue: "Hall B", notes: "Power", budget: 900 },
  { item: "Badges", cost: 80, owner: "Ana", venue: "Desk", notes: "Lanyards", budget: 120 },
]

/** The cell the focus is in ("row:col"), or what holds the focus when that is no cell. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    const cell = el?.closest<HTMLElement>("[data-cell]") ?? el?.querySelector<HTMLElement>(":scope[data-cell-box] [data-cell]")
    if (cell && el?.closest("tbody")) return cell === el || el?.hasAttribute("data-cell-box") ? cell.dataset.cell : `inside ${cell.dataset.cell}`
    return `out: ${el?.tagName} ${el?.getAttribute("aria-label") ?? el?.textContent?.trim().slice(0, 30)} ${document.querySelector("[data-table-grid] table")?.contains(el) ? "in the table" : "past the table"}`
  })

/**
 * The focused cell sits whole beside the frozen column and inside the grid: never under the column, never cut off.
 * One wider than the room beside the frozen column (a phone's) shows its start there, as much of it as the room holds.
 */
async function expectBeside(page: Page, at: string) {
  const e = await page.evaluate((id) => {
    const td = document.querySelector(`[data-cell="${id}"]`)!.closest("td")!.getBoundingClientRect()
    return {
      frozen: document.querySelector("thead th[data-frozen-edge]")!.getBoundingClientRect().right,
      grid: document.querySelector("[data-table-grid]")!.getBoundingClientRect().right,
      left: td.left,
      right: td.right,
    }
  }, at)
  const room = e.grid - e.frozen
  const width = e.right - e.left
  expect(e.left, `cell ${at}'s left edge, against the frozen column's right`).toBeGreaterThanOrEqual(e.frozen - 0.5)
  if (width > room + 0.5) expect(e.left, `cell ${at} (${width} px wide, ${room} px of room) starts at the frozen column`).toBeLessThanOrEqual(e.frozen + 0.5)
  else expect(e.right, `cell ${at}'s right edge (${width} px wide, ${room} px of room), against the grid's`).toBeLessThanOrEqual(e.grid + 0.5)
}

/** Where the focus is against the grid's rows in the page's order: after them, before them, or in them. */
const sideOfRows = (page: Page) =>
  page.evaluate(() => {
    const rows = document.querySelector("[data-table-grid] tbody")!
    const el = document.activeElement!
    if (rows.contains(el)) return "in the rows"
    return rows.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING ? "after the rows" : "before the rows"
  })

async function shots(page: Page, name: string) {
  for (const theme of SHOT_THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await reviewShot(page, name, theme)
  }
  await page.emulateMedia({ colorScheme: "light" })
}

/** Walks row 0 from its link cell to its end on Tab, over the wrap and back on Shift+Tab, each cell beside the frozen column. */
async function walk(page: Page, start: string) {
  const tab = async (keys: string, to: string) => {
    await page.keyboard.press(keys)
    await expect.poll(() => focused(page), `${keys} to ${to}`).toBe(to)
    if (!to.endsWith(":0")) await expectBeside(page, to)
  }
  expect(await focused(page)).toBe(start)
  await tab("Tab", "0:2")
  await expect(page.getByRole("link", { name: CHIP })).not.toBeFocused()
  await shots(page, "tabWalk-chip")
  for (let c = 3; c <= LAST; c++) await tab("Tab", `0:${c}`)
  // The row's end goes on to the next row's first cell (frozen), and on from it out from under that column.
  await tab("Tab", "1:0")
  await tab("Tab", "1:1")
  await tab("Shift+Tab", "1:0")
  await tab("Shift+Tab", `0:${LAST}`)
  for (let c = LAST - 1; c >= 1; c--) await tab("Shift+Tab", `0:${c}`)
  // Back from the far right, the link cell stops beside the frozen column.
  await shots(page, "tabWalk-frozen")
}

test("at 1280 by keyboard, Tab walks a row past a link cell's chips and on to the next row, and Shift+Tab walks back out from under the frozen column", async ({ browser }, testInfo) => {
  const server = new TableServer(fields, rows())
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 1280, height: 900 } })
  const page = sam.page
  const cell = (at: string) => page.locator(`[data-cell="${at}"]`)
  await expect(cell("0:0")).toBeVisible({ timeout: 30_000 })
  await cell("0:0").click()
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page), "Tab from the first cell: the link cell itself, not its chip").toBe("0:1")
  await walk(page, "0:1")
  await sam.close()
})

test("at 1280 by keyboard, Tab saves a cell being typed in and moves on, Enter goes into a cell's chips and Escape back out, and the grid's ends let the focus out", async ({ browser }, testInfo) => {
  const server = new TableServer(fields, rows())
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 1280, height: 900 } })
  const page = sam.page
  const cell = (at: string) => page.locator(`[data-cell="${at}"]`)
  await expect(cell("0:0")).toBeVisible({ timeout: 30_000 })

  // Into the chips and back out.
  await cell("0:0").click()
  await page.keyboard.press("Tab")
  await page.keyboard.press("Enter")
  await expect(page.getByRole("link", { name: CHIP })).toBeFocused()
  await page.keyboard.press("ArrowRight")
  await expect(page.getByRole("button", { name: `Unlink ${CHIP}` })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect.poll(() => focused(page), "Escape from a chip: its cell").toBe("0:1")
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page)).toBe("0:2")

  // A cell being typed in: Tab saves it, as Enter does, and moves on.
  await cell("1:4").click()
  await page.keyboard.type("Priya Nair")
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page)).toBe("1:5")
  await expect.poll(() => server.rows[1].values.owner).toBe("Priya Nair")

  // The grid's last cell lets the focus out on Tab, its first on Shift+Tab: no keyboard trap. It goes on
  // to the page's next stop after the rows (the table's summary row), or its stop before them.
  await cell("2:0").click()
  for (let c = 1; c <= LAST; c++) await page.keyboard.press("Tab")
  await expect.poll(() => focused(page)).toBe(`2:${LAST}`)
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page), "Tab from the last cell").toMatch(/^out: /)
  expect(await sideOfRows(page), "Tab from the last cell").toBe("after the rows")
  await cell("0:0").click()
  await page.keyboard.press("Shift+Tab")
  await expect.poll(() => focused(page), "Shift+Tab from the first cell").toMatch(/^out: /)
  expect(await sideOfRows(page), "Shift+Tab from the first cell").toBe("before the rows")
  await sam.close()
})

test("at 390 by touch and a keyboard, a tap still edits a cell; Tab saves it and walks the row past the chips, each cell beside the frozen column", async ({ browser }, testInfo) => {
  const server = new TableServer(fields, rows())
  // A phone shows a table of more than four fields as a list of rows (listByDefault): this one's grid, as its display can choose.
  const asGrid = (context: BrowserContext) =>
    context.addInitScript((id) => localStorage.setItem(`onecamp:tableDisplay:${id}`, JSON.stringify({ list: false })), server.id)
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, undefined, asGrid)
  const page = sam.page
  const td = page.locator('tbody tr[data-index="0"] > td[data-kind]').first()
  await expect(td).toContainText("Launch film", { timeout: 30_000 })
  // One tap edits the cell, as before.
  await td.tap()
  const box = td.locator("[data-cell]")
  await expect(box).toBeFocused({ timeout: FIRST_PRESS })
  await expect(box).not.toHaveAttribute("readonly")
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.type("Launch film, cut 2")
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page), "Tab from the cell typed in: the link cell itself").toBe("0:1")
  await expect.poll(() => server.rows[0].values.item).toBe("Launch film, cut 2")
  await walk(page, "0:1")
  await sam.close()
})

// V-1368: one Enter on a cell at rest that is itself a button (a select, a date) opens its picker, the focus in it. At 1280 it
// opened none: the key went by, the browser's click brought the cell to life, and the cell the mouse had pressed, drawn anew at
// rest under the resting mouse, came back to life over it, so the picker went and the focus fell to the page. A phone's tap
// leaves no mouse on a cell, so 390 opened it; it is walked there too.
const pickers = [
  { at: "0:3", picker: "listbox", name: "select" },
  { at: "0:7", picker: "grid", name: "date" },
] as const

/** The cell at `at`: at rest or live, its own picker (the pane its button controls) shown, and where the focus is. */
const pickerState = (page: Page, at: string, picker: string) =>
  page.evaluate(
    ([id, role]) => {
      const cell = document.querySelector<HTMLElement>(`[data-cell="${id}"]`)
      const pane = cell && document.getElementById(cell.getAttribute("aria-controls") ?? "")
      const shown = pane?.querySelector(`[role="${role}"]`)?.getBoundingClientRect()
      const el = document.activeElement
      const focus = el === document.body ? "the page" : pane?.contains(el) ? "in its picker" : el === cell ? "on the cell" : `${el?.tagName} ${el?.getAttribute("aria-label") ?? ""}`
      return { rest: !!cell?.hasAttribute("data-rest"), picker: !!shown && shown.width > 0 && shown.height > 0, focus }
    },
    [at, picker],
  )

/** From the first cell (pressed), Tab to a select's and a date's cell at rest: ONE Enter opens its picker, the focus in it, and it stays; Escape comes back to the cell. */
async function enterOpens(page: Page, pressFirst: () => Promise<void>, shotName: string) {
  for (const { at, picker, name } of pickers) {
    await pressFirst()
    await expect.poll(() => focused(page), { message: "the first cell, pressed", timeout: FIRST_PRESS }).toBe("0:0")
    const col = Number(at.split(":")[1])
    for (let c = 1; c <= col; c++) {
      await page.keyboard.press("Tab")
      await expect.poll(() => focused(page), `Tab to 0:${c}`).toBe(`0:${c}`)
    }
    await expect(page.locator(`[data-cell="${at}"]`), `the ${name} cell, at rest before the Enter`).toHaveAttribute("data-rest", "")
    await page.keyboard.press("Enter")
    const open = { rest: false, picker: true, focus: "in its picker" }
    await expect.poll(() => pickerState(page, at, picker), { message: `ONE Enter on the ${name} cell at rest`, timeout: 10_000 }).toEqual(open)
    // It stays: the mouse's cell, drawn anew under it a frame later, took the cell back.
    await page.waitForTimeout(1000)
    expect(await pickerState(page, at, picker), `the ${name} cell's picker a second after the Enter`).toEqual(open)
    await shots(page, `${shotName}-${name}`)
    await page.keyboard.press("Escape")
    await expect.poll(() => focused(page), `Escape from the ${name} cell's picker: the cell`).toBe(at)
  }
}

test("at 1280 by keyboard, one Enter on a select's or a date's cell at rest opens its picker, the focus in it, with the mouse resting on the cell it pressed", async ({ browser }, testInfo) => {
  const server = new TableServer(fields, rows())
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 1280, height: 900 } })
  const page = sam.page
  const first = page.locator('[data-cell="0:0"]')
  await expect(first).toBeVisible({ timeout: 30_000 })
  await enterOpens(page, () => first.click(), "tabWalk-enter-1280")
  await sam.close()
})

test("at 390 by touch and a keyboard, one Enter on a select's or a date's cell at rest opens its picker, the focus in it, as before", async ({ browser }, testInfo) => {
  const server = new TableServer(fields, rows())
  // A phone shows a table of more than four fields as a list of rows (listByDefault): this one's grid, as its display can choose.
  const asGrid = (context: BrowserContext) =>
    context.addInitScript((id) => localStorage.setItem(`onecamp:tableDisplay:${id}`, JSON.stringify({ list: false })), server.id)
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, undefined, asGrid)
  const page = sam.page
  const td = page.locator('tbody tr[data-index="0"] > td[data-kind]').first()
  await expect(td).toContainText("Launch film", { timeout: 30_000 })
  await enterOpens(page, () => td.tap(), "tabWalk-enter-390")
  await sam.close()
})

// CR-498 LOW-2: Tab passes a reader's checkbox, which takes no focus, by the grid's word on that cell, not by asking the page
// for its box: a row the grid hasn't drawn yet (it draws a dozen rows past the view) has none. Scrolled so the focused row is
// the first drawn, Shift+Tab goes over the row above's Paid box to its Item; it went to the box, whose focus does nothing.
const readerFields = [
  { id: "item", name: "Item", type: "text" },
  { id: "paid", name: "Paid", type: "checkbox" },
]
const readerRows = () => Array.from({ length: 120 }, (_, i) => ({ item: `Order ${i + 1}`, paid: i % 2 === 0 }))

async function backIntoRowNotDrawn(page: Page, press: (td: Locator) => Promise<void>) {
  const cell = (at: string) => page.locator(`[data-cell="${at}"]`)
  await expect(cell("5:0")).toBeVisible({ timeout: 30_000 })
  await expect(cell("5:1")).toBeDisabled()
  // The cell as a whole: a phone's tap selects it by its box, which holds the text box (a tap there never reaches it).
  await press(page.locator('tbody tr[data-index="5"] > td[data-kind]').first())
  await expect.poll(() => focused(page), { message: "the reader's Item cell, pressed", timeout: FIRST_PRESS }).toBe("5:0")
  // Down, a few pixels at a time, until row 4 is out of the page and row 5, focused, is the first row drawn.
  const grid = page.locator("[data-table-grid]")
  for (let i = 0; i < 400 && (await cell("4:0").count()) > 0; i++) await grid.evaluate((el) => el.scrollBy(0, 6))
  await expect(cell("4:1")).toHaveCount(0)
  await expect.poll(() => focused(page), "row 5's Item, still focused, the first row drawn").toBe("5:0")
  await page.keyboard.press("Shift+Tab")
  await expect.poll(() => focused(page), "Shift+Tab over row 4's Paid box, not drawn when pressed, to its Item").toBe("4:0")
  await page.keyboard.press("Tab")
  await expect.poll(() => focused(page), "Tab over it again, drawn now, back to row 5").toBe("5:0")
}

test("at 1280 by keyboard, a reader's Tab passes a checkbox in a row not drawn yet, as in a drawn one", async ({ browser }, testInfo) => {
  const server = new TableServer(readerFields, readerRows())
  server.canEdit = false
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 1280, height: 900 } })
  await backIntoRowNotDrawn(sam.page, (td) => td.click())
  await sam.close()
})

test("at 390 by touch and a keyboard, a reader's Tab passes a checkbox in a row not drawn yet, as in a drawn one", async ({ browser }, testInfo) => {
  const server = new TableServer(readerFields, readerRows())
  server.canEdit = false
  const sam = await server.open(browser, testInfo, SAM, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await backIntoRowNotDrawn(sam.page, (td) => td.tap())
  await sam.close()
})
