import { expect, test, type Locator, type Page, type Route } from "@playwright/test"
import { note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { BOARD, openBoard } from "./boardOpen"
import { toast } from "./toasts"
import { expectTouchSize, missed } from "./touchTarget"

// ACTION ITEMS FROM THEMES (claude-boards-02 1-2). After Cluster, Ask AI's result offers Draft tasks: the AI drafts
// action items from the themes (the board's words as they may leave the tab), and the shared approve list groups the
// drafts by person, lets an editor set each one's owner (only someone who can see the chosen project) and date, and
// makes the ones ticked into tasks in that project. Nothing is written before Make tasks. /board/aiCluster,
// /ai/extract-tasks(/create), the project list and its members are stubbed here.

const PHONE = { hasTouch: true, isMobile: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } }
const DESKTOP = { viewport: { width: 1280, height: 800 } }
const PANEL = "[data-board-ai]"

const NOTES = () =>
  ordered([
    ...note("signup", 40, 140, "Maya: rewrite the signup copy"),
    ...note("verify", 300, 140, "Verify emails bounce"),
    ...note("pay", 40, 420, "Pay button hides on phones"),
  ])

const CLUSTERS = {
  title: "Launch",
  synthesis: "Signup and paying are where people stall.",
  clusters: [
    { theme: "Signup", summary: "The first step confuses people", item_ids: ["signup-label", "verify-label"] },
    { theme: "Payments", summary: "", item_ids: ["pay-label"] },
  ],
  graph: null,
}
const DRAFTS = [
  { title: "Rewrite the signup copy", assignee_name: "Maya Lin", assignee_uuid: "u-maya", priority: "high" },
  { title: "Test the bounce emails", assignee_name: "Maya Lin", assignee_uuid: "u-maya" },
  { title: "Move the pay button up on phones" },
]
const MEMBERS = [
  { user_uuid: "u-maya", user_name: "Maya Lin" },
  { user_uuid: "u-kim", user_name: "Kim Park" },
]

type Proposed = { title: string; assignee_uuid?: string; assignee_name?: string; due?: string }
type Sent = {
  drafts: { source_type: string; source_id?: string; text?: string }[]
  // the zone (?tz=) each draft was asked in: a relative due day counts from the reader's today (V-1688)
  zones: (string | null)[]
  made: { project_uuid: string; tasks: Proposed[] }[]
}
// The draft post, with its ?tz= or without: a RegExp is tested against the whole URL, query included. Not /create.
const EXTRACT = /\/ai\/extract-tasks(\?|$)/
async function stubDrafting(page: Page): Promise<Sent> {
  const sent: Sent = { drafts: [], zones: [], made: [] }
  const ok = (route: Route, data: unknown) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ msg: "ok", data }) })
  await page.route(/\/board\/aiCluster$/, (route) => ok(route, CLUSTERS))
  await page.route(EXTRACT, (route) => {
    sent.drafts.push(route.request().postDataJSON())
    sent.zones.push(new URL(route.request().url()).searchParams.get("tz"))
    return ok(route, { enabled: true, tasks: DRAFTS })
  })
  await page.route(/\/ai\/extract-tasks\/create$/, (route) => {
    const body = route.request().postDataJSON()
    sent.made.push(body)
    return ok(route, { created: body.tasks.length, failed: 0 })
  })
  await page.route(/\/project\/forNewTask$/, (route) => ok(route, [{ project_uuid: "p-launch", project_name: "Launch" }]))
  await page.route(/\/project\/membersInfo\/p-launch/, (route) => ok(route, { project_uuid: "p-launch", project_members: MEMBERS }))
  return sent
}

const opener = (page: Page, phone: boolean) => page.locator(`${phone ? "[data-board-phone-actions]" : "[data-board-chrome]"} button[aria-label="Ask AI"]`).first()
const press = (target: Locator, phone: boolean) => (phone ? target.tap() : target.click())
const shot = (page: Page, name: string, phone: boolean, theme = "light") => page.screenshot({ path: test.info().outputPath(`${name}-${phone ? 390 : 1280}-${theme}.png`) })
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** Each draft's Owner and Due pickers: how tall each is, and how far the name beside it sits from its middle. */
const pickers = (dialog: Locator) =>
  dialog.locator('[data-owner-group] li [role="combobox"][aria-label^="Owner"], [data-owner-group] li button[aria-label^="Due"]').evaluateAll((els) =>
    els.map((el) => {
      const b = el.getBoundingClientRect()
      // The row's name: the label column's words (lib/ui/propertyRow).
      const n = el.closest(".grid")?.firstElementChild?.firstElementChild?.getBoundingClientRect()
      return { picker: el.getAttribute("aria-label"), height: b.height, off: n ? Math.abs(n.top + n.height / 2 - (b.top + b.height / 2)) : null }
    }),
  )

/**
 * Under a finger each picker is a finger's height (44 px), its name on its middle; a mouse keeps the panel's 32 px rows.
 * The page's pointer picks which, as the rows' own pointer-coarse: classes do, never the width: a 1280 describe run
 * with touch (the phone390 project) draws 44 px rows, rightly.
 */
async function expectPickerSizes(dialog: Locator) {
  const finger = await dialog.page().evaluate(() => matchMedia("(pointer: coarse)").matches)
  const all = await pickers(dialog)
  expect(all.length, "an Owner and a Due picker on each draft").toBe(6)
  for (const p of all) {
    if (finger) expectTouchSize(p.height, `${p.picker}'s height under a finger`)
    else expect(p.height, `${p.picker}'s height with a mouse`).toBe(32)
    expect(p.off, `${p.picker}: its name sits on its middle`).toBeLessThanOrEqual(1)
  }
}

/** Each draft's card in the list: where it starts and how tall it is, once two reads 150 ms apart agree. */
async function cardsAtRest(dialog: Locator) {
  const read = () => dialog.locator("[data-owner-group] li").evaluateAll((els) => els.map((el) => ({ top: el.getBoundingClientRect().top, height: el.getBoundingClientRect().height })))
  let was = await read()
  for (;;) {
    await dialog.page().waitForTimeout(150)
    const now = await read()
    if (JSON.stringify(now) === JSON.stringify(was)) return now
    was = now
  }
}

/** Every draft holds its place and its height from one read to the next (2 px allowed). */
function expectHeld(before: { top: number; height: number }[], after: { top: number; height: number }[], when: string, tops = true) {
  expect(after.length, `the drafts ${when}`).toBe(before.length)
  after.forEach((card, i) => {
    expect(Math.abs(card.height - before[i].height), `draft ${i + 1}'s height ${when}: ${before[i].height} px before, ${card.height} px after`).toBeLessThanOrEqual(2)
    if (tops) expect(Math.abs(card.top - before[i].top), `draft ${i + 1}'s top ${when}: ${before[i].top} before, ${card.top} after`).toBeLessThanOrEqual(2)
  })
}

// The owner-and-date chunk (components/ai/extractTasksOwners): words only its code carries.
const OWNERS_CHUNK = "anyone here yet. Pick who it is."

/** Cluster the board in Ask AI's panel, then press Draft tasks: resolves to the approve list's dialog. */
async function draftFromThemes(page: Page, phone: boolean, theme: "light" | "dark" = "light"): Promise<Locator> {
  await openBoard(page, { ai: true, elements: NOTES(), theme })
  await press(opener(page, phone), phone)
  const panel = page.locator(PANEL)
  await expect(panel).toBeVisible()
  await press(panel.getByRole("button", { name: "Cluster", exact: true }), phone)
  await expect(panel.getByText("2 themes")).toBeVisible()
  const draft = panel.getByRole("button", { name: "Draft tasks" })
  await expect(draft).toBeVisible()
  await page.waitForTimeout(300)
  await shot(page, "draft-opener", phone, theme)
  await press(draft, phone)
  const dialog = page.getByRole("dialog", { name: /tasks from/i })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator("[data-owner-group]")).toHaveCount(2)
  return dialog
}

for (const phone of [false, true]) {
  const at = phone ? "390 touch" : "1280"
  test.describe(at, () => {
    test.use(phone ? PHONE : DESKTOP)

    test("with AI off, or for someone who may only comment, the board offers no Draft tasks and drafts nothing", async ({ page }) => {
      const sent = await stubDrafting(page)
      await openBoard(page, { ai: false, elements: NOTES() })
      await expect(page.locator('button[aria-label="Ask AI"]')).toHaveCount(0)
      await openBoard(page, { ai: true, elements: NOTES(), level: "comment" })
      await expect(page.locator('button[aria-label="Ask AI"]')).toHaveCount(0)
      await expect(page.getByRole("button", { name: "Draft tasks" })).toHaveCount(0)
      expect(sent.drafts).toEqual([])
    })

    test("after Cluster, Draft tasks drafts from the themes; owners and dates set in one list become the tasks' own", async ({ page }) => {
      test.setTimeout(120_000)
      const sent = await stubDrafting(page)
      const dialog = await draftFromThemes(page, phone)

      // The board's words went, grouped under their themes, and nothing was written yet.
      expect(sent.drafts).toHaveLength(1)
      expect(sent.drafts[0]).toMatchObject({ source_type: "board", source_id: BOARD })
      expect(sent.drafts[0].text).toContain("## Signup\n- Maya: rewrite the signup copy\n- Verify emails bounce")
      expect(sent.drafts[0].text).toContain("## Payments\n- Pay button hides on phones")
      expect(sent.made).toEqual([])
      // Asked in the reader's zone, the page's own, so "tomorrow" in the drafts is the reader's tomorrow (V-1688).
      const zone = await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
      expect(sent.zones).toHaveLength(1)
      expect(sent.zones[0]).toBeTruthy()
      expect(sent.zones[0]).toBe(zone)

      // Grouped by person: Maya's two, then the one nobody owns yet.
      const groups = dialog.locator("[data-owner-group]")
      await expect(groups.nth(0)).toHaveAttribute("data-owner-group", "Maya Lin")
      await expect(groups.nth(1)).toHaveAttribute("data-owner-group", "No owner yet")
      await shot(page, "draft-list-grouped", phone)

      // The project first: its people are who an owner can be.
      await press(dialog.getByRole("combobox", { name: "Create in project" }), phone)
      await press(page.getByRole("option", { name: "Launch" }), phone)
      const loose = dialog.locator("[data-owner-group='No owner yet'] li").first()
      await press(loose.getByRole("combobox", { name: "Owner: nobody" }), phone)
      const people = page.getByRole("option")
      await expect(people.filter({ hasText: "Kim Park" })).toBeVisible()
      await expect(people.filter({ hasText: "Ann" })).toHaveCount(0)
      await press(people.filter({ hasText: "Kim Park" }), phone)
      await expect(dialog.locator("[data-owner-group='Kim Park']")).toHaveCount(1)
      const kims = dialog.locator("[data-owner-group='Kim Park'] li").first()
      await press(kims.getByRole("button", { name: "Due: none" }), phone)
      await press(page.getByRole("group", { name: "Quick days" }).getByRole("button", { name: "Tomorrow" }), phone)
      await expect(kims.getByRole("button", { name: /^Due: (?!none)/ })).toBeVisible()
      await expectPickerSizes(dialog)
      await page.waitForTimeout(300)
      await shot(page, "draft-owner-date-set", phone)

      // On a phone the list is a sheet and Make tasks sits in its pinned footer, a finger's size.
      const footer = dialog.locator("[data-dialog-footer]")
      const make = footer.getByRole("button", { name: "Make 3 tasks" })
      await expect(make).toBeVisible()
      if (phone) {
        const box = await footer.boundingBox()
        expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(844 + 1)
        expect(await missed(dialog, "[data-owner-group] li > button[aria-pressed], [data-dialog-footer] button")).toEqual([])
      }
      await press(make, phone)
      await expect.poll(() => sent.made.length).toBe(1)
      const made = sent.made[0]
      expect(made.project_uuid).toBe("p-launch")
      const byTitle = Object.fromEntries(made.tasks.map((t) => [t.title, t]))
      expect(byTitle["Move the pay button up on phones"]).toMatchObject({ assignee_uuid: "u-kim", assignee_name: "Kim Park" })
      expect(localDay(new Date(byTitle["Move the pay button up on phones"].due ?? ""))).toBe(localDay(new Date(Date.now() + 86_400_000)))
      expect(byTitle["Rewrite the signup copy"]).toMatchObject({ assignee_uuid: "u-maya" })
      await expect(toast(page, "Created 3 tasks")).toBeVisible()
      await shot(page, "draft-tasks-made", phone)
    })

    test("the list holds still while each draft's owner and date arrive, and again when the project's people load", async ({ page }) => {
      test.setTimeout(120_000)
      await stubDrafting(page)
      // A cold open: the owner-and-date chunk is fetched on the list's first render. Hold it until the list, drawn with
      // its placeholders, has been read.
      let release = () => {}
      const held = new Promise<void>((done) => (release = done))
      let holding = false
      await page.route("**/_next/static/chunks/**", async (route) => {
        // A chunk still on its way when the test ends meets a closed page: let it go quietly.
        const res = await route.fetch().catch(() => null)
        const body = res && (await res.text().catch(() => null))
        if (!res || body === null) return route.abort().catch(() => {})
        if (body.includes(OWNERS_CHUNK)) {
          holding = true
          await held
        }
        await route.fulfill({ response: res, body }).catch(() => {})
      })
      const dialog = await draftFromThemes(page, phone)
      await expect.poll(() => holding, { message: "the owner-and-date chunk was asked for, and is held" }).toBe(true)
      const dues = dialog.getByRole("button", { name: /^Due: / })
      await expect(dues).toHaveCount(0)
      const placeholders = await cardsAtRest(dialog)

      release()
      await expect(dues).toHaveCount(3)
      const landed = await cardsAtRest(dialog)
      expectHeld(placeholders, landed, "when the owner and date land")

      // The project chosen, each Owner turns from a name into a picker: the rows keep their height.
      await press(dialog.getByRole("combobox", { name: "Create in project" }), phone)
      await press(page.getByRole("option", { name: "Launch" }), phone)
      await expect(dialog.getByRole("combobox", { name: /^Owner: / })).toHaveCount(3)
      expectHeld(landed, await cardsAtRest(dialog), "when the project's people load", false)
    })

    test("a refusal reads as one line in the list, and no toast says it again", async ({ page }) => {
      await stubDrafting(page)
      await page.route(EXTRACT, (route) =>
        route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ msg: "Only people who can edit this board can draft tasks from it." }) }),
      )
      await openBoard(page, { ai: true, elements: NOTES() })
      await press(opener(page, phone), phone)
      const panel = page.locator(PANEL)
      await press(panel.getByRole("button", { name: "Cluster", exact: true }), phone)
      await press(panel.getByRole("button", { name: "Draft tasks" }), phone)
      const dialog = page.getByRole("dialog", { name: /tasks from/i })
      await expect(dialog.getByRole("alert")).toHaveText("Only people who can edit this board can draft tasks from it.")
      await expect(page.locator("[data-sonner-toast], [role='status'][data-state='open']")).toHaveCount(0)
    })
  })
}

test.describe("dark", () => {
  for (const phone of [false, true]) {
    test.describe(phone ? "390 touch" : "1280", () => {
      test.use(phone ? PHONE : DESKTOP)
      test("the opener and the list grouped by owner read in dark", async ({ page }) => {
        test.setTimeout(90_000)
        await stubDrafting(page)
        const dialog = await draftFromThemes(page, phone, "dark")
        await press(dialog.getByRole("combobox", { name: "Create in project" }), phone)
        await press(page.getByRole("option", { name: "Launch" }), phone)
        await expect(dialog.locator("[data-owner-group='Maya Lin'] li").first().getByRole("combobox", { name: "Owner: Maya Lin" })).toBeVisible()
        await expectPickerSizes(dialog)
        await page.waitForTimeout(300)
        await shot(page, "draft-list-grouped", phone, "dark")
      })
    })
  }
})
