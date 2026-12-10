import { expect, test, type Locator, type Page } from "@playwright/test"
import { openBoard } from "./boardOpen"
import { toast } from "./toasts"

// THE AI PANEL COMES WITH ITS FIRST TAP (V-1254). Ask AI's composer is a chunk of its own: the board page's first load
// carries none of it (31 KB gz), its opener's pointer or focus fetches it, and the first tap or click opens it, the
// opener pressed at once. Drawn from then on, it keeps what was typed when closed. Its code not coming (no network)
// says so in a toast and closes it, freeing the opener, and the next tap asks again. Only an editor gets an opener,
// so a commenter's tab never fetches it. At 1280 with a mouse and at 390 with touch.
const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
// Words only the panel's code carries (its element-limit refusal): the script that has them is the panel's.
const MARKER = "Notes on the board already? Group them into themes."
const PANEL = "[data-board-ai]"
const FAILED = "Couldn't open the AI panel"

/** Every script the page loads from now on, read: whether any so far carries the panel's code. */
function scripts(page: Page) {
  const bodies: Promise<string>[] = []
  page.on("response", (r) => {
    if (/\/_next\/static\/chunks\/.+\.js/.test(r.url())) bodies.push(r.text().catch(() => ""))
  })
  return { panelCode: async () => (await Promise.all(bodies)).some((body) => body.includes(MARKER)) }
}

// A script the board fetches ahead while idle can still be in panelChunk's hands as a test ends: its route.fetch or
// text() then failed a row that had passed ("Response has been disposed" at 1280 in WZFIX-1's gate, "Target page,
// context or browser has been closed" at 390 in wZ40p's). Taken off as each test ends, a late failure is nobody's.
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }))

/** The panel's chunk, from now on: let through, held back a while, or refused as with no network. */
async function panelChunk(page: Page) {
  const state = { mode: "pass" as "pass" | "slow" | "block" }
  await page.route(/\/_next\/static\/chunks\/.+\.js/, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (!body.includes(MARKER) || state.mode === "pass") return route.fulfill({ response, body })
    if (state.mode === "block") return route.abort("internetdisconnected")
    await new Promise((done) => setTimeout(done, 1_500))
    return route.fulfill({ response, body })
  })
  return state
}

// By its label, not its role: on a phone the open panel is a modal drawer, which hides the board's chrome from roles.
const opener = (page: Page, phone: boolean) => page.locator(`${phone ? "[data-board-phone-actions]" : "[data-board-chrome]"} button[aria-label="Ask AI"]`).first()
const press = (button: Locator, phone: boolean) => (phone ? button.tap() : button.click())

for (const phone of [false, true]) {
  const at = phone ? "390 touch" : "1280"
  test.describe(at, () => {
    test.use(phone ? PHONE : DESKTOP)

    test(`V-1254: the first ${phone ? "tap" : "click"} on Ask AI opens the panel, whose code comes with it; what was typed stays`, async ({ page }) => {
      test.setTimeout(90_000)
      const loaded = scripts(page)
      // The canvas's box alone, without openBoard's `synced` (what the collaboration server holds).
      const { x, y, width, height } = await openBoard(page, { ai: true })
      const canvas = { x, y, width, height }
      expect(await loaded.panelCode(), "the board page's first load carries the AI panel").toBe(false)

      const ask = opener(page, phone)
      await press(ask, phone)
      await expect(ask).toHaveAttribute("aria-pressed", "true")
      const panel = page.locator(PANEL)
      await expect(panel).toBeVisible()
      await expect(panel.getByRole("button", { name: "Generate", exact: true })).toBeVisible()
      expect(await loaded.panelCode()).toBe(true)
      // An overlay: the board under it doesn't move.
      expect(await page.locator(".excalidraw").first().boundingBox()).toEqual(canvas)
      await page.waitForTimeout(500) // the open animation, for the frame
      await page.screenshot({ path: test.info().outputPath(`ai-panel-first-open-${phone ? 390 : 1280}.png`) })

      await panel.locator("textarea").first().fill("A launch plan for the beta")
      if (phone) await page.keyboard.press("Escape")
      else await panel.getByRole("button", { name: "Close" }).click()
      await expect(panel).toHaveCount(0)
      await expect(ask).toHaveAttribute("aria-pressed", "false")
      await press(ask, phone)
      await expect(page.locator(PANEL).locator("textarea").first()).toHaveValue("A launch plan for the beta")
    })

    test(`V-1254: with no network the panel says so and closes; the next ${phone ? "tap" : "click"} opens it, pressed while it comes`, async ({ page }) => {
      test.setTimeout(90_000)
      await openBoard(page, { ai: true })
      const chunk = await panelChunk(page)
      chunk.mode = "block"
      const ask = opener(page, phone)
      await press(ask, phone)
      await expect(toast(page, FAILED).first()).toBeVisible()
      await expect(ask).toHaveAttribute("aria-pressed", "false")
      await expect(page.locator(PANEL)).toHaveCount(0)

      // Back online, the code slow to come: the opener is pressed at once, the panel follows its code.
      chunk.mode = "slow"
      await press(ask, phone)
      await expect(ask).toHaveAttribute("aria-pressed", "true")
      expect(await page.locator(PANEL).count(), "the panel was drawn before its code came").toBe(0)
      await expect(page.locator(PANEL)).toBeVisible()
      await expect(page.locator(PANEL).locator("textarea").first()).toBeEditable()
      await expect(page.getByText(FAILED)).toHaveCount(0)
    })
  })
}

test.describe("a commenter", () => {
  test.use(DESKTOP)
  test("V-1254: a commenter's tab has no Ask AI and never fetches the panel", async ({ page }) => {
    test.setTimeout(90_000)
    const loaded = scripts(page)
    await openBoard(page, { level: "comment" })
    await expect(page.getByRole("button", { name: "Ask AI" })).toHaveCount(0)
    await page.locator("[data-board-chrome]").first().hover()
    await page.waitForTimeout(1_000)
    expect(await loaded.panelCode(), "a commenter's tab fetched the AI panel").toBe(false)
  })
})
