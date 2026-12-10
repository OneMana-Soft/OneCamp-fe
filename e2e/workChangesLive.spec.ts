import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test"

import { SAM, brokerOn, expectEveryCallAnswered, mqttConfig, reviewShot, stubBackend, untilStill, withStatus } from "./stubbedApp"

// A teammate's change reaches a board that is already open (projects WCL-2;
// ROWS asana-19 and jira-19), through the Work Change Log's one feed
// (lib/tasks/workChanges): an entry heard on the project's topic changes its
// card in place within a second, and what the app missed while its connection
// was down it reads from the log (GET /work/changes, from the place this
// device kept) once it is back. A place the log no longer has (a 410) keeps
// the log's head and reads the board again.
//
// Permission model: the feed grants nothing. The server answers each reader
// only the entries they may see; this applies them to what is open. A money
// field's value is its project's admins' only (V-698): its change comes with
// no value (refetch: true), and the app reads the task again as this member.

const P = "5d1c7e2a-8b4f-4c3d-9e6a-1f2b3c4d5e6f"
const T = "00000000-0000-4000-8000-0000000000b7"
const TEAMMATE = "00000000-0000-4000-8000-00000000d0e1"
const TOPIC = `project/${P}`
// MqttMessageType.Task_Changed and Task_Field (services/mqttService.ts).
const TASK_CHANGED = 40
const TASK_FIELD = 33
const NONE = "0001-01-01T00:00:00Z"
const BEFORE = "Draft launch email"
const AFTER = "Send launch email"
// A task the teammate makes while the board is open.
const NEW = "00000000-0000-4000-8000-0000000000c8"
const MADE = "Book the venue"
const ADMIN = { role: "admin", view: true, comment: true, create_tasks: true, edit_tasks: "all", delete_tasks: "all", log_time: true, post_updates: true, add_files: true, manage: true, manage_people: true, archive: true }
const project = { project_uuid: P, project_name: "Website relaunch", project_is_admin: 1, project_is_member: 1, project_members: [SAM], project_access: ADMIN }

/** An entry of the log, as GET /work/changes answers it. */
interface Entry {
  sequence: number
  kind: string
  resource_kind: "task"
  resource_uuid: string
  project_uuid: string
  diff: Record<string, unknown>
  actor: string
}

/** The server as the test sets it: the task's name, the log, the places it no longer has, and what the app read. */
interface Server {
  name: string
  log: Entry[]
  gone: string[]
  /** Every place GET /work/changes was asked for, in order ("" is the log's head). */
  reads: string[]
  /** How many times the board's tasks were read. */
  boardReads: number
  /** How many times the list's tasks were read. */
  listReads: number
  /** How many times the glance line's counts were read. */
  glanceReads: number
  /** While set, the board's reads wait for it: what the board shows meanwhile came from elsewhere. */
  boardHeld?: Promise<void>
  /** Tasks a teammate made since the board opened, in its To do column after the first. */
  made: { uuid: string; name: string }[]
  /** The task's Budget in cents, once set: the project then has that money field, shown on cards. */
  budget?: number
  /** The topics the member's settings name, when not the project's (as the server's do for every project they are in). */
  settings?: string[]
  /** The glance line's four counts, when not the board's own (V-1335: all four at once). */
  glance?: { open: number; done: number; overdue: number; due_this_week: number }
  /** Tasks waiting in the project's Triage, when it is on (the info's project_triage, V-1156). */
  triage?: number
  /** While set, the glance line's read waits for it: the line holds its 18px place meanwhile. */
  glanceHeld?: Promise<void>
}

/** The log as it is when the board opens: 41 entries from before, so its head is "41". */
function newServer(): Server {
  const log = Array.from({ length: 41 }, (_, i) => renamed(i + 1, BEFORE))
  return { name: BEFORE, log, gone: [], reads: [], boardReads: 0, listReads: 0, glanceReads: 0, made: [] }
}
const HEAD = "41"

/** The teammate renamed the task: entry `sequence` of the log. */
function renamed(sequence: number, name: string): Entry {
  return { sequence, kind: "task.updated", resource_kind: "task", resource_uuid: T, project_uuid: P, diff: { task_name: name }, actor: TEAMMATE }
}

/** The teammate's change `kind` to task `uuid`: entry `sequence` of the log. */
function changed(sequence: number, kind: string, uuid: string, diff: Record<string, unknown>): Entry {
  return { sequence, kind, resource_kind: "task", resource_uuid: uuid, project_uuid: P, diff, actor: TEAMMATE }
}

/** The entry as the server sends it on the project's topic (backend MESSAGE_TASK_CHANGED). */
function message(e: Entry) {
  return { type: TASK_CHANGED, data: { project_uuid: e.project_uuid, task_uuid: e.resource_uuid, sequence: e.sequence, kind: e.kind, diff: e.diff, by: e.actor } }
}

function task(server: Server, uuid = T, name = server.name) {
  return {
    task_uuid: uuid,
    task_name: name,
    task_status: "todo",
    task_priority: "medium",
    task_label: "",
    task_due_date: NONE,
    task_start_date: NONE,
    task_created_at: "2026-10-01T09:00:00Z",
    task_deleted_at: NONE,
    task_sub_task_count: 0,
    task_comment_count: 0,
    task_assignee: SAM,
    task_project: project,
    task_description: "",
    task_sub_tasks: [],
    task_comments: [],
    task_activities: [],
    task_attachments: [],
    task_blocked_by: [],
    task_blocks: [],
    task_fields: uuid === T && server.budget !== undefined ? { [BUDGET]: server.budget } : {},
  }
}

/** The project's board and the log's read, answered from `server`. */
async function stubBoard(page: Page, testInfo: TestInfo, server: Server) {
  await stubBackend(page, testInfo, {
    "/config/mqttConfig": mqttConfig(server.settings ?? [TOPIC]),
    // The log by place: the head's place for "", the entries after a kept one, and a 410 for one it no longer has.
    "/work/changes": (url: URL) => {
      const cursor = url.searchParams.get("cursor") ?? ""
      server.reads.push(cursor)
      if (server.gone.includes(cursor)) return withStatus(410, { msg: "That place in the log is gone" })
      const head = String(server.log.at(-1)?.sequence ?? 0)
      if (cursor === "") return { msg: "ok", data: { entries: [], cursor: head } }
      const entries = server.log.filter((e) => e.sequence > Number(cursor))
      return { msg: "ok", data: { entries, cursor: entries.length > 0 ? String(entries.at(-1)!.sequence) : cursor } }
    },
    // The glance line's four counts (V-1242 C): the task and those a teammate made since, all open.
    [`/project/${P}/glance`]: async () => {
      server.glanceReads++
      await server.glanceHeld
      return { msg: "ok", data: server.glance ?? { open: 1 + server.made.length, done: 0, overdue: 0, due_this_week: 0 } }
    },
    [`/project/taskListForKanban/${P}`]: async () => {
      server.boardReads++
      await server.boardHeld
      return {
        msg: "ok",
        data: {
          ...project,
          project_tasks_backlog: [],
          project_tasks_todo: [task(server), ...server.made.map((m) => task(server, m.uuid, m.name))],
          project_tasks_in_progress: [],
          project_tasks_in_review: [],
          project_tasks_done: [],
          project_tasks_canceled: [],
          project_tasks_done_count: 0,
          project_tasks_canceled_count: 0,
          project_column_counts: { backlog: 0, todo: 1 + server.made.length, inProgress: 0, inReview: 0, done: 0, canceled: 0 },
        },
      }
    },
    [`/project/taskList/${P}`]: () => {
      server.listReads++
      return { msg: "ok", data: { ...project, project_task_count: 1, project_tasks: [task(server)] }, pageCount: 1 }
    },
    // The timeline's reads and the docs' (V-1242 C: the glance line on a view with no list and no board): none here.
    [`/project/${P}/timeline`]: { msg: "ok", data: { tasks: [], total: 0, can_edit: true } },
    [`/project/${P}/milestones`]: { msg: "ok", data: { milestones: [], can_manage: true } },
    "/doc/children": { msg: "ok", data: { parent: "", nodes: [], hidden: 0, count: 0 } },
    "/task/info/": () => ({ msg: "ok", data: task(server) }),
    [`/project/info/${P}`]: () => ({ msg: "ok", data: server.triage === undefined ? project : { ...project, project_triage: { on: true, waiting: server.triage } } }),
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: true } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: true } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/forecast`]: {
      msg: "ok",
      data: { project_uuid: P, state: "starting", date: null, optimistic: null, pessimistic: null, by_pace: null, by_links: null, open: 1, unit: "tasks", per_week: 0, weeks: 0, held_by: [], held_count: 0 },
    },
    [`/project/${P}/statuses`]: { msg: "ok", data: { built_in: [], custom: [], colors: [], max: 20 } },
    [`/project/${P}/fields`]: () => ({ msg: "ok", data: { fields: server.budget === undefined ? [] : [BUDGET_FIELD], can_edit: true } }),
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/types`]: { msg: "ok", data: [], icons: [] },
    [`/project/${P}/estimates`]: { msg: "ok", data: { scale: null, kinds: [], can_edit: true } },
    "/task/views": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: { notices: [] } },
    "/entities": { msg: "ok", data: [{ kind: "project", id: P, access: "view", data: { project_name: project.project_name }, topic: TOPIC }] },
  })
}

const card = (page: Page, name: string) => page.locator("[data-board] [data-task-id]").filter({ hasText: name })

/** A value this device keeps in its Offline Store's meta, read without ever making the database. */
function keptOnDevice(page: Page, key: string) {
  return page.evaluate(
    (k) =>
      new Promise<unknown>((resolve) => {
        const open = indexedDB.open("onecamp-offline")
        open.onupgradeneeded = () => open.transaction?.abort()
        open.onerror = () => resolve(undefined)
        open.onsuccess = () => {
          const db = open.result
          if (!db.objectStoreNames.contains("meta")) {
            db.close()
            resolve(undefined)
            return
          }
          const read = db.transaction(["meta"], "readonly").objectStore("meta").get(k)
          read.onsuccess = () => {
            db.close()
            resolve(read.result)
          }
          read.onerror = () => {
            db.close()
            resolve(undefined)
          }
        }
      }),
    key,
  )
}

/**
 * The board (or another view, `tab`) open, then live: the app connects only
 * once the view shows and the device's store is the member's, so the first
 * catch-up (on the connection's subscriptions) reads the log's head and keeps
 * its place. The member's settings name the project's topic, as the server's
 * do (every project they are in), so the connection holds it on any view.
 */
async function openBoard(page: Page, testInfo: TestInfo, server: Server, tab: "kanban" | "list" | "timeline" | "docs" = "kanban") {
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await stubBoard(page, testInfo, server)
  const { broker, release } = await brokerOn(page, { held: true })
  await page.goto(`/app/project/${P}?tab=${tab}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  if (tab === "kanban") await expect(card(page, BEFORE)).toBeVisible({ timeout: 60_000 })
  else await expect(page.locator("[data-glance]").first()).toContainText("1 open", { timeout: 60_000 })
  await expect.poll(() => keptOnDevice(page, "member"), { timeout: 30_000 }).toBe(SAM.user_uuid)
  release()
  if (!server.settings) await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(TOPIC)
  await expect.poll(() => keptOnDevice(page, "work-cursor"), { timeout: 30_000 }).toBe(HEAD)
  expect(server.reads[0], "nothing kept on a new device: the first catch-up reads the head").toBe("")
  return broker
}

for (const [where, use] of [
  ["on a phone, by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
  ["on a laptop", { viewport: { width: 1280, height: 860 } }],
] as const) {
  test.describe(where, () => {
    test.use(use)

    test("a teammate's change shows on the open board within a second, in place", async ({ page }, testInfo) => {
      const server = newServer()
      const broker = await openBoard(page, testInfo, server)
      const boardReads = server.boardReads

      const change = renamed(42, AFTER)
      server.log.push(change)
      server.name = AFTER
      const sent = Date.now()
      expect(broker.publish(TOPIC, message(change)), "the app is live on the project's topic").toBe(1)
      await expect(card(page, AFTER)).toBeVisible({ timeout: 1_000 })
      const took = Date.now() - sent
      testInfo.annotations.push({ type: "live change on the board (ms)", description: String(took) })
      expect(took, "a teammate's change on an open board, within a second (asana-19)").toBeLessThan(1_000)
      await expect(card(page, BEFORE)).toHaveCount(0)
      expect(server.boardReads, "changed in place: the board isn't read again").toBe(boardReads)
      await expectEveryCallAnswered(page)
    })

    // V-1242 C: the realtime engine tells the glance line of its project's task changes, so it is live on every view
    // of the project: on the board, a teammate's new task reads its counts again, once.
    test("on the open board, a teammate's new task reads the glance's counts again, once", async ({ page }, testInfo) => {
      const server = newServer()
      const broker = await openBoard(page, testInfo, server)
      const glance = page.locator("[data-glance]").first()
      await expect(glance).toContainText("1 open")
      const reads = server.glanceReads

      server.made.push({ uuid: NEW, name: MADE })
      const created = changed(42, "task.created", NEW, { task_name: MADE })
      server.log.push(created)
      expect(broker.publish(TOPIC, message(created)), "the app is live on the project's topic").toBe(1)
      await expect(glance).toContainText("2 open", { timeout: 15_000 })
      expect(server.glanceReads, "one read for the change").toBe(reads + 1)
      await expectEveryCallAnswered(page)
    })

    // V-1242 C, on a view with no list and no board: nothing of the page hears the project's topic, the connection
    // holds it (the member's settings name it), the engine hears the teammate's change on it and tells the glance
    // line, which reads its counts again, once.
    for (const tab of ["timeline", "docs"] as const) {
      test(`on the ${tab}, with no list or board, a teammate's new task reads the glance's counts again, once`, async ({ page }, testInfo) => {
        const server = newServer()
        const broker = await openBoard(page, testInfo, server, tab)
        const glance = page.locator("[data-glance]").first()
        await expect(glance).toContainText("1 open")
        const reads = server.glanceReads

        server.made.push({ uuid: NEW, name: MADE })
        const created = changed(42, "task.created", NEW, { task_name: MADE })
        server.log.push(created)
        expect(broker.publish(TOPIC, message(created)), "the app is live on the project's topic").toBe(1)
        await expect(glance).toContainText("2 open", { timeout: 15_000 })
        expect(server.glanceReads, "one read for the change").toBe(reads + 1)
        expect([server.listReads, server.boardReads], "[list, board] reads: neither is on this view").toEqual([0, 0])
        await expectEveryCallAnswered(page)
      })
    }

    // V-1242 C, for the look (CR-474): the glance line's exact counts on the list and on the timeline, shot into the folder
    // REVIEW_SHOTS names (the laptop light, the phone dark). Without REVIEW_SHOTS the case is skipped.
    for (const tab of ["list", "timeline"] as const) {
      test(`on the ${tab}, the glance line's exact counts, for the look`, async ({ page }, testInfo) => {
        const dir = process.env.REVIEW_SHOTS
        test.skip(!dir, "REVIEW_SHOTS names the folder for the look's shots")
        const scheme = use.viewport.width < 640 ? "dark" : "light"
        await page.addInitScript((t) => localStorage.setItem("ui-theme", t), scheme)
        await page.emulateMedia({ colorScheme: scheme })
        await openBoard(page, testInfo, newServer(), tab)
        const glance = page.locator("[data-glance]").first()
        await expect(glance).toContainText("1 open")
        await untilStill(page)
        const name = `glance-${tab}-${use.viewport.width}-${scheme}`
        await glance.screenshot({ path: `${dir}/${name}.png` })
        await page.screenshot({ path: `${dir}/${name}-page.png` })
        await expectEveryCallAnswered(page)
      })
    }

    // V-1242 C, a member whose settings don't name the project's topic yet (added to the project after the connection
    // read them; the next connection's settings do): nothing tells the glance line live, and a teammate's change is
    // caught up from the work log when the tab is shown again, which tells the line: it reads its counts again, once.
    test("on the timeline, unnamed in the member's settings, a teammate's new task is caught up when the tab is shown again", async ({ page }, testInfo) => {
      const server = newServer()
      server.settings = []
      const broker = await openBoard(page, testInfo, server, "timeline")
      const glance = page.locator("[data-glance]").first()
      await expect(glance).toContainText("1 open")
      const reads = server.glanceReads

      server.made.push({ uuid: NEW, name: MADE })
      const created = changed(42, "task.created", NEW, { task_name: MADE })
      server.log.push(created)
      expect(broker.publish(TOPIC, message(created)), "nobody on the page holds the project's topic").toBe(0)
      await page.waitForTimeout(1_000)
      expect(server.glanceReads, "nothing heard, nothing read").toBe(reads)
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      await expect(glance).toContainText("2 open", { timeout: 15_000 })
      expect(server.glanceReads, "one read for what was caught up").toBe(reads + 1)
      await expectEveryCallAnswered(page)
    })

    // WCL-2b: on the demo, a task made while the boards were open never drew until a reload. Its task.created reads
    // the board again; its task.updated, 55 ms later, patched the board while that read was out, and the read that
    // held the new task was thrown away.
    test("a task a teammate makes while the board is open draws on it, though changes land while the board reads", async ({ page }, testInfo) => {
      const server = newServer()
      const broker = await openBoard(page, testInfo, server)
      const boardReads = server.boardReads
      // The board's read for the new task is held until the teammate's next changes have landed.
      let answerBoard = () => {}
      server.boardHeld = new Promise<void>((resolve) => (answerBoard = resolve))

      // The teammate makes a task: the board reads its tasks again.
      server.made.push({ uuid: NEW, name: MADE })
      const created = changed(42, "task.created", NEW, { task_name: MADE })
      server.log.push(created)
      expect(broker.publish(TOPIC, message(created)), "the app is live on the project's topic").toBe(1)
      await expect.poll(() => server.boardReads, { timeout: 15_000 }).toBeGreaterThan(boardReads)

      // While that read is out, the new task's fields change (its own task.updated) and so does the other task's
      // name: both are patched in place.
      const followed = changed(43, "task.updated", NEW, { task_priority: "high" })
      const rename = renamed(44, AFTER)
      server.log.push(followed, rename)
      server.name = AFTER
      expect(broker.publish(TOPIC, message(followed))).toBe(1)
      expect(broker.publish(TOPIC, message(rename))).toBe(1)
      await expect(card(page, AFTER), "the later change is patched in while the board's read is out").toBeVisible({ timeout: 15_000 })

      const answered = Date.now()
      answerBoard()
      await expect(card(page, MADE), "the task the teammate made draws, with no reload").toBeVisible({ timeout: 5_000 })
      const took = Date.now() - answered
      testInfo.annotations.push({ type: "new task on the board after its read (ms)", description: String(took) })
      expect(took, "a teammate's new task on an open board, within a second of its read (asana-19)").toBeLessThan(1_000)
      await expect(card(page, BEFORE)).toHaveCount(0)
      await expectEveryCallAnswered(page)
    })

    test("after a dropped connection, the board reads what it missed from the place it kept", async ({ page }, testInfo) => {
      const server = newServer()
      const broker = await openBoard(page, testInfo, server)
      // A page also reads its lists again once its topic is live again (useMqttTopic's onLive): that read is held,
      // so what the card shows before it answers came from the log.
      let answerBoard = () => {}
      server.boardHeld = new Promise<void>((resolve) => (answerBoard = resolve))

      expect(broker.drop(), "the broker drops the app's connection").toBe(1)
      // While the app is away the teammate renames the task: the log has it, and no message reaches the app.
      server.log.push(renamed(42, AFTER))
      server.name = AFTER
      expect(broker.publish(TOPIC, message(server.log.at(-1)!)), "nobody connected hears it").toBe(0)

      // The app comes back on its own, and catches up from its place.
      await expect.poll(() => broker.subscriptions(), { timeout: 30_000 }).toContain(TOPIC)
      await expect(card(page, AFTER), "patched from the log while the board's own read is still out").toBeVisible({ timeout: 15_000 })
      expect(server.reads.slice(1), "read from the place it kept").toContain(HEAD)
      await expect.poll(() => keptOnDevice(page, "work-cursor"), { timeout: 15_000 }).toBe("42")
      answerBoard()
      await expect(card(page, AFTER), "the board's read agrees").toBeVisible()
      await expect(card(page, BEFORE)).toHaveCount(0)
      await expectEveryCallAnswered(page)
    })

    test("a place the log no longer has keeps the log's head and reads the board again", async ({ page }, testInfo) => {
      const server = newServer()
      const broker = await openBoard(page, testInfo, server)
      const boardReads = server.boardReads

      expect(broker.drop()).toBe(1)
      // While the app is away the log moves on past its place (kept for so long, then trimmed): the change is only on the board.
      server.gone.push(HEAD)
      server.log = [renamed(90, AFTER)]
      server.name = AFTER

      await expect.poll(() => broker.subscriptions(), { timeout: 30_000 }).toContain(TOPIC)
      await expect(card(page, AFTER)).toBeVisible({ timeout: 15_000 })
      // The page also reads its lists again once its topic is live again (useMqttTopic's onLive), and that read goes
      // out before the catch-up has opened the device's store to find its place, so the card can show the change
      // before the log is asked anything (wH33, 31 Oct): the asks are waited for, never taken once.
      const asked = () => server.reads.lastIndexOf(HEAD)
      await expect.poll(asked, { message: "asked for the place it kept", timeout: 15_000 }).toBeGreaterThan(0)
      await expect.poll(() => server.reads[asked() + 1], { message: "then the log's head", timeout: 15_000 }).toBe("")
      expect(server.boardReads, "the board read again").toBeGreaterThan(boardReads)
      await expect.poll(() => keptOnDevice(page, "work-cursor"), { timeout: 15_000 }).toBe("90")
      await expectEveryCallAnswered(page)
    })
  })
}

// V-698: only a project's admins may read its money fields' values, so a money value's change reaches every member
// alike with no value (refetch: true): live, as MESSAGE_TASK_FIELD and as the log's own message, and in GET
// /work/changes. Each app reads the task again as itself. Applied as a value, it wrote null, and the admin's open
// board lost the amount until a reload. Sam is the project's admin here, so the read answers him the new amount.
const BUDGET = "00000000-0000-4000-8000-0000000000f1"
const BUDGET_FIELD = { id: BUDGET, project_id: P, name: "Budget", type: "money", options: [], currency: "INR", on_card: true, position: 0, filter_id: `field:${BUDGET}` }

/** The admin's change of the budget, as every member hears it: entry `sequence` of the log, with no value. */
const budgetTold = (sequence: number) => changed(sequence, "task.updated", T, { field_id: BUDGET, refetch: true })

/** An amount in cents as the page writes it in the field's currency. */
const amount = (page: Page, cents: number) => page.evaluate((c) => new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" }).format(c / 100), cents)

/** The board open with the task's budget at 1,200, its reads then held: what the card shows meanwhile is the app's own. */
async function openBudgetBoard(page: Page, testInfo: TestInfo) {
  const server = newServer()
  server.budget = 120_000
  const broker = await openBoard(page, testInfo, server)
  const [was, now] = [await amount(page, 120_000), await amount(page, 150_000)]
  await expect(card(page, BEFORE)).toContainText(was)
  const boardReads = server.boardReads
  let answerBoard = () => {}
  server.boardHeld = new Promise<void>((resolve) => (answerBoard = resolve))
  // An admin sets the budget to 1,500: the log has it, with no value.
  server.budget = 150_000
  server.log.push(budgetTold(42))
  return { server, broker, was, now, boardReads, answerBoard: () => answerBoard() }
}

for (const theme of ["light", "dark"] as const) {
  for (const [where, use] of [
    ["on a phone, by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ["on a laptop", { viewport: { width: 1280, height: 860 } }],
  ] as const) {
    test.describe(`a money field's change told with no value (V-698), ${where}, ${theme}`, () => {
      test.use({ ...use, colorScheme: theme })

      test("caught up from the log, the admin's amount stays on the card and is read again", async ({ page }, testInfo) => {
        const { server, was, now, boardReads, answerBoard } = await openBudgetBoard(page, testInfo)
        // No message reached the app; the tab is shown again, and it catches up from the place it kept.
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
        await expect.poll(() => keptOnDevice(page, "work-cursor"), { timeout: 15_000 }).toBe("42")
        expect(server.reads.slice(1), "read from the place it kept").toContain(HEAD)
        await expect.poll(() => server.boardReads, { message: "the board reads the task again", timeout: 15_000 }).toBeGreaterThan(boardReads)
        await expect(card(page, BEFORE), "the amount stays on the card while it reads").toContainText(was)
        await reviewShot(page, "money-catchup-reading", theme)
        answerBoard()
        await expect(card(page, BEFORE), "the card shows the amount the server answers").toContainText(now, { timeout: 15_000 })
        await reviewShot(page, "money-catchup", theme)
        await expectEveryCallAnswered(page)
      })

      test("heard live, the admin's amount stays on the card and is read again", async ({ page }, testInfo) => {
        const { broker, server, was, now, boardReads, answerBoard } = await openBudgetBoard(page, testInfo)
        const field = { type: TASK_FIELD, data: { task_uuid: T, project_uuid: P, field_id: BUDGET, value: null, refetch: true, by: TEAMMATE } }
        expect(broker.publish(TOPIC, field), "the app is live on the project's topic").toBe(1)
        expect(broker.publish(TOPIC, message(server.log.at(-1)!))).toBe(1)
        await expect.poll(() => server.boardReads, { message: "the board reads the task again", timeout: 15_000 }).toBeGreaterThan(boardReads)
        await expect(card(page, BEFORE), "the amount stays on the card while it reads").toContainText(was)
        answerBoard()
        await expect(card(page, BEFORE), "the card shows the amount the server answers").toContainText(now, { timeout: 15_000 })
        await reviewShot(page, "money-live", theme)
        await expectEveryCallAnswered(page)
      })
    })
  }
}

// V-1337 + V-1335 (CR-509 F1): the glance line by touch. Its buttons are a line of text, 18px tall: on a coarse pointer
// each answers a thumb over a box at least 44px tall (phone.css F3, data-touch-target), with nothing moved; and the
// four counts wrap where the width runs out, so on a phone the last never hides under the header's "..." button. The
// phone's line has no count buttons (its page passes no onPick): its one tap target is "N waiting in Triage". The count
// buttons are the tablet's and the laptop's (the desktop header from 640). At a fine pointer nothing changes.
const FOUR = { open: 2, overdue: 1, due_this_week: 1, done: 2 }
const EMPTY = { open: 0, overdue: 0, due_this_week: 0, done: 0 }

async function openGlance(page: Page, testInfo: TestInfo, server: Server, scheme: "light" | "dark") {
  await page.addInitScript((t) => {
    localStorage.setItem("oc_keys_tip_seen", "1")
    localStorage.setItem("ui-theme", t)
  }, scheme)
  await page.emulateMedia({ colorScheme: scheme })
  await stubBoard(page, testInfo, server)
  await brokerOn(page)
  await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
}

/** A button's hit area: its own box plus what its coarse-pointer ::before (phone.css F3) lays over it, and whether a thumb 1px inside
 * the area's top and bottom edges still lands on it (nothing clips the area or lies over it): for a line of text 18px
 * tall, 12px above and below the text. */
function hitBox(button: Locator) {
  return button.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const after = getComputedStyle(el, "::before")
    const laid = after.content !== "none" && after.position === "absolute"
    const top = laid ? parseFloat(after.top) : 0
    const bottom = laid ? parseFloat(after.bottom) : 0
    const x = r.left + r.width / 2
    const lands = (y: number) => {
      const at = document.elementFromPoint(x, y)
      return !!at && (at === el || el.contains(at))
    }
    return { text: Math.round(r.height), hit: Math.round(r.height - top - bottom), above: lands(r.top + top + 1), below: lands(r.bottom - bottom - 1), position: getComputedStyle(el).position }
  })
}

const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

for (const scheme of ["light", "dark"] as const) {
  for (const [where, use] of [
    ["on a phone, by touch", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }],
    ["at a tablet's width, by touch", { viewport: { width: 768, height: 1024 }, hasTouch: true }],
  ] as const) {
    test.describe(`the glance line ${where}, ${scheme}`, () => {
      test.use(use)
      const phone = use.viewport.width < 640

      test("the 'N waiting in Triage' button answers a thumb over 44px, with nothing moved", async ({ page }, testInfo) => {
        await openGlance(page, testInfo, { ...newServer(), glance: EMPTY, triage: 3 }, scheme)
        const button = page.getByRole("button", { name: "3 waiting in Triage" })
        await expect(button).toBeVisible({ timeout: 60_000 })
        await untilStill(page)
        const box = await hitBox(button)
        expect(box.text, "the text's line is as it was").toBe(18)
        expect(box.hit, "the hit area's height").toBeGreaterThanOrEqual(44)
        expect([box.above, box.below], "a thumb 12px above and below the text lands on the button").toEqual([true, true])
        if (phone) {
          // The "..." at the row's end: its area is 44px too.
          const menu = await hitBox(button.locator("xpath=ancestor::p[1]/..").getByRole("button", { name: "Project actions" }))
          expect(menu.hit, "the ... trigger's hit area").toBeGreaterThanOrEqual(44)
          expect([menu.above, menu.below], "a thumb at the ... trigger's area's edges lands on it").toEqual([true, true])
        }
        expect(await noSidewaysScroll(page), "no sideways scroll").toBe(true)
        await reviewShot(page, "v1337-glance-triage", scheme)
        await expectEveryCallAnswered(page)
      })

      test("all four counts read whole inside the header, each count button a 44px hit area, with no sideways scroll", async ({ page }, testInfo) => {
        await openGlance(page, testInfo, { ...newServer(), glance: FOUR }, scheme)
        const glance = page.locator("[data-glance]").first()
        await expect(glance).toContainText("2 done", { timeout: 60_000 })
        await untilStill(page)
        const parts = glance.locator(":scope > span")
        await expect(parts).toHaveCount(4)
        const last = (await parts.last().boundingBox())!
        // Where the line must end: the phone's "..." button beside it; the desktop header's own edge.
        const edge = phone
          ? (await glance.locator("xpath=..").getByRole("button", { name: "Project actions" }).boundingBox())!.x
          : await glance.evaluate((el) => el.closest("header")!.getBoundingClientRect().right)
        expect(last.x + last.width, `"2 done" ends before ${phone ? "the ... button" : "the header's edge"}`).toBeLessThanOrEqual(edge)
        // Each count inside the line's box (the hit areas reach past it by design, so not its scrollWidth).
        const inside = await glance.evaluate((el) => {
          const box = el.getBoundingClientRect()
          return [...el.children].every((c) => {
            const r = c.getBoundingClientRect()
            return r.left >= box.left - 0.5 && r.right <= box.right + 0.5
          })
        })
        expect(inside, "every count lies inside the line's box").toBe(true)
        expect(await noSidewaysScroll(page), "no sideways scroll").toBe(true)
        const counts = glance.locator("[data-glance-count]")
        if (phone) {
          await expect(counts, "the phone's counts are words, not buttons").toHaveCount(0)
          // FIX-1 (CR-534) at 390: the phone header passes no onPick, so 3px past each count's text a tap lands on the
          // line itself, never on a control's reach (the "..." trigger's, a chip's).
          const taken = await glance.evaluate((el) =>
            [...el.querySelectorAll<HTMLElement>(":scope > span > span:not([aria-hidden])")].map((w) => {
              const r = w.getBoundingClientRect()
              const at = document.elementFromPoint(r.right + 3, r.top + r.height / 2)
              return at?.closest("button, a, [role='button']")?.textContent?.trim() ?? "none"
            }),
          )
          expect(taken, "3px past each phone count's text, no control takes the tap").toEqual(["none", "none", "none", "none"])
        } else {
          await expect(counts).toHaveCount(4)
          for (const kind of ["open", "overdue", "week", "done"]) {
            const box = await hitBox(glance.locator(`[data-glance-count="${kind}"]`))
            expect(box.hit, `the ${kind} count's hit area`).toBeGreaterThanOrEqual(44)
            expect([box.above, box.below], `a thumb 12px above and below the ${kind} count lands on it`).toEqual([true, true])
          }
          // FIX-1 (CR-534): no count takes the taps meant for the one before it. 3px past each count's text (inside its
          // own 4px padding) answers that count, not the next one's reach.
          const owners = await glance.evaluate((el) =>
            [...el.querySelectorAll<HTMLElement>("[data-glance-count]")].map((b) => {
              const r = b.getBoundingClientRect()
              const end = r.right - parseFloat(getComputedStyle(b).paddingRight)
              const at = document.elementFromPoint(end + 3, r.top + r.height / 2)
              return at?.closest("[data-glance-count]")?.getAttribute("data-glance-count") ?? "none"
            }),
          )
          expect(owners, "3px past each count's text answers that count").toEqual(["open", "overdue", "week", "done"])
        }
        // The trade (V-1335): on a phone the four counts may take two rows where the 18px placeholder held one.
        const height = Math.round((await glance.boundingBox())!.height)
        console.log(`V1337 glance-height ${where} ${scheme}: ${height}px`)
        if (phone) {
          // No dots on a phone, so a second row (for longer numbers) never starts with one; four short counts fit one row.
          for (const dot of await glance.locator(":scope > span > [aria-hidden='true']").all()) await expect(dot).toBeHidden()
          expect(height, "four short counts on one row at 390").toBe(18)
        }
        await reviewShot(page, "v1337-glance-four", scheme)
        await expectEveryCallAnswered(page)
      })

      // The trade, for the design look (V-1335): what lies under the line moves down by the second row when four
      // counts that don't fit arrive after the 18px placeholder. Shot before and after, and the shift reported.
      test("what the four counts' arrival moves under the line, for the look", async ({ page }, testInfo) => {
        let release = () => {}
        const held = new Promise<void>((resolve) => (release = resolve))
        await openGlance(page, testInfo, { ...newServer(), glance: FOUR, glanceHeld: held }, scheme)
        const holder = page.locator("p[aria-hidden].h-\\[18px\\]").first()
        await expect(holder).toBeAttached({ timeout: 60_000 })
        await untilStill(page)
        const under = () => holder.page().evaluate(() => {
          const line = document.querySelector("[data-glance], p[aria-hidden].h-\\[18px\\]")!
          const row = line.closest("header") ?? line.parentElement!
          const next = (row.tagName === "HEADER" ? row : row.nextElementSibling) as HTMLElement | null
          return next ? Math.round(row.tagName === "HEADER" ? next.getBoundingClientRect().bottom : next.getBoundingClientRect().top) : -1
        })
        const before = await under()
        await reviewShot(page, "v1337-glance-loading", scheme)
        release()
        await expect(page.locator("[data-glance]").first()).toContainText("2 done", { timeout: 15_000 })
        await untilStill(page)
        const after = await under()
        console.log(`V1337 glance-shift ${where} ${scheme}: ${after - before}px (${before} -> ${after})`)
        await reviewShot(page, "v1337-glance-loaded", scheme)
        expect(await noSidewaysScroll(page), "no sideways scroll").toBe(true)
        await expectEveryCallAnswered(page)
      })
    })
  }
}

for (const scheme of ["light", "dark"] as const) test.describe(`the glance line on a laptop, with a mouse, ${scheme}`, () => {
  test.use({ viewport: { width: 1280, height: 860 } })
  test("'N waiting in Triage' is as it was: 18px, with nothing laid over it", async ({ page }, testInfo) => {
    await openGlance(page, testInfo, { ...newServer(), glance: EMPTY, triage: 3 }, scheme)
    const button = page.getByRole("button", { name: "3 waiting in Triage" })
    await expect(button).toBeVisible({ timeout: 60_000 })
    await untilStill(page)
    const box = await hitBox(button)
    expect([box.text, box.hit, box.position], "[text, hit area, position]").toEqual([18, 18, "static"])
    await reviewShot(page, "v1337-glance-triage", scheme)
    await expectEveryCallAnswered(page)
  })

  test("is as it was: one 18px row, its count buttons 18px with nothing laid over them", async ({ page }, testInfo) => {
    await openGlance(page, testInfo, { ...newServer(), glance: FOUR }, scheme)
    const glance = page.locator("[data-glance]").first()
    await expect(glance).toContainText("2 done", { timeout: 60_000 })
    await untilStill(page)
    expect(Math.round((await glance.boundingBox())!.height), "one row").toBe(18)
    for (const kind of ["open", "overdue", "week", "done"]) {
      const box = await hitBox(glance.locator(`[data-glance-count="${kind}"]`))
      expect([box.text, box.hit, box.position], `the ${kind} count: [text, hit area, position]`).toEqual([18, 18, "static"])
    }
    await reviewShot(page, "v1337-glance-four", scheme)
    await expectEveryCallAnswered(page)
  })
})
