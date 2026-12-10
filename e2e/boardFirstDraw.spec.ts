import { expect, test, type Page } from "@playwright/test"
import { finger } from "./finger"
import { openBoard } from "./boardOpen"

// A first shape on an empty board (whiteboard row miro-01). The board offers its templates on a card in the middle of
// the canvas; with the rectangle picked, a drag that began in the middle met the card and drew nothing, with no word
// why. A drawing tool in hand, the card steps aside, so the drag draws; the collaboration server is the spec's own fake.

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
const COMPUTER = { viewport: { width: 1280, height: 860 } }

/** Two frames: what a picked tool changes has been drawn before the hand moves. */
const frames = (page: Page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

for (const phone of [false, true]) {
  for (const theme of ["light", "dark"] as const) {
    test.describe(`${phone ? "390 touch" : "1280"}, ${theme}`, () => {
      test.use(phone ? PHONE : COMPUTER)

      test("on an empty board, the rectangle picked and dragged from the middle of the canvas draws a rectangle", async ({ page }) => {
        const board = await openBoard(page, { elements: [], theme })
        const card = page.locator("[data-empty-canvas]")
        await expect(card.getByText("Start with a template")).toBeVisible({ timeout: 10_000 })

        // The rectangle, as each hand picks it: its button in the tool row.
        const tool = page.locator('label:has([data-testid="toolbar-rectangle"])')
        if (phone) await tool.tap()
        else await tool.click()
        await expect(page.locator('[data-testid="toolbar-rectangle"]')).toBeChecked()
        await frames(page)

        // A drag from the canvas's middle, where the card stood.
        const from = { x: board.x + board.width / 2, y: board.y + board.height / 2 }
        const to = { x: from.x + 90, y: from.y + 70 }
        if (phone) {
          // At a finger's pace, a move a frame, and the finger rests before it lifts (a lift mid-move is a fling).
          const f = await finger(page)
          await f.down(from.x, from.y)
          for (let i = 1; i <= 8; i++) {
            await f.move(from.x + ((to.x - from.x) * i) / 8, from.y + ((to.y - from.y) * i) / 8)
            await page.waitForTimeout(16)
          }
          await page.waitForTimeout(150)
          await f.up()
        } else {
          await page.mouse.move(from.x, from.y)
          await page.mouse.down()
          await page.mouse.move(to.x, to.y, { steps: 8 })
          await page.mouse.up()
        }

        // The rectangle is on the board, for everyone, and the card has gone: the board isn't empty now.
        const rectangles = () => board.synced().filter((e) => e.type === "rectangle" && !e.isDeleted)
        await expect.poll(() => rectangles().length, { timeout: 5_000 }).toBe(1)
        expect(rectangles()[0].width ?? 0, "drawn the drag's width").toBeGreaterThan(60)
        await expect(card).toHaveCount(0)
      })
    })
  }
}
