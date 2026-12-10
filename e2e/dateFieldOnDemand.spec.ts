import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { CHUNKS, holdChunk } from "./holdChunk"
import { expectHomeSettled, stubBackend } from "./stubbedApp"

// THE SHARED DATE FIELD, LIGHTER (24 Nov 2026). The field (components/ui/date-field) reads a day with the app's own
// dayDate and opens its picker in popoverOnDemand, so neither date-fns' parse nor Radix's popover comes with a form's
// first load (lib/ui/dateFieldChunkGuard.test.ts). Three of its callers, each in a different host, by touch at 390: a
// page (an invoice's Due), a dialog (a new project's Starts on) and a sheet (Pause notifications' Custom). In each the
// picker opens on a tap, a day chosen (typed, tapped in the month, or a quick day) reads back in the field and is what
// the save sends. On a computer the invoice's picker is a popover whose Radix code arrives as it opens.

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
const COMPUTER = { viewport: { width: 1280, height: 900 } }

/** Whether a script the page has fetched so far holds Radix's popover (it names its portal "PopoverPortal"). */
function radixPopoverSeen(page: Page) {
  const bodies: Promise<string>[] = []
  page.on("response", (r) => {
    if (CHUNKS.test(r.url())) bodies.push(r.text().catch(() => ""))
  })
  return async () => (await Promise.all(bodies)).some((b) => b.includes('"PopoverPortal"'))
}

function errorsOf(page: Page) {
  const errors: string[] = []
  page.on("pageerror", (e) => errors.push(e.message))
  return errors
}

const pad = (n: number) => String(n).padStart(2, "0")
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const shown = (d: Date) => new RegExp(`\\b${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}$`)

// ---- the page: an invoice's Due -------------------------------------------------------------------------------
const PROJECT = "7c1e2d3f-4a5b-4c55-9a0b-2f6b6c3a1d8e"
const ID = "3a1d8e7c-1e2d-4f4a-8b5c-559a0b2f6b6c"
function invoice(due: string) {
  return {
    id: ID, project_id: PROJECT, number: "INV-7", status: "draft", issued_on: "2026-10-01", due_on: due, currency: "USD",
    seller: { name: "Kestrel Studio", address: "1 High Street" }, client: { name: "Acme", address: "2 Low Road" },
    lines: [{ description: "Design", hours: 2, rate_cents: 10000, amount_cents: 20000 }],
    subtotal_cents: 20000, tax_percent: 0, tax_cents: 0, total_cents: 20000, notes: "",
    created_at: "2026-10-01T00:00:00Z", updated_at: "2026-10-01T00:00:00Z",
  }
}
async function openInvoice(page: Page, testInfo: TestInfo, saves: Record<string, unknown>[]) {
  const state = { due: "2026-10-16" }
  await stubBackend(page, testInfo, {
    [`/project/${PROJECT}/invoices/${ID}`]: (_: URL, r: Request) => {
      if (r.method() === "POST") {
        const body = r.postDataJSON() as Record<string, unknown>
        saves.push(body)
        state.due = String(body.due_on)
      }
      return { msg: "ok", data: invoice(state.due) }
    },
    [`/project/info/${PROJECT}`]: { msg: "ok", data: { project_name: "Acme relaunch" } },
  })
  await page.goto(`/invoice/${PROJECT}?id=${ID}`, { waitUntil: "load", timeout: 120_000 })
  const due = page.locator("label").filter({ has: page.getByText("Due", { exact: true }) }).getByRole("button")
  await expect(due).toHaveText(shown(new Date(2026, 9, 16)), { timeout: 60_000 })
  return due
}

test.describe("the date field on a page, at 390 by touch", () => {
  test.use(PHONE)
  test("an invoice's Due: no popover in the first load, a typed day reads back and is what Save draft sends", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const seen = radixPopoverSeen(page)
    const errors = errorsOf(page)
    const saves: Record<string, unknown>[] = []
    const due = await openInvoice(page, testInfo, saves)
    // The page's first load: the field brings no Radix popover (the head's gain; red on the LIVE build before it,
    // soft, so the rest of the test still runs there).
    expect.soft(await seen(), "Radix's popover in the invoice's first load").toBe(false)
    await due.tap()
    // A phone's picker is a sheet: the month in view at once, no blank stand-in.
    const typed = page.getByLabel("Type a date")
    await expect(typed).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole("grid").last()).toBeVisible()
    await typed.fill("20/12/2099")
    await typed.press("Enter")
    await expect(typed).toBeHidden()
    await expect(due).toHaveText(shown(new Date(2099, 11, 20)))
    await page.getByRole("group", { name: "Invoice actions" }).getByRole("button", { name: "Save draft" }).tap()
    await expect.poll(() => saves.length, { timeout: 20_000 }).toBe(1)
    expect(saves[0]).toMatchObject({ due_on: "2099-12-20" })
    await expect(due).toHaveText(shown(new Date(2099, 11, 20)))
    expect(errors).toEqual([])
  })
})

test.describe("the date field on a page, on a computer", () => {
  test.use(COMPUTER)
  test("an invoice's Due opens its popover on demand: Radix's code arrives with the open, the month in it", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const seen = radixPopoverSeen(page)
    const errors = errorsOf(page)
    const due = await openInvoice(page, testInfo, [])
    expect.soft(await seen(), "Radix's popover in the invoice's first load").toBe(false)
    await due.click()
    const month = page.getByRole("grid").last()
    await expect(month).toBeVisible({ timeout: 30_000 })
    await expect(month.locator("xpath=ancestor::*[@data-radix-popper-content-wrapper]")).toHaveCount(1)
    expect(await seen(), "Radix's popover, once the field opened").toBe(true)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("grid")).toHaveCount(0)
    expect(errors).toEqual([])
  })

  // The popover's parts load by import() (the task panel's pool, 30 Nov), and until the field's first open with them
  // in, its own trigger stands in for theirs: a press made before they land opens the popover as they do, and the
  // field keeps its focus and its name meanwhile, and after.
  for (const press of ["Enter", "Space", "click"] as const) {
    test(`an invoice's Due pressed by ${press} before its popover's parts are in: it keeps its focus, and opens as they land`, async ({ page }, testInfo) => {
      test.setTimeout(180_000)
      const errors = errorsOf(page)
      const due = await openInvoice(page, testInfo, [])
      // The button's name as a screen reader reads it (its aria snapshot's first line).
      const nameOf = async () => /^- button "(.*?)"/.exec(await due.ariaSnapshot())?.[1]
      // popoverOnDemand's chunk, by the words it throws with: a hover or focus of the field asks for it.
      const parts = await holdChunk(page, "A popover's part is drawn outside its Popover")
      // The stand-in (popoverOnDemand's trigger alone names the content it controls).
      await expect(due).not.toHaveAttribute("aria-controls")
      const name = await nameOf()
      expect(name).toMatch(/^Due\b/)
      if (press === "click") await due.click()
      else await due.focus()
      await expect.poll(parts.asked, { timeout: 30_000 }).toBe(true)
      if (press !== "click") await page.keyboard.press(press)
      await expect(due).toBeFocused()
      await expect(due).not.toHaveAttribute("aria-controls")
      expect(await nameOf(), "the stand-in's name, pressed").toBe(name)
      await expect(due).toHaveAttribute("aria-haspopup", "dialog")
      await expect(page.getByRole("grid")).toHaveCount(0)
      parts.release()
      const month = page.getByRole("grid").last()
      await expect(month).toBeVisible({ timeout: 30_000 })
      await expect(month.locator("xpath=ancestor::*[@data-radix-popper-content-wrapper]")).toHaveCount(1)
      // The parts are in: the loaded trigger, open, with the stand-in's name.
      await expect(due).toHaveAttribute("aria-controls", /.+/)
      await expect(due).toHaveAttribute("aria-expanded", "true")
      expect(await nameOf(), "the loaded trigger's name, open").toBe(name)
      await page.keyboard.press("Escape")
      await expect(page.getByRole("grid")).toHaveCount(0)
      await expect(due).toBeFocused()
      expect(await nameOf(), "the loaded trigger's name, closed").toBe(name)
      await parts.done()
      expect(errors).toEqual([])
    })
  }
})

// ---- the dialog: a new project's Starts on ----------------------------------------------------------------------
const WEB = { team_uuid: "9e0a0000-0000-4000-8000-0000000000f1", team_name: "Web" }
const MADE = "9e0a0000-0000-4000-8000-0000000000f2"
// The server's template summary as it sends it (business/ProjectTemplate/store.go Summary: preview is never null);
// the picker's previewLine reads preview, so a stub without it crashes the dialog.
const LAUNCH = { id: "launch", name: "Product launch", description: "Plan, build and ship a launch.", task_count: 4, built_in: true, preview: ["Plan the launch", "Build it", "Ship it", "Tell people"] }

test.describe("the date field in a dialog, at 390 by touch", () => {
  test.use(PHONE)
  test("New project's Starts on: a day tapped in the month reads back and is the start the project is made with", async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const errors = errorsOf(page)
    const made: Record<string, unknown>[] = []
    await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
    await stubBackend(page, testInfo, {
      "/project/overview": { msg: "ok", data: { projects: [] } },
      "/project/milestones": { msg: "ok", data: { projects: {} } },
      "/project/forecasts": { msg: "ok", data: {} },
      "/project/templates": { msg: "ok", data: [LAUNCH] },
      "/goal/list": { msg: "ok", data: { goals: [] } },
      "/notices": { msg: "ok", data: [] },
      "/team/forNewProject": { msg: "ok", data: [WEB] },
      "/team/teamListByAdminUID": { msg: "ok", data: [] },
      "/project/createProject": (_: URL, r: Request) => {
        made.push(r.postDataJSON() as Record<string, unknown>)
        return { msg: "Created project!", data: { project_uuid: MADE, project_name: "Spring campaign" } }
      },
      [`/project/info/${MADE}`]: { msg: "ok", data: { project_uuid: MADE, project_name: "Spring campaign", project_is_admin: 1, project_is_member: 1, project_members: [] } },
    })
    await page.goto("/app/project", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const entry = page.locator("[data-phone-topbar]").getByRole("button", { name: "New project" })
    await expect(entry).toBeVisible({ timeout: 60_000 })
    await entry.tap()
    const dialog = page.getByRole("dialog", { name: "New project" })
    await expect(dialog).toBeVisible({ timeout: 60_000 })
    await dialog.getByLabel("Name").fill("Spring campaign")
    await dialog.getByRole("radio", { name: /Product launch/ }).tap()
    const starts = dialog.locator("#projectStart")
    await expect(starts).toHaveText(shown(new Date()), { timeout: 30_000 })
    await starts.tap()
    const month = page.getByRole("grid").last()
    await expect(month).toBeVisible({ timeout: 30_000 })
    // The 15th of this month, tapped in the month.
    const now = new Date()
    const fifteenth = new Date(now.getFullYear(), now.getMonth(), 15)
    await month.locator('button[name="day"]:not(.day-outside)').filter({ hasText: /^15$/ }).tap()
    await expect(page.getByRole("grid")).toHaveCount(0)
    await expect(starts).toHaveText(shown(fifteenth))
    // With a template chosen, the submit names what it makes (createProjectDialog: `Create with ${taskCount(n)}`).
    await dialog.getByRole("button", { name: "Create with 4 tasks" }).tap()
    await expect.poll(() => made.length, { timeout: 20_000 }).toBe(1)
    expect(made[0]).toMatchObject({ template_id: "launch", start_date: dayOf(fifteenth) })
    expect(errors).toEqual([])
  })
})

// ---- the sheet: Pause notifications' Custom ---------------------------------------------------------------------
const HOME = {
  "/user/getAllUserEmojiStatusList": { msg: "ok", data: [] },
  "/activity/unified": { msg: "ok", data: null },
  "/user/assignedTaskList": { msg: "ok", data: null },
  "/event/getEvents": { msg: "ok", data: null },
  "/project/overview": { msg: "ok", data: { projects: [] } },
  "/ch/suggested": { msg: "ok", data: [] },
}

test.describe("the date field in a sheet, at 390 by touch", () => {
  test.use(PHONE)
  test("Pause until's day: Tomorrow from the quick days reads back, and the pause sent is for that day", async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    const errors = errorsOf(page)
    const paused: string[] = []
    await stubBackend(page, testInfo, {
      ...HOME,
      "/user/notificationPause": (_: URL, r: Request) => {
        const { until } = (r.postDataJSON() ?? {}) as { until?: string }
        if (until) paused.push(until)
        return { msg: "ok", data: { notifications_paused_until: until ?? null } }
      },
    })
    await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 180_000 })
    await expectHomeSettled(page)
    await page.getByRole("button", { name: "Your profile" }).first().tap({ timeout: 120_000 })
    await page.getByText(/^Pause notifications/).first().tap({ timeout: 60_000 })
    await expect(page.locator("[data-pause-menu]").last()).toBeVisible({ timeout: 60_000 })
    await page.getByRole("button", { name: "Custom…" }).last().tap()
    const fields = page.getByRole("group", { name: "Pause until" })
    await expect(fields).toBeVisible({ timeout: 30_000 })
    await fields.getByRole("button", { name: /^Date, / }).tap()
    await expect(page.getByRole("grid").last()).toBeVisible({ timeout: 30_000 })
    await page.getByRole("button", { name: "Tomorrow", exact: true }).last().tap()
    await expect(page.getByRole("grid")).toHaveCount(0)
    const now = new Date()
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    await expect(fields.getByRole("button", { name: /^Date, / })).toHaveAccessibleName(shown(tomorrow))
    await page.getByRole("button", { name: "Pause", exact: true }).tap()
    await expect.poll(() => paused.length, { timeout: 20_000 }).toBe(1)
    expect(dayOf(new Date(paused[0])), "the pause's day, in this browser's time").toBe(dayOf(tomorrow))
    expect(errors).toEqual([])
  })
})
