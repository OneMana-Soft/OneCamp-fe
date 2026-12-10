import { appendFileSync } from "node:fs"
import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"

import { SCHEMES, SCREENS, screenUse, type Screen } from "./screens"
import { SAM, expectEveryCallAnswered, reviewShot, stubBackend, withStatus } from "./stubbedApp"
import { demoBuild } from "./demoBuild"

/**
 * A project's Triage tab (linear-21 H3) on H1's queue: a form's task waits in triage; the tab
 * shows what waits; it is declined with a reason, the next row is lit, accepting it is refused
 * until it has a priority (the server's words), P gives it one, 1 accepts it and the queue is
 * empty. The tab is drawn from the project's info (project_triage), so a project with triage off
 * asks nothing about triage on its first load.
 */
const P = "9e0a0000-0000-4000-8000-0000000052a3"
/** The demo's build draws the practice mailbox, with no server or password fields (components/work/triage/TriageMailbox). */
const DEMO = demoBuild()
type Who = "admin" | "member"
const project = (who: Who, triage?: { on: boolean; waiting: number }) => ({
  project_uuid: P,
  project_name: "Support desk",
  project_key: "SUP",
  project_is_admin: who === "admin",
  project_is_member: true,
  project_members: [SAM],
  ...(triage ? { project_triage: triage } : {}),
})
const hoursAgo = (n: number) => new Date(Date.now() - n * 3_600_000).toISOString()
const FORM_TASK = { task_uuid: "9e0a0000-0000-4000-8000-00000000a001", project_uuid: P, source: "form", requester_name: "Asha Rao", requester_email: "asha@example.com", arrived_at: hoursAgo(5), name: "Printer on 3 is jammed", status: "todo" }
const API_TASK = { task_uuid: "9e0a0000-0000-4000-8000-00000000a002", project_uuid: P, source: "api", requester_name: "", requester_email: "", arrived_at: hoursAgo(2), name: "VPN drops at noon", status: "todo" }
/** A message from the project's mailbox (the mail door): its sender an outsider, known by address. */
const MAIL_TASK = { task_uuid: "9e0a0000-0000-4000-8000-00000000a005", project_uuid: P, source: "mail", requester_name: "", requester_email: "jo@client.example", arrived_at: hoursAgo(1), name: "Can we get invoices as PDF?", status: "todo" }
/** A message sent to triage from #support (the chat door, forms06): its author asked; the queue shows its SLA timer to the
 *  project's members (the lists' shape, so a timer an hour from its risk time draws the lists' medium band) and links back to
 *  the message for a reader who may read it. */
const CHAT_CHANNEL = "9e0a0000-0000-4000-8000-0000000052c1"
const CHAT_POST = "9e0a0000-0000-4000-8000-0000000052c2"
const hoursOn = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString()
const CHAT_TASK = { task_uuid: "9e0a0000-0000-4000-8000-00000000a006", project_uuid: P, source: "chat", requester_name: "Jonas Weber", requester_email: "", arrived_at: hoursAgo(3), name: "Toner is out on 4", status: "todo",
  sla: { state: "on_track", due_at: hoursOn(3), risk_at: hoursOn(1) }, message: { kind: "post", id: CHAT_POST, channel_id: CHAT_CHANNEL } }
/** The mailbox's settings as the server answers its admins (business/TriageMail View): never a password. */
type MailView = { connected: boolean; connected_as?: string; host?: string; port?: number; tls?: string; folder?: string; paused_reason?: string; last_polled_at?: string }

/** A task already on the board: the original a waiting task duplicates. */
const ORIGINAL = { task_uuid: "9e0a0000-0000-4000-8000-00000000a003", task_name: "Printer on 2 is jammed", task_status: "todo" }

async function open(page: Page, testInfo: TestInfo, who: Who, { on = true, tab = "list", canDecide = true, readFails = "", onDuty = false, mail = false, chat = false, box = { connected: false } as MailView, testRefusal = "", saveRefusal = "" } = {}) {
  // The queue's read answers 503 with these words until readAnswers() (the error and offline frames).
  let refusal = readFails
  let waiting: Record<string, unknown>[] = on ? [...(mail ? [MAIL_TASK] : []), ...(chat ? [CHAT_TASK] : []), FORM_TASK, API_TASK] : []
  // The mail door's four routes (controllers/Triage mailbox.go), kept as the server keeps the box: the demo
  // forces host demo.invalid, and its address scrubber (helpers/demoPrivacy.go) blanks connected_as for the visitor.
  let mailbox = box
  const mailPuts: Record<string, unknown>[] = []
  const mailTests: Record<string, unknown>[] = []
  let mailDeletes = 0
  let refusedSave = saveRefusal
  let triageOn = on
  let prioritised = false
  const decisions: { task: string; body: Record<string, unknown> }[] = []
  const priorities: Record<string, unknown>[] = []
  let queueReads = 0
  // linear-21 H4: the rota (business/Triage RotaView: an empty one may come with people null) and the
  // project's rules, kept as the server keeps them, so each read after a write carries it.
  let rota: Record<string, unknown> = onDuty
    ? { people: [SAM.user_uuid], weeks: 1, start: new Date().toISOString().slice(0, 10), on_duty: SAM.user_uuid, next_change: "" }
    : { people: null, weeks: 1, start: "", on_duty: "", next_change: "" }
  const rotaPuts: Record<string, unknown>[] = []
  // Reads of the rota after a save: the queue's line hears the save without one (V-1227).
  let rotaReadsAfterSave = 0
  let rules: Record<string, unknown>[] | null = null
  const ruleSaves: Record<string, unknown>[] = []
  const snoozed: Record<string, unknown>[] = []
  const info = () => project(who, triageOn ? { on: true, waiting: waiting.length } : who === "admin" ? { on: false, waiting: 0 } : undefined)
  await stubBackend(page, testInfo, {
    [`/project/${P}/triage`]: () => {
      queueReads++
      if (refusal) return withStatus(503, { msg: refusal })
      return { msg: "ok", data: { on: triageOn, requests: waiting, can_decide: canDecide } }
    },
    "/task/triage/": (url: URL, request: Request) => {
      const task = url.pathname.split("/").at(-2)!
      const body = JSON.parse(request.postData() || "{}") as Record<string, unknown>
      decisions.push({ task, body })
      if (body.decision === "accept" && task === API_TASK.task_uuid && !prioritised) return withStatus(409, { msg: "Give it a priority before accepting it." })
      // A snoozed task leaves the server's queue until its time (H, business/Triage Snooze).
      if (body.decision === "snooze") snoozed.push(...waiting.filter((r) => r.task_uuid === task))
      waiting = waiting.filter((r) => r.task_uuid !== task)
      return { msg: "Decided." }
    },
    "/task/updateTaskPriority": (_url: URL, request: Request) => {
      priorities.push(JSON.parse(request.postData() || "{}"))
      prioritised = true
      return { msg: "ok" }
    },
    [`/project/${P}/triage/rota`]: (_url: URL, request: Request) => {
      if (request.method() === "GET") {
        if (rotaPuts.length) rotaReadsAfterSave++
        return { msg: "ok", data: { rota, can_manage: who === "admin" } }
      }
      const body = JSON.parse(request.postData() || "{}") as { people: string[]; weeks: number; start: string }
      rotaPuts.push(body)
      rota = { ...body, on_duty: body.people[0] ?? "", next_change: body.people.length > 1 ? new Date(Date.now() + 7 * 86_400_000).toISOString() : "" }
      return { msg: "Saved.", data: { rota } }
    },
    [`/project/${P}/triage/mailbox/test`]: (_url: URL, request: Request) => {
      mailTests.push(JSON.parse(request.postData() || "{}"))
      return testRefusal ? withStatus(422, { msg: testRefusal }) : { msg: "Connected." }
    },
    [`/project/${P}/triage/mailbox`]: (_url: URL, request: Request) => {
      if (request.method() === "GET") return who === "admin" ? { msg: "ok", data: mailbox } : withStatus(403, { msg: "Only the project's admins connect its mailbox." })
      if (request.method() === "DELETE") {
        mailDeletes++
        mailbox = { connected: false }
        return { msg: "Disconnected." }
      }
      const body = JSON.parse(request.postData() || "{}") as { host: string; port: number; tls: string; username: string; folder: string; paused: boolean }
      mailPuts.push(body)
      if (refusedSave) {
        const msg = refusedSave
        refusedSave = ""
        return withStatus(400, { msg })
      }
      mailbox = DEMO
        ? { connected: true, connected_as: "", host: "demo.invalid", port: 993, tls: "tls", folder: body.folder || "INBOX" }
        : { connected: true, connected_as: body.username, host: body.host, port: body.port, tls: body.tls, folder: body.folder || "INBOX" }
      if (body.paused) mailbox.paused_reason = "admin"
      return { msg: "Saved.", data: mailbox }
    },
    [`/project/${P}/rules/runs`]: { msg: "ok", data: null },
    [`/project/${P}/rules`]: (_url: URL, request: Request) => {
      if (request.method() === "GET") return { msg: "ok", data: { rules, can_manage: who === "admin", templates: null, max: 50 } }
      const body = JSON.parse(request.postData() || "{}") as Record<string, unknown>
      ruleSaves.push(body)
      const saved = { ...body, id: "9e0a0000-0000-4000-8000-00000000b001", created_by: SAM.user_uuid, run_count: 0, last_run_at: null, updated_at: new Date().toISOString() }
      rules = [...(rules ?? []), saved]
      return { msg: "ok", data: saved }
    },
    [`/project/${P}/policies`]: (url: URL, request: Request) => {
      const pol = (key: string, value: boolean) => ({ key, kind: "bool", label: key, help: "", value, default: false, is_set: value })
      if (request.method() === "GET") return { msg: "ok", data: [pol("projects.triage", triageOn), pol("projects.triage.priority", false)] }
      const value = !!(JSON.parse(request.postData() || "{}") as { value?: boolean }).value
      if (url.pathname.endsWith("/projects.triage")) {
        triageOn = value
        if (value && waiting.length === 0) waiting = [FORM_TASK, API_TASK]
      }
      return { msg: "ok", data: pol(url.pathname.split("/").at(-1)!, value) }
    },
    [`/project/${P}?`]: () => ({ msg: "ok", data: { ...info(), project_task_count: 0, project_tasks: [] }, pageCount: 1 }),
    [`/project/taskList/${P}`]: () => ({ msg: "ok", data: { ...info(), project_task_count: 0, project_tasks: [] }, pageCount: 1 }),
    [`/project/taskListForKanban/${P}`]: () => ({ msg: "ok", data: { ...info(), project_tasks_todo: [], project_tasks_done_count: 0 } }),
    [`/project/info/${P}`]: () => ({ msg: "ok", data: info() }),
    [`/project/membersInfo/${P}`]: () => ({ msg: "ok", data: info() }),
    [`/project/memberWithAdminFlag/${P}`]: () => ({ msg: "ok", data: info() }),
    [`/project/${P}/forms`]: { msg: "ok", data: { forms: null, can_edit: true } },
    "/user/dm-ai-targets": { msg: "ok", data: null },
    [`/project/${P}/timeline`]: { msg: "ok", data: { tasks: [ORIGINAL, { task_uuid: "9e0a0000-0000-4000-8000-00000000a004", task_name: "Badge reader at the side door", task_status: "in_progress" }], milestones: [], dependencies: [] } },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: false } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    [`/project/${P}/releases`]: { msg: "ok", data: { releases: [], can_edit: false } },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/forecast`]: { msg: "ok", data: null },
    "/notices": { msg: "ok", data: [] },
    "/task/views": { msg: "ok", data: [] },
    "/entities": { msg: "ok", data: [{ kind: "project", id: P, access: "edit", data: { project_name: "Support desk" }, topic: `project/${P}` }] },
  })
  await page.goto(`/app/project/${P}?tab=${tab}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  return {
    decisions, priorities, rotaPuts, ruleSaves, mailPuts, mailTests,
    mailDeletes: () => mailDeletes,
    queueReads: () => queueReads,
    rotaReadsAfterSave: () => rotaReadsAfterSave,
    readAnswers: () => void (refusal = ""),
    // A snoozed task's time has come: the server's queue has it again.
    wake: () => void (waiting = [...snoozed.splice(0), ...waiting]),
  }
}

const triageTab = (page: Page) => page.getByRole("tab", { name: /Triage/ })
const rowOf = (page: Page, name: string) => page.locator("[data-task-id]", { hasText: name })
const lit = (page: Page) => page.locator("[data-task-id][data-highlighted]")
const footer = (page: Page) => page.locator("[data-triage-actions]")
const press = (screen: Screen, el: ReturnType<Page["locator"]>) => (screen.hasTouch ? el.tap() : el.click())
/** A pick (the house select): open it, then choose. */
async function choose(page: Page, screen: Screen, scope: ReturnType<Page["locator"]>, label: string, option: string) {
  await press(screen, scope.getByRole("combobox", { name: label }))
  await press(screen, page.getByRole("option", { name: option, exact: true }))
}
/** The page is shown again: the queue and the rota read again (lib/lazy/useKeptRead). */
const shownAgain = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")))

/** A decision: its key on a computer, its button in the pinned footer on a phone. */
async function decide(page: Page, screen: Screen, key: string, button: RegExp) {
  if (screen.hasTouch) await footer(page).getByRole("button", { name: button }).tap()
  else await page.keyboard.press(key)
}

/** Copy and values show whole at every width: nothing in `box` (or the box itself) cuts its text off. */
async function expectNotClipped(box: Locator, what: string) {
  const cut = await box.evaluate((root) =>
    [root, ...root.querySelectorAll("*")]
      .filter((el) => !(el instanceof SVGElement) && getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth)
      .map((el) => `${el.tagName.toLowerCase()} ${el.scrollWidth}>${el.clientWidth} "${(el.textContent ?? "").slice(0, 40)}"`),
  )
  expect(cut, `${what} is cut off`).toEqual([])
}

for (const scheme of SCHEMES) {
  for (const screen of SCREENS) {
    test.describe(`Triage, ${screen.name}, ${scheme}`, () => {
      test.use(screenUse(screen, scheme))
      test.beforeEach(async ({ page }) => {
        await page.addInitScript((t) => localStorage.setItem("ui-theme", t), scheme)
      })

      test("a form's task is declined with a reason, the next is refused until it has a priority, then accepted", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { decisions, priorities } = await open(page, testInfo, "admin")
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        await expect(tab).toContainText("2")
        await (screen.hasTouch ? tab.tap() : tab.click())
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 30_000 })
        await expect(rowOf(page, "Printer on 3 is jammed")).toContainText("Asha Rao")
        await expect(lit(page)).toContainText("Printer on 3 is jammed")
        await reviewShot(page, "triage-rows", scheme)

        // 2: a reason first.
        await decide(page, screen, "2", /^Decline/)
        const dialog = page.getByRole("dialog", { name: /Decline/ })
        await expect(dialog).toBeVisible()
        await dialog.getByRole("textbox", { name: /Why/ }).fill("Facilities handles printers")
        await reviewShot(page, "triage-decline", scheme)
        await dialog.getByRole("button", { name: "Decline" }).click()
        await expect(rowOf(page, "Printer on 3 is jammed")).toHaveCount(0)
        expect(decisions[0]).toEqual({ task: FORM_TASK.task_uuid, body: { decision: "decline", reason: "Facilities handles printers" } })
        // The next row is lit.
        await expect(lit(page)).toContainText("VPN drops at noon")

        // 1: refused, in the server's words; the row stays.
        await decide(page, screen, "1", /^Accept/)
        await expect(page.getByRole("alert").filter({ hasText: "Give it a priority before accepting it." })).toBeVisible()
        await expect(rowOf(page, "VPN drops at noon")).toBeVisible()

        // P: the house priority list.
        await decide(page, screen, "p", /^Priority/)
        await page.getByRole("option", { name: /High/ }).click()
        await expect.poll(() => priorities.length).toBe(1)
        expect(priorities[0]).toMatchObject({ task_uuid: API_TASK.task_uuid, task_priority: "high" })

        // 1: accepted; the queue is empty and says what arrives here.
        await decide(page, screen, "1", /^Accept/)
        await expect(rowOf(page, "VPN drops at noon")).toHaveCount(0)
        await expect(page.getByText(/Nothing waits in triage/)).toBeVisible()
        await reviewShot(page, "triage-empty", scheme)
        await expectEveryCallAnswered(page)
      })

      test("a waiting task is marked a duplicate of the original, picked with the house task picker", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { decisions } = await open(page, testInfo, "admin")
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        await (screen.hasTouch ? tab.tap() : tab.click())
        await expect(lit(page)).toContainText("Printer on 3 is jammed", { timeout: 30_000 })

        // 3: the project's own tasks, less those waiting.
        await decide(page, screen, "3", /^Duplicate/)
        // The picker's own list: on a computer the queue (a listbox of its own) stays readable beside it.
        const picker = page.getByRole("listbox").filter({ has: page.getByRole("option", { name: /Printer on 2 is jammed/ }) })
        const original = picker.getByRole("option", { name: /Printer on 2 is jammed/ })
        await expect(original).toBeVisible({ timeout: 30_000 })
        await expect(picker.getByRole("option", { name: /VPN drops at noon/ })).toHaveCount(0)
        await reviewShot(page, "triage-duplicate", scheme)
        await (screen.hasTouch ? original.tap() : original.click())
        await expect(rowOf(page, "Printer on 3 is jammed")).toHaveCount(0)
        expect(decisions[0]).toEqual({ task: FORM_TASK.task_uuid, body: { decision: "duplicate", duplicate_of: ORIGINAL.task_uuid } })
        await expect(lit(page)).toContainText("VPN drops at noon")
        await expectEveryCallAnswered(page)
      })

      test("a project with triage off draws no tab and asks nothing about triage; its admin turns it on from the tools", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { queueReads } = await open(page, testInfo, "admin", { on: false })
        const actions = page.getByRole("button", { name: "Project actions" })
        await expect(actions).toBeVisible({ timeout: 60_000 })
        await expect(triageTab(page)).toHaveCount(0)
        expect(queueReads()).toBe(0)
        await (screen.hasTouch ? actions.tap() : actions.click())
        const entry = page.getByRole("menuitem", { name: "Triage" }).or(page.getByRole("button", { name: "Triage", exact: true }))
        await (screen.hasTouch ? entry.first().tap() : entry.first().click())
        const sheet = page.getByRole("dialog", { name: /Triage/ })
        await expect(sheet).toBeVisible({ timeout: 30_000 })
        await reviewShot(page, "triage-settings", scheme)
        await sheet.getByRole("switch", { name: "Triage on" }).click()
        await expect(sheet.getByRole("switch", { name: "Triage on" })).toBeChecked()
        // The sheet is modal: the page behind it is drawn but hidden from reading until it closes.
        await page.keyboard.press("Escape")
        await expect(sheet).toHaveCount(0)
        await expect(triageTab(page)).toBeVisible({ timeout: 30_000 })
        await expectEveryCallAnswered(page)
      })

      test("a queue the server can't read says its words; offline it waits for the network; back online, a retry brings the rows", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const words = "Triage is moving to a new home. Try again in a minute."
        const { readAnswers } = await open(page, testInfo, "admin", { tab: "triage", readFails: words })
        await expect(page.getByRole("alert").filter({ hasText: words })).toBeVisible({ timeout: 60_000 })
        await reviewShot(page, "triage-error", scheme)
        // Offline only once the page has loaded. A file still on its way fails then as a boot file, and back online the page
        // reloads itself to fetch it (lib/chunkRecoveryScript): the queue was drawn afresh with the server's rows, and the tap
        // below waited 240 s for a Try again that had gone (INTEGRATOR-499: LIVE 13/16; E2ERACE-1, 9 Dec: a reload each time).
        await page.waitForLoadState("load", { timeout: 30_000 })
        await page.context().setOffline(true)
        await expect(page.getByText(/Triage shows when you.re back online/)).toBeVisible({ timeout: 15_000 })
        await reviewShot(page, "triage-offline", scheme)
        await page.context().setOffline(false)
        const retry = page.getByRole("button", { name: "Try again" })
        await expect(retry).toBeVisible({ timeout: 15_000 })
        readAnswers()
        await (screen.hasTouch ? retry.tap() : retry.click())
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 30_000 })
        await expect(page.getByRole("alert").filter({ hasText: words })).toHaveCount(0)
        await expectEveryCallAnswered(page)
      })

      // linear-21 H4: from the triage settings, an admin sets who is on duty and a rule on arriving work.
      test("an admin sets the on-duty rota and a rule on arriving work from the triage settings; the queue says who is on duty", async ({ page }, testInfo) => {
        test.setTimeout(300_000)
        const { rotaPuts, ruleSaves, rotaReadsAfterSave } = await open(page, testInfo, "admin", { tab: "triage" })
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 60_000 })
        await expect(page.getByTestId("triage-on-duty")).toContainText("Nobody is on triage duty")
        await press(screen, page.getByRole("button", { name: /Triage settings/ }))
        const sheet = page.getByRole("dialog", { name: /Triage/ })
        const rotaBox = sheet.getByTestId("triage-rota")
        await expect(rotaBox).toContainText("Nobody is on triage duty", { timeout: 30_000 })
        await reviewShot(page, "triage-rota-empty", scheme)
        await press(screen, rotaBox.getByRole("button", { name: "sam", exact: true }))
        await choose(page, screen, rotaBox, "Turn length", "2 weeks")
        await reviewShot(page, "triage-rota-edit", scheme)
        await expectNotClipped(rotaBox.getByRole("button", { name: /^First turn starts/ }), "the first turn's date")
        await press(screen, sheet.getByRole("button", { name: "Save rota" }))
        await expect(rotaBox).toContainText("sam is on duty")
        // The queue's own line hears the save at once, the sheet still open: no reload, no refocus, and no read of the
        // rota after the PUT (V-1227: a kept write reaches every mounted reader of its path).
        await expect(page.getByTestId("triage-on-duty")).toContainText("On duty: sam")
        expect(rotaReadsAfterSave()).toBe(0)
        await reviewShot(page, "triage-rota-saved-on-duty", scheme)
        expect(rotaPuts).toHaveLength(1)
        expect(rotaPuts[0]).toMatchObject({ people: [SAM.user_uuid], weeks: 2 })
        expect(String(rotaPuts[0].start)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        // Nothing scrolls sideways on a phone.
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)

        // The rules on arrival: the sheet gives way to the project's one rules dialog, on those rules.
        await press(screen, sheet.getByRole("button", { name: /Set rules on arrival/ }))
        const rulesBox = page.getByRole("dialog", { name: "Rules on arrival" })
        await expect(rulesBox).toContainText("No rules on arrival yet")
        await press(screen, rulesBox.getByRole("button", { name: /New rule/ }))
        const builder = page.locator("[data-rule-builder]")
        await expect(builder.getByRole("combobox", { name: "Trigger" })).toContainText("Work arrives in triage")
        await choose(page, screen, builder, "Door", "API")
        await choose(page, screen, builder, "Into status", "In progress")
        await reviewShot(page, "triage-arrival-rule", scheme)
        // The rule's pool to share work among: the same people chips the rota uses (PeopleChips), tapped on a phone too.
        await press(screen, builder.getByRole("button", { name: /Add an action/ }))
        await press(screen, builder.getByRole("combobox", { name: "Action" }).nth(1))
        await press(screen, page.getByRole("option", { name: "Assign it", exact: true }))
        await press(screen, builder.getByRole("group", { name: "Among" }).getByRole("button", { name: "sam", exact: true }))
        await press(screen, page.getByRole("button", { name: "Make rule" }))
        await expect(page.getByRole("dialog", { name: "Rules on arrival" })).toContainText("came in by API")
        expect(ruleSaves).toHaveLength(1)
        expect(ruleSaves[0]).toMatchObject({ trigger_type: "task_arrived", conditions: { items: [{ field: "source", op: "is", value: "api" }] }, actions: [{ type: "triage", decision: "accept", status: "inProgress" }, { type: "assign", assign: "round_robin", user_ids: [SAM.user_uuid] }] })
        // Closed, the sheet comes back; closed too, the queue says who is on duty.
        await page.keyboard.press("Escape")
        await expect(page.getByRole("dialog", { name: /Triage/ })).toBeVisible()
        await page.keyboard.press("Escape")
        // Still without a refocus. (The sheet read the rota again when it came back from the rules dialog: its own read.)
        await expect(page.getByTestId("triage-on-duty")).toContainText("On duty: sam")
        await expectEveryCallAnswered(page)
      })

      test("H snoozes a task: it leaves the queue, and comes back when the server has it again", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { decisions, wake } = await open(page, testInfo, "admin", { tab: "triage" })
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 60_000 })
        await expect(lit(page)).toContainText("Printer on 3 is jammed")
        if (screen.hasTouch) await footer(page).getByRole("button", { name: /^Snooze/ }).tap()
        else await page.keyboard.press("h")
        await press(screen, page.getByRole("menuitem", { name: /In 1 hour/ }))
        await expect(rowOf(page, "Printer on 3 is jammed")).toContainText("Snoozed until")
        // The queue's line counts as the server's count does (V-1260): the tab's badge holds the snoozed row
        // back, and so does the line, naming it apart.
        await expect(triageTab(page)).toContainText("1")
        await expect(page.getByText("1 waiting, 1 snoozed", { exact: true })).toBeVisible()
        await reviewShot(page, "triage-queue-snoozed", scheme)
        expect(decisions[0]).toMatchObject({ task: FORM_TASK.task_uuid, body: { decision: "snooze" } })
        await shownAgain(page)
        await expect(rowOf(page, "Printer on 3 is jammed")).toHaveCount(0)
        wake()
        await shownAgain(page)
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible()
        await expect(rowOf(page, "Printer on 3 is jammed")).not.toContainText("Snoozed")
        await expectEveryCallAnswered(page)
      })

      test("a member who may not decide reads the queue with no decisions offered", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { decisions } = await open(page, testInfo, "member", { tab: "triage", canDecide: false, onDuty: true })
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 60_000 })
        await expect(page.getByRole("button", { name: /Triage settings/ })).toHaveCount(0)
        // The member reads who is on duty, with nothing to change it.
        const duty = page.getByTestId("triage-on-duty")
        await expect(duty).toContainText("On duty: sam")
        await expect(duty.getByRole("button")).toHaveCount(0)
        await reviewShot(page, "triage-rota-member", scheme)
        await expectNotClipped(page.getByText(/^You can read what waits here/), "the member's read-only sentence")
        await expect(footer(page).getByRole("button", { name: /^Accept/ })).toHaveCount(0)
        if (!screen.hasTouch) await page.keyboard.press("1")
        expect(decisions).toEqual([])
        await reviewShot(page, "triage-member", scheme)
        await expectEveryCallAnswered(page)
      })

      test("a project with no tasks says what waits in its Triage, and the words open the tab (V-1156)", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await open(page, testInfo, "admin")
        // Its header says what waits, not "No tasks yet" beside an empty grey slot.
        const waiting = page.getByRole("button", { name: "2 waiting in Triage" })
        await expect(waiting).toBeVisible({ timeout: 60_000 })
        // The header's row says it in place of "No tasks yet" (the list's own empty state may say that below).
        await expect(waiting.locator("xpath=ancestor::*[2]")).not.toContainText("No tasks yet")
        // The forecast answered with nothing to say: no slot is held for it, and the words don't move once it's in.
        await expect(page.locator("[data-forecast='loading']")).toHaveCount(0, { timeout: 30_000 })
        const at = await waiting.boundingBox()
        await page.waitForTimeout(500)
        expect(await waiting.boundingBox(), "the header's words stay put").toEqual(at)
        await expectNotClipped(waiting, "the waiting words")
        await reviewShot(page, "triage-header-waiting", scheme)
        await press(screen, waiting)
        await expect(triageTab(page)).toHaveAttribute("aria-selected", "true")
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 30_000 })
        await expectEveryCallAnswered(page)
      })

      // V-1260 (3), kept: on a phone the chips row holds its 32 px from the first paint for four chips that each
      // load on their own (health, the lazy forecast, links, goal), so none of them pushes the tabs down when it
      // comes. Closing it once all four answer empty needs each to say it's still loading; until then the row
      // stays, and this test keeps its frame and its CLS.
      test("on a phone the chips row holds its place under the glance line while its chips load (V-1260)", async ({ page }, testInfo) => {
        test.skip(!screen.hasTouch, "a computer draws the project's header line, with no chips row")
        test.setTimeout(240_000)
        // Every shift the page makes on its own, as the browser scores it (CLS), from the first paint.
        await page.addInitScript(() => {
          const w = window as unknown as { __cls: number }
          w.__cls = 0
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__cls += e.value
          }).observe({ type: "layout-shift", buffered: true })
        })
        await open(page, testInfo, "admin")
        await expect(triageTab(page)).toBeVisible({ timeout: 60_000 })
        await reviewShot(page, "project-header-band", scheme)
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls)
        // Kept beside the frames, so a run on the base and one on the head compare the shift the row's closing costs.
        if (process.env.SHOTS_DIR) appendFileSync(`${process.env.SHOTS_DIR}/cls.txt`, `V-1260 CLS ${screen.name} ${scheme} ${cls.toFixed(4)}\n`)
        testInfo.annotations.push({ type: "cls", description: cls.toFixed(4) })
        // The row keeps its place, so nothing below it moved for it: the page's shift stays small.
        const row = await page.locator("[data-project-chips]").boundingBox()
        expect(row?.height, "the chips row holds its 32 px").toBe(32)
        expect(cls, "the header's parts arrive without moving the page").toBeLessThan(0.1)
        await expectEveryCallAnswered(page)
      })

      test("the lit row's decision bar keeps one row, Priority whole on it, each button the house height and no narrower than its label, a 44 px tap on a phone (V-1156, V-1260: 360 and 390)", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await open(page, testInfo, "admin", { tab: "triage" })
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 60_000 })
        const bar = footer(page)
        await expect(bar.getByRole("button", { name: /^Priority/ })).toBeVisible()
        // A 360 px Android phone as well as 390 (V-1260): Priority stays whole on the bar's one row.
        for (const width of screen.hasTouch ? [360, screen.width] : [screen.width]) {
        await page.setViewportSize({ width, height: screen.height })
        const buttons = await bar.getByRole("button").evaluateAll((els) =>
          els.map((el) => {
            const r = el.getBoundingClientRect()
            // How tall a tap it takes down its middle: the rows above and below it that still land on it.
            let hit = 0
            for (let y = Math.floor(r.top) - 12; y <= Math.ceil(r.bottom) + 12; y++) {
              const at = document.elementFromPoint(r.left + r.width / 2, y)
              if (at && el.contains(at)) hit++
            }
            // Its words' line boxes: one, however its key hint sits beside them.
            const tops: number[] = []
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
              if (!n.textContent?.trim()) continue
              const text = document.createRange()
              text.selectNodeContents(n)
              for (const x of text.getClientRects()) if (x.width > 0) tops.push(x.top)
            }
            tops.sort((a, b) => a - b)
            const lines = tops.filter((t, i) => i === 0 || t - tops[i - 1] > 6).length || 1
            // Its words and its icon inside its box: none of it hangs out of the button.
            const parts = [...el.querySelectorAll("svg, kbd")].map((x) => x.getBoundingClientRect()).filter((x) => x.width > 0)
            const words = document.createRange()
            words.selectNodeContents(el)
            parts.push(words.getBoundingClientRect())
            const fits = parts.every((x) => x.left >= r.left - 0.5 && x.right <= r.right + 0.5)
            return { name: (el.textContent || el.getAttribute("aria-label") || "").trim(), top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width), lines, fits, hit }
          }),
        )
        expect(buttons.length, "the bar's five decisions and the status menu").toBe(6)
        expect(new Set(buttons.map((b) => b.top)).size, `the decision bar is one row at ${width}: ${JSON.stringify(buttons)}`).toBe(1)
        for (const b of buttons) {
          expect(b.height, `${b.name} keeps the house height`).toBe(28)
          expect(b.lines, `${b.name} is one line at ${width}`).toBe(1)
          expect(b.fits, `${b.name} is no narrower than its label at ${width}`).toBe(true)
          // A finger's 44 px: the bar's padding above and below each button takes its tap.
          if (screen.hasTouch) expect(b.hit, `${b.name} takes a tap 44 px tall at ${width}`).toBeGreaterThanOrEqual(44)
        }
        await expectNotClipped(bar, "the decision bar")
        await reviewShot(page, "triage-decision-bar", scheme)
        }
        await expectEveryCallAnswered(page)
      })

      // UX-REVIEW 7 Dec A16: X picks the lit row, and the picked row's tint was a class nothing defined
      // (bg-accent-soft), so a pick showed nothing. It takes the picked-row tint the app's lists have (bg-sel).
      test("X picks the lit row, and the picked row shows it", async ({ page }, testInfo) => {
        test.skip(screen.hasTouch, "X is a key")
        test.setTimeout(240_000)
        await open(page, testInfo, "admin", { tab: "triage" })
        const row = rowOf(page, "Printer on 3 is jammed")
        await expect(lit(page)).toContainText("Printer on 3 is jammed", { timeout: 60_000 })
        await page.keyboard.press("x")
        await expect(row).toHaveAttribute("aria-selected", "true")
        // The light moves on, so what the row shows is its pick alone (a lit row has the hover tint).
        await page.keyboard.press("j")
        await expect(lit(page)).not.toContainText("Printer on 3 is jammed")
        const tint = await row.evaluate((el) => getComputedStyle(el).backgroundColor)
        expect(tint, "the picked row's tint").not.toMatch(/^(transparent|rgba\(0, 0, 0, 0\))$/)
        await reviewShot(page, "triage-picked", scheme)
      })

      // The mail door on screen (linear-21): the project's admins connect its mailbox in the triage sheet. The
      // demo's build draws the practice mailbox (no server or password fields: never real mail, never a real password).
      test("an admin connects the project's mailbox from the triage settings, tests it and pauses it; the paused reason says what to do", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const { mailPuts, mailTests } = await open(page, testInfo, "admin")
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        // The sheet's button sits in the Triage tab's bar.
        await (screen.hasTouch ? tab.tap() : tab.click())
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 30_000 })
        await press(screen, page.getByRole("button", { name: /Triage settings/ }))
        const sheet = page.getByRole("dialog", { name: /Triage/ })
        const mail = sheet.getByTestId("triage-mail")
        await expect(mail).toContainText("waits here as a request", { timeout: 30_000 })
        await mail.scrollIntoViewIfNeeded()
        if (DEMO) {
          await expect(mail).toContainText("No real mail is read")
          await expect(sheet.locator('input[type="password"]')).toHaveCount(0)
          await reviewShot(page, "triage-mail-connect", scheme)
          await press(screen, mail.getByRole("button", { name: "Connect the practice mailbox" }))
        } else {
          await press(screen, mail.getByRole("button", { name: "Connect a mailbox" }))
          await mail.getByLabel("Mail server").fill("imap.example.com")
          await mail.getByLabel("Username").fill("support@example.com")
          await mail.getByLabel("Password").fill("not-a-real-password")
          await reviewShot(page, "triage-mail-connect", scheme)
          await press(screen, sheet.getByTestId("triage-actions-footer").getByRole("button", { name: "Connect mailbox" }))
        }
        await expect(mail).toContainText(DEMO ? "Connected to demo.invalid" : "Connected as support@example.com")
        await expect(mail).toContainText("Not checked yet")
        expect(mailPuts).toHaveLength(1)
        expect(mailPuts[0]).toMatchObject({ port: 993, tls: "tls", folder: "INBOX", paused: false })
        await press(screen, mail.getByRole("button", { name: "Test the mailbox" }))
        await expect(mail.getByRole("status")).toContainText("Connected.")
        expect(mailTests[0]).toMatchObject({ password: "" })
        await reviewShot(page, "triage-mail-connected", scheme)
        await press(screen, mail.getByRole("button", { name: "Pause" }))
        await expect(sheet.getByTestId("triage-mail-paused")).toContainText("Paused by an admin")
        // The note draws its own ground: a class with no colour token behind it draws none (CR-522 F1).
        expect(await sheet.getByTestId("triage-mail-paused").evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe("rgba(0, 0, 0, 0)")
        expect(mailPuts.at(-1)).toMatchObject({ paused: true, password: "" })
        await reviewShot(page, "triage-mail-paused", scheme)
        // Every button a finger's 44 px tall on a phone, and nothing scrolls sideways.
        if (screen.hasTouch) {
          const heights = await mail.getByRole("button").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)))
          for (const h of heights) expect(h, "a mail button takes a finger").toBeGreaterThanOrEqual(44)
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
        await expectNotClipped(mail, "the mail section")
        await press(screen, mail.getByRole("button", { name: "Resume" }))
        await expect(sheet.getByTestId("triage-mail-paused")).toHaveCount(0)
        await expectEveryCallAnswered(page)
      })

      test("a test the server refuses says its words, and the mail door's sender shows in the queue as Mail", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const box: MailView = { connected: true, connected_as: DEMO ? "" : "support@example.com", host: DEMO ? "demo.invalid" : "imap.example.com", port: 993, tls: "tls", folder: "INBOX", last_polled_at: new Date(Date.now() - 4 * 60_000).toISOString() }
        await open(page, testInfo, "admin", { mail: true, box, testRefusal: "The mail server refused that username and password." })
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        await (screen.hasTouch ? tab.tap() : tab.click())
        const row = rowOf(page, "Can we get invoices as PDF?")
        await expect(row).toBeVisible({ timeout: 30_000 })
        await expect(row).toContainText("Mail")
        await expect(row).toContainText("jo@client.example")
        await reviewShot(page, "triage-queue-mail-row", scheme)
        await press(screen, page.getByRole("button", { name: /Triage settings/ }))
        const mail = page.getByRole("dialog", { name: /Triage/ }).getByTestId("triage-mail")
        await expect(mail).toContainText("Last checked 4 m ago", { timeout: 30_000 })
        await press(screen, mail.getByRole("button", { name: "Test the mailbox" }))
        await expect(mail.getByRole("alert")).toContainText("The mail server refused that username and password.")
        await mail.scrollIntoViewIfNeeded()
        await reviewShot(page, "triage-mail-test-error", scheme)
        await expectEveryCallAnswered(page)
      })

      // forms06 (asana-06, jira-06): a message sent to triage waits with its SLA timer, in the lists' band, and links back to
      // the message; a form's request carries neither.
      test("a message sent to triage shows its SLA timer and links back to the message it came from", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await open(page, testInfo, "admin", { chat: true })
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        await (screen.hasTouch ? tab.tap() : tab.click())
        const row = rowOf(page, "Toner is out on 4")
        await expect(row).toBeVisible({ timeout: 30_000 })
        await expect(row).toContainText("Chat")
        await expect(row).toContainText("Jonas Weber")
        const chip = row.getByRole("img", { name: /^SLA: .+ left$/ })
        await expect(chip).toBeVisible({ timeout: 30_000 })
        await expect(chip).toHaveAttribute("data-sla", "medium")
        const link = row.getByRole("link", { name: "· the message" })
        await expect(link).toHaveAttribute("href", `/app/channel/${CHAT_CHANNEL}/${CHAT_POST}`)
        const form = rowOf(page, "Printer on 3 is jammed")
        await expect(form).toBeVisible()
        await expect(form.getByRole("link", { name: "· the message" })).toHaveCount(0)
        await expect(form.getByRole("img", { name: /^SLA/ })).toHaveCount(0)
        await expectNotClipped(row, "the chat row")
        await reviewShot(page, "triage-queue-chat-row", scheme)
        await expectEveryCallAnswered(page)
      })

      // R1 (MAIN 19 Nov): a marker password typed into the form, refused once and then saved, is nowhere after:
      // not in storage, IndexedDB, the URL, the console or an input's value. The demo's build has no password
      // field at all (its own test above), so this runs on a customer's build; the unit test carries it on the demo's.
      test("a password typed into the mailbox form is nowhere after it is sent: storage, the URL, the console, the page", async ({ page }, testInfo) => {
        test.skip(DEMO, "the demo's build draws no password field (checked above); components/work/triage/triageMailbox.test.tsx carries the marker there")
        test.setTimeout(240_000)
        const marker = `pw-marker-L21MW-${Math.random().toString(36).slice(2, 10)}`
        const lines: string[] = []
        page.on("console", (m) => lines.push(m.text()))
        const { mailPuts } = await open(page, testInfo, "admin", { saveRefusal: "Enter a host, and use TLS on port 993 or STARTTLS on port 143." })
        const tab = triageTab(page)
        await expect(tab).toBeVisible({ timeout: 60_000 })
        await (screen.hasTouch ? tab.tap() : tab.click())
        await expect(rowOf(page, "Printer on 3 is jammed")).toBeVisible({ timeout: 30_000 })
        await press(screen, page.getByRole("button", { name: /Triage settings/ }))
        const sheet = page.getByRole("dialog", { name: /Triage/ })
        const mail = sheet.getByTestId("triage-mail")
        await press(screen, mail.getByRole("button", { name: "Connect a mailbox" }))
        await mail.getByLabel("Mail server").fill("imap.example.com")
        await mail.getByLabel("Username").fill("support@example.com")
        await expect(mail.getByLabel("Password")).toHaveAttribute("autocomplete", "new-password")
        await mail.getByLabel("Password").fill(marker)
        await press(screen, sheet.getByTestId("triage-actions-footer").getByRole("button", { name: "Connect mailbox" }))
        await expect(mail.getByRole("alert")).toContainText("Enter a host")
        await expect(mail.getByLabel("Password")).toHaveValue("")
        await mail.getByLabel("Password").fill(marker)
        await press(screen, sheet.getByTestId("triage-actions-footer").getByRole("button", { name: "Connect mailbox" }))
        await expect(mail).toContainText("Connected as support@example.com")
        expect(mailPuts.map((b) => b.password)).toEqual([marker, marker])
        const found = await page.evaluate(async (m) => {
          const hits: string[] = []
          for (const [name, s] of [["localStorage", localStorage], ["sessionStorage", sessionStorage]] as const)
            for (let i = 0; i < s.length; i++) if ((s.getItem(s.key(i)!) ?? "").includes(m) || (s.key(i) ?? "").includes(m)) hits.push(`${name} ${s.key(i)}`)
          if (location.href.includes(m)) hits.push("url")
          for (const el of document.querySelectorAll("input, textarea")) if ((el as HTMLInputElement).value.includes(m)) hits.push("an input's value")
          if (document.documentElement.outerHTML.includes(m)) hits.push("the page")
          const dbs = (await indexedDB.databases?.()) ?? []
          for (const d of dbs) {
            if (!d.name) continue
            const db = await new Promise<IDBDatabase | null>((ok) => { const r = indexedDB.open(d.name!); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null) })
            if (!db) continue
            for (const store of db.objectStoreNames) {
              const all = await new Promise<unknown[]>((ok) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => ok([]) })
              if (JSON.stringify(all).includes(m)) hits.push(`indexedDB ${d.name}/${store}`)
            }
            db.close()
          }
          return hits
        }, marker)
        expect(found).toEqual([])
        expect(lines.filter((l) => l.includes(marker))).toEqual([])
        await expectEveryCallAnswered(page)
      })
    })
  }
}
