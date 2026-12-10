import { expect, test, type Locator, type Page, type Route } from "@playwright/test"
import { frame, note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { openBoard } from "./boardOpen"
import { missed } from "./touchTarget"

// WRITE THIS UP (claude-boards-09 1, miro-30 2) and THE DECK (claude-boards-09 2). On Ask AI's scope chip an editor writes
// up the whole board, a frame or a selection: a preview of its themes, decisions and actions, each naming the notes it
// came from, and where the doc will go; Create doc makes it and opens it, the actions go to the shared Make tasks list.
// A label that holds the board's words says so in its own words; an empty scope says so plainly. A commenter has no
// Ask AI, so no Write this up. The frames export as a PDF deck from the slides' outline, through the board's one export.
// /board/aiWriteUp and /board/aiWriteUpDoc are stubbed here, as boardAIAsk.spec.ts stubs /board/aiAsk.

const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const PANEL = "[data-board-ai]"
const PREVIEW = "[data-board-writeup]"

// Three notes in a frame, two loose: This frame reads three, Whole board five.
const LAUNCH = () => {
  const framed = [note("site", 40, 140, "Site copy"), note("press", 240, 140, "Press list"), note("price", 440, 140, "Pricing page")].flat()
  return ordered([frame("f1", "Launch", framed), ...framed, ...note("hire", 40, 420, "Hire a designer"), ...note("ship", 240, 420, "Ship by Friday")])
}

type Sent = { boardId: string; scope: string; frameId?: string; elementIds?: string[]; outline?: unknown }
type Destination = { kind: "project" | "private"; id: string; name: string }
const PROJECT: Destination = { kind: "project", id: "p-launch", name: "Launch plan" }
const PRIVATE: Destination = { kind: "private", id: "", name: "Your private docs" }
const OUTLINE = {
  title: "Launch",
  themes: [{ title: "Words on the page", points: ["The site and the price say the same thing"], itemIds: ["site-label", "price-label"] }],
  decisions: [{ text: "Ship by Friday", itemIds: ["ship-label"] }],
  actions: [{ text: "Hire a designer", owner: { uuid: "u-lee", name: "Lee" }, due: "2026-12-04", itemIds: ["hire-label"] }],
}

/** Both routes: the preview (or an empty scope, or the status and body given), and the doc it makes. */
async function stubWriteUp(page: Page, o: { status?: number; body?: unknown; empty?: boolean; destination?: Destination } = {}) {
  const previews: Sent[] = []
  const docs: Sent[] = []
  const destination = o.destination ?? PROJECT
  await page.route(/\/board\/aiWriteUp$/, async (route: Route) => {
    previews.push(route.request().postDataJSON() as Sent)
    if (o.status) return route.fulfill({ status: o.status, contentType: "application/json", body: JSON.stringify(o.body ?? { msg: "The AI is off." }) })
    const data = o.empty ? { title: "", themes: [], decisions: [], actions: [], empty: true, destination } : { ...OUTLINE, empty: false, destination }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data }) })
  })
  await page.route(/\/board\/aiWriteUpDoc$/, async (route: Route) => {
    docs.push(route.request().postDataJSON() as Sent)
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data: { docId: "d-launch", url: "/app/doc/d-launch", destination } }) })
  })
  return { previews, docs }
}

const opener = (page: Page, phone: boolean) => page.locator(`${phone ? "[data-board-phone-actions]" : "[data-board-chrome]"} button[aria-label="Ask AI"]`).first()
const press = (target: Locator, phone: boolean) => (phone ? target.tap() : target.click())
const shot = (page: Page, name: string, phone: boolean, theme: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}-${phone ? 390 : 1280}-${theme}.png`), animations: "disabled" })

async function openPanel(page: Page, phone: boolean) {
  await press(opener(page, phone), phone)
  const panel = page.locator(PANEL)
  await expect(panel).toBeVisible()
  return panel
}

for (const phone of [false, true]) {
  const at = phone ? "390 touch" : "1280"
  test.describe(at, () => {
    test.use(phone ? PHONE : DESKTOP)

    for (const theme of ["light", "dark"] as const) {
      test(`writes up the whole board: the preview names its notes and where it goes, and Create doc opens the doc (${theme})`, async ({ page }) => {
        test.setTimeout(90_000)
        const sent = await stubWriteUp(page)
        await page.addInitScript(() => localStorage.setItem("onecamp:demo-shared-note-seen", "1"))
        await openBoard(page, { ai: true, theme, elements: LAUNCH() })
        const panel = await openPanel(page, phone)
        await expect(panel.getByRole("radiogroup", { name: "What the AI reads" }).getByRole("radio", { name: "Whole board" })).toHaveAttribute("aria-checked", "true")
        const write = panel.getByRole("button", { name: "Write this up" })
        if (phone) expect(await missed(panel.locator("[data-board-writeup-open]").locator(".."), "button")).toEqual([])
        await press(write, phone)

        const preview = panel.locator(PREVIEW)
        await expect(preview.getByText("Words on the page")).toBeVisible()
        await expect(preview.getByText("Goes to Launch plan")).toBeVisible()
        await expect(preview.locator("[data-board-cite]")).toHaveText(["Site copy", "Pricing page", "Ship by Friday", "Hire a designer"])
        expect(sent.previews).toEqual([{ boardId: expect.any(String), scope: "board" }])
        // On a phone the preview is the panel's drawer, its actions pinned at its foot.
        const create = panel.getByRole("button", { name: "Create doc" })
        if (phone) await expect(page.locator("[data-sheet-footer]").getByRole("button", { name: "Create doc" })).toBeVisible()
        if (phone) expect(await missed(page.locator("[data-sheet-footer]"), "button")).toEqual([])
        await page.waitForTimeout(400)
        await shot(page, "writeup-preview", phone, theme)

        await press(create, phone)
        await expect(page).toHaveURL(/\/app\/doc\/d-launch/)
        expect(sent.docs).toHaveLength(1)
        expect(sent.docs[0]).toMatchObject({ scope: "board", outline: OUTLINE })
      })
    }

    test("writes up a frame into the writer's private docs, and its actions go to Make tasks", async ({ page }) => {
      test.setTimeout(90_000)
      const sent = await stubWriteUp(page, { destination: PRIVATE })
      // Make tasks reads the actions' words through /ai/extract-tasks (as boardDraftTasks.spec.ts stubs it). Every extract
      // post carries ?tz= since V-1688 and Playwright tests the whole URL, so the stub matches the path before any query.
      const drafts: { source_type: string; text?: string }[] = []
      const ok = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data }) })
      await page.route(/\/ai\/extract-tasks(\?|$)/, (route) => {
        drafts.push(route.request().postDataJSON())
        return ok(route, { enabled: true, tasks: [{ title: "Hire a designer", assignee_uuid: "u-lee", assignee_name: "Lee", due: "2026-12-04" }] })
      })
      await page.route(/\/project\/forNewTask$/, (route) => ok(route, [{ project_uuid: "p-launch", project_name: "Launch" }]))
      const canvas = await openBoard(page, { ai: true, elements: LAUNCH() })
      // A press on a framed note: This frame is offered.
      if (phone) await page.touchscreen.tap(canvas.x + 120, canvas.y + 180)
      else await page.mouse.click(canvas.x + 120, canvas.y + 180)
      const panel = await openPanel(page, phone)
      await press(panel.getByRole("radio", { name: "This frame" }), phone)
      await press(panel.getByRole("button", { name: "Write this up" }), phone)
      await expect(panel.locator(PREVIEW).getByText("Goes to Your private docs")).toBeVisible()
      expect(sent.previews[0]).toEqual({ boardId: expect.any(String), scope: "frame", frameId: "f1" })
      await press(panel.getByRole("button", { name: "Make a task" }), phone)
      await expect(page.getByRole("dialog").filter({ hasText: "Hire a designer" }).first()).toBeVisible()
      expect(drafts[0]).toMatchObject({ source_type: "board" })
      expect(drafts[0].text).toContain("## Actions\n- Hire a designer (Lee, due 2026-12-04)")
    })

    test("writes up a selection: its ids go, and nothing else", async ({ page }) => {
      test.setTimeout(90_000)
      const sent = await stubWriteUp(page)
      const canvas = await openBoard(page, { ai: true, elements: LAUNCH() })
      if (phone) await page.touchscreen.tap(canvas.x + 130, canvas.y + 470)
      else await page.mouse.click(canvas.x + 130, canvas.y + 470)
      const panel = await openPanel(page, phone)
      await expect(panel.getByRole("radio", { name: "Selection" })).toHaveAttribute("aria-checked", "true")
      await press(panel.getByRole("button", { name: "Write this up" }), phone)
      await expect(panel.locator(PREVIEW).getByText("Words on the page")).toBeVisible()
      expect(sent.previews[0].scope).toBe("selection")
      expect(sent.previews[0].elementIds?.length).toBeGreaterThan(0)
    })

    test("an empty scope says so plainly, and offers no Create doc", async ({ page }) => {
      await stubWriteUp(page, { empty: true })
      await openBoard(page, { ai: true, elements: LAUNCH() })
      const panel = await openPanel(page, phone)
      await press(panel.getByRole("button", { name: "Write this up" }), phone)
      await expect(panel.getByText(/Nothing to write up here yet/)).toBeVisible()
      await expect(panel.getByRole("button", { name: "Create doc" })).toHaveCount(0)
    })

    for (const theme of ["light", "dark"] as const) {
      test(`a label that holds the board's words refuses in its own words (${theme})`, async ({ page }) => {
        const words = "Labelled Confidential: what this board holds stays on it."
        await stubWriteUp(page, { status: 403, body: { code: "label_forbids", msg: words } })
        await openBoard(page, { ai: true, theme, elements: LAUNCH() })
        const panel = await openPanel(page, phone)
        await press(panel.getByRole("button", { name: "Write this up" }), phone)
        await expect(panel.getByRole("alert")).toHaveText(words)
        await expect(panel.getByRole("button", { name: "Create doc" })).toHaveCount(0)
        await page.waitForTimeout(400)
        await shot(page, "writeup-refused", phone, theme)
      })
    }

    test("a model that is off (503) is one calm line, and Try again asks again", async ({ page }) => {
      const sent = await stubWriteUp(page, { status: 503 })
      await openBoard(page, { ai: true, elements: LAUNCH() })
      const panel = await openPanel(page, phone)
      await press(panel.getByRole("button", { name: "Write this up" }), phone)
      await expect(panel.getByText("The AI can't write this up just now. Try again in a moment.")).toBeVisible()
      await press(panel.getByRole("button", { name: "Try again" }), phone)
      await expect.poll(() => sent.previews.length).toBe(2)
    })

    // An older server has no /board/aiWriteUp: its bare 404 is calm news (as Ask says it), not an alert, with no Try again.
    test("an older server without Write this up says so in one calm line", async ({ page }) => {
      await stubWriteUp(page, { status: 404, body: "404 page not found" })
      await openBoard(page, { ai: true, elements: LAUNCH() })
      const panel = await openPanel(page, phone)
      await press(panel.getByRole("button", { name: "Write this up" }), phone)
      await expect(panel.getByText("Write this up isn't available on this server yet.")).toBeVisible()
      await expect(panel.getByRole("alert")).toHaveCount(0)
      await expect(panel.getByRole("button", { name: "Try again" })).toHaveCount(0)
      await page.waitForTimeout(400)
      await shot(page, "writeup-older-server", phone, "light")
    })

    test("a commenter has no Ask AI, so no Write this up", async ({ page }) => {
      await stubWriteUp(page)
      await openBoard(page, { ai: true, level: "comment", elements: LAUNCH() })
      await expect(page.locator('button[aria-label="Ask AI"]')).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Write this up" })).toHaveCount(0)
    })

    test("the deck: Export deck (PDF) on the slides' outline opens the board's export with PDF chosen", async ({ page }) => {
      test.setTimeout(90_000)
      await openBoard(page, { elements: LAUNCH() })
      await press(page.getByRole("toolbar", { name: "Facilitation" }).getByRole("button", { name: "Present", exact: true }), phone)
      const slides = page.locator("[data-board-slides]")
      await press(slides.getByRole("button", { name: /open the outline|^1 of 1/ }).first(), phone)
      await press(page.getByRole("button", { name: "Export deck (PDF)" }), phone)
      const dialog = page.getByRole("dialog").filter({ hasText: "Export the deck" })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole("radio", { name: /PDF/ })).toHaveAttribute("aria-checked", "true")
      await expect(dialog.getByText(/Each frame on a page, in the Frames panel's order \(1 page\)/)).toBeVisible()
    })
  })
}
