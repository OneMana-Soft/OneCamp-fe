import { expect, test, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { reviewShot, SAM, stubBackend, tidy, untilStill, type Answers } from "./stubbedApp"
import { LONG_PRESS_WITHIN_MS, holdUntil } from "./sheetLayout"
import { openBoard, P } from "./projectBoard"
import { toast } from "./toasts"

// Customer requests (linear-25; Linear: "Customer requests"). A member keeps
// what a customer asked, in their words, on the task it's for: from a channel
// message's More menu (a phone's long-press sheet), from a comment in a task's
// panel (the dialog starts on that task), or from a mail in their own Mail.
// One dialog (components/customers/AddRequestDialog): a task found by search,
// a listed customer or a new one, the quote; it says where the request went,
// with Undo. A project's rows and cards then say how many customers asked
// (components/customers/demandSlot), read again after an add; the revenue
// beside the count is sent to workspace and project admins alone, so the web
// never decides who sees it. A guest (a client among them) is offered no entry
// point and reads no counts. The stubs answer as business/Customer would.
// With SHOTS_DIR=<dir> the dialog, the sheet and the counts are saved.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const uuid = (n: number) => `0c4b0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const at = (h: number, m: number) => new Date(Date.UTC(2026, 10, 30, h, m)).toISOString()
const LAUNCH = uuid(1)
const QUOTE = "Acme asks if they can export a whole board to CSV for their monthly finance review."
const ROOT = {
  post_uuid: uuid(2), post_text: `<p>${QUOTE}</p>`, post_by: MAYA, post_created_at: at(10, 0),
  post_attachments: [], post_reactions: [], post_comment_count: 0, post_comments: [],
}
const channel = {
  ch_uuid: LAUNCH, ch_name: "customer-voice", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: 1, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
}
/** The task the search finds for "export". */
const TASK = uuid(10)
const TASK_NAME = "Export a board to CSV"
const ACME = { id: uuid(20), name: "Acme", domain: "acme.com" }
const ADDED = uuid(30)
/** The board's first card (e2e/projectBoard), the one asked for. */
const CARD = "00000000-0000-4000-8000-100000000000"
const CARD_NAME = "Draft launch email"
const COMMENT = uuid(40)
const COMMENT_TEXT = "Globex wants the launch email in German too, before their rollout."
const GUEST = { ...SAM, is_external: true }
/** Maya's reply in the message's thread, which a phone long-presses on the thread's page. */
const REPLY_TEXT = "Initech would pay for the CSV export too, if it keeps column order."
const REPLY = {
  comment_uuid: uuid(50), comment_text: `<p>${REPLY_TEXT}</p>`, comment_by: MAYA, comment_created_at: at(10, 30),
  comment_reactions: [], comment_attachments: [],
}

type Demand = { customers: number; requests: number; revenue?: number }

/**
 * The customers' side of the server: the workspace's customers, an add (which
 * counts the task as asked for once, with its revenue for an admin), a removal,
 * a task's requests and the counts a list reads. `sent` and `removed` are the
 * writes it took; `reads` the task lists the counts were read for.
 */
function customers({ admin = true, demand = {} as Record<string, Demand> } = {}) {
  const sent: Record<string, unknown>[] = []
  const removed: { task: string; id: string }[] = []
  const reads: string[][] = []
  const of = { ...demand }
  // A task's requests as its panel reads them: none until one is added, then the one added.
  const rows: Record<string, unknown[]> = {}
  const requestsOf = (task: string) => ({ requests: rows[task] ?? [], demand: of[task] ?? { customers: 0, requests: 0 } })
  const answers: Answers = {
    "/customers/requests": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { task_uuid: string; customer_id: string; new_customer?: { name: string }; quote: string; source_kind: string; source_link: string }
      sent.push(body)
      of[body.task_uuid] = { customers: 1, requests: 1, ...(admin ? { revenue: 48_000 } : {}) }
      const customer = body.customer_id ? ACME : { id: uuid(21), name: body.new_customer?.name ?? "" }
      rows[body.task_uuid] = [{
        id: ADDED, customer, quote: body.quote, source_kind: body.source_kind || undefined, source_link: body.source_link || undefined,
        added_by: "Sam", added_at: at(11, 0), can_remove: true,
      }]
      return { requests: rows[body.task_uuid], demand: of[body.task_uuid], added: ADDED }
    },
    "/customers/demand": (_url: URL, request: Request) => {
      const { tasks } = request.postDataJSON() as { tasks: string[] }
      reads.push(tasks)
      return { demand: Object.fromEntries(tasks.filter((t) => of[t]).map((t) => [t, of[t]])) }
    },
    "/customers": { customers: [ACME] },
    // A task's requests (the panel's part), and a removal from one.
    "/requests": (url: URL, request: Request) => {
      const task = url.pathname.split("/")[2]
      if (url.pathname.endsWith("/delete") && request.method() === "POST") {
        removed.push({ task, id: (request.postDataJSON() as { id: string }).id })
        delete of[task]
        delete rows[task]
      }
      return requestsOf(task)
    },
    // The dialog's search for a task: it finds one, and a doc the dialog never offers.
    "/search/unifiedSearch": {
      msg: "ok",
      data: { page: [{ type: "task", task: { task_id: TASK, task_name: TASK_NAME } }, { type: "doc", doc: { doc_uuid: uuid(11), doc_title: "Export notes" } }], has_more: false },
    },
  }
  return { sent, removed, reads, answers }
}

/** The signed-in person: Sam, or Sam as a guest. Other profiles are Maya's. */
const profile = (guest: boolean) => (url: URL) => (url.pathname.endsWith("/user/profile") ? { msg: "ok", data: guest ? GUEST : SAM } : { msg: "ok", data: MAYA })

/** The channel with Maya's message, on stubs, as the person (a guest or not) would see it. */
async function stubChannel(page: Page, testInfo: TestInfo, extra: Answers, guest = false) {
  await stubBackend(page, testInfo, {
    "/command/catalog": { msg: "ok", data: { commands: [] } },
    "/message/scheduled": { msg: "ok", data: [] },
    "/user/notificationStatus": { msg: "ok", data: {} },
    "/ai/voice-input": { msg: "ok", data: {} },
    "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
    "/ch/getFile": { msg: "ok", data: [] },
    "/ch/markSeen": { msg: "ok" },
    "/activity/seen": { msg: "ok" },
    "/user/botKinds": { msg: "ok", data: {} },
    "/user/sidebarNav": { msg: "ok", data: { ...(guest ? GUEST : SAM), user_channels: [channel] } },
    "/ch/userActiveChannelsWithLatestPost": { msg: "ok", channels_list: [{ ...channel, ch_latest_post: ROOT }] },
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: channel },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [ROOT], has_more: false } },
    [`/po/oldPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/newPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/chat-threads/${ROOT.post_uuid}/follow`]: { msg: "ok", data: { root: ROOT.post_uuid, following: false, follow: "off" } },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    "/user/profile": profile(guest),
    "/dm/": { msg: "ok", data: [] },
    ...extra,
  })
}

async function phone(browser: Browser, testInfo: TestInfo, scheme: "light" | "dark") {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme })
  return { context, page: await context.newPage() }
}

async function laptop(browser: Browser, testInfo: TestInfo, scheme: "light" | "dark") {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
  return { context, page: await context.newPage() }
}

const shot = async (page: Page, name: string, scheme: string) => {
  if (process.env.SHOTS_DIR) await reviewShot(page, name, scheme)
}

/** In the dialog: the task found by search ("export"), by mouse or finger; the doc the search also found is never offered. */
async function pickTask(page: Page, dialog: Locator, touch = false) {
  const press = (target: Locator) => (touch ? target.tap() : target.click())
  await dialog.getByPlaceholder("Search tasks…").fill("export")
  const found = dialog.getByRole("button", { name: TASK_NAME })
  await expect(found).toBeVisible({ timeout: 15_000 })
  await expect(dialog.getByRole("button", { name: "Export notes" })).toHaveCount(0)
  await press(found)
  await expect(dialog.locator("[data-request-task]")).toContainText(TASK_NAME)
}

/** In the dialog: Acme from the workspace's customers. */
async function pickAcme(page: Page, dialog: Locator, touch = false) {
  const press = (target: Locator) => (touch ? target.tap() : target.click())
  await press(dialog.getByRole("button", { name: "Customer" }))
  await page.getByPlaceholder("Find or add a customer").fill("acm")
  await press(page.getByRole("option", { name: /Acme/ }))
  await expect(dialog.getByRole("button", { name: "Customer" })).toHaveText("Acme")
}

const addDialog = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-add-request-dialog]") })
const addedDialog = (page: Page) => page.getByRole("dialog").filter({ has: page.locator("[data-request-added]") })

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: a message's More adds it as a request on a task found by search, for a listed customer; Undo takes it off`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await laptop(browser, testInfo, scheme)
    const server = customers()
    await stubChannel(page, testInfo, server.answers)
    await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const row = page.locator("[data-message-row]").filter({ hasText: QUOTE }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await tidy(page)
    await row.hover()
    await row.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Add as a request", exact: true }).click()
    const dialog = addDialog(page)
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await expect(dialog.getByText("from a message", { exact: false })).toBeVisible()
    // The quote is the message's words; nothing is sent until a task and a customer are named.
    await expect(dialog.getByLabel("What they asked")).toHaveValue(QUOTE)
    await expect(dialog.getByRole("button", { name: "Add request" })).toBeDisabled()
    await pickTask(page, dialog)
    await pickAcme(page, dialog)
    await shot(page, "requests-dialog-1280", scheme)
    await dialog.getByRole("button", { name: "Add request" }).click()
    const added = addedDialog(page)
    await expect(added).toContainText("Acme asked for")
    await expect(added.getByRole("link", { name: TASK_NAME })).toHaveAttribute("href", `/app/task/${TASK}`)
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).toMatchObject({ task_uuid: TASK, customer_id: ACME.id, quote: QUOTE, source_kind: "message", source_id: ROOT.post_uuid })
    expect(String(server.sent[0].source_link)).toContain(LAUNCH)
    await shot(page, "requests-added-1280", scheme)
    // Undo: the request the add made comes off its task, and the dialog closes.
    await added.getByRole("button", { name: "Undo" }).click()
    await expect.poll(() => server.removed).toEqual([{ task: TASK, id: ADDED }])
    await expect(toast(page, "Request taken off")).toBeVisible()
    await expect(added).toBeHidden()
    await context.close()
  })

  test(`at 390 with touch ${scheme}: a message's long-press sheet adds it as a request for a new customer, from a sheet with its actions pinned`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await phone(browser, testInfo, scheme)
    const server = customers()
    await stubChannel(page, testInfo, server.answers)
    await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const row = page.locator("[data-message-row]").filter({ hasText: QUOTE }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
    await holdUntil(page, row.getByText(QUOTE).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
    await untilStill(page)
    const item = sheet.getByRole("button", { name: "Add as a request", exact: true })
    await expect(item).toBeInViewport({ ratio: 1 })
    expect(Math.round((await item.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
    await item.tap()
    const dialog = addDialog(page)
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    // The phone's dialog is a sheet: its actions in the pinned footer, on the screen whole.
    const footer = page.locator("[data-sheet-footer]")
    await expect(footer.getByRole("button", { name: "Add request" })).toBeInViewport({ ratio: 1 })
    await expect(footer.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 })
    await pickTask(page, dialog, true)
    await dialog.getByRole("button", { name: "Customer" }).tap()
    await page.getByPlaceholder("Find or add a customer").fill("Globex ")
    await page.getByRole("option", { name: "Add “Globex” as a customer" }).tap()
    await dialog.getByLabel("Their domain").fill("globex.com")
    await shot(page, "requests-sheet-390", scheme)
    await footer.getByRole("button", { name: "Add request" }).tap()
    await expect(addedDialog(page)).toContainText("Globex asked for")
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).toMatchObject({ task_uuid: TASK, customer_id: "", new_customer: { name: "Globex", domain: "globex.com" }, source_kind: "message", source_id: ROOT.post_uuid })
    await expect(footer.getByRole("button", { name: "Done" })).toBeInViewport({ ratio: 1 })
    await shot(page, "requests-added-390", scheme)
    await footer.getByRole("button", { name: "Done" }).tap()
    await expect(addedDialog(page)).toBeHidden()
    expect(server.removed).toEqual([])
    await context.close()
  })

  test(`at 390 with touch ${scheme}: a thread's reply, long-pressed on the thread's page, is added as a request quoted as the comment it is`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await phone(browser, testInfo, scheme)
    const server = customers()
    const thread = { ...ROOT, post_comment_count: 1, post_comments: [REPLY] }
    const threadPage = `/app/channel/${LAUNCH}/${ROOT.post_uuid}`
    await stubChannel(page, testInfo, {
      ...server.answers,
      [`/po/allComments/${ROOT.post_uuid}`]: { msg: "ok", data: { ...thread, post_channel: { ch_uuid: LAUNCH, ch_name: channel.ch_name } } },
      [`/po/newPostsIncludingCurrent/${LAUNCH}/${ROOT.post_uuid}`]: { msg: "ok", data: { posts: [thread], has_more: false } },
      [`/chat-threads/${ROOT.post_uuid}/read`]: { msg: "ok", data: { root: ROOT.post_uuid, read: true } },
    })
    await page.goto(threadPage, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const row = page.locator("[data-message-row]").filter({ hasText: REPLY_TEXT }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
    await holdUntil(page, row.getByText(REPLY_TEXT).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
    await untilStill(page)
    const item = sheet.getByRole("button", { name: "Add as a request", exact: true })
    await expect(item).toBeInViewport({ ratio: 1 })
    expect(Math.round((await item.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
    await item.tap()
    const dialog = addDialog(page)
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    // Quoted as the comment it is, in its own words.
    await expect(dialog).toContainText("What a customer asked, from a comment, kept on the task it's for.")
    await expect(dialog.getByLabel("What they asked")).toHaveValue(REPLY_TEXT)
    await pickTask(page, dialog, true)
    await pickAcme(page, dialog, true)
    const footer = page.locator("[data-sheet-footer]")
    await footer.getByRole("button", { name: "Add request" }).tap()
    await expect(addedDialog(page)).toContainText("Acme asked for")
    expect(server.sent).toHaveLength(1)
    expect(server.sent[0]).toMatchObject({ task_uuid: TASK, customer_id: ACME.id, source_kind: "comment", source_id: REPLY.comment_uuid, source_link: threadPage })
    await shot(page, "requests-reply-added-390", scheme)
    await footer.getByRole("button", { name: "Done" }).tap()
    await expect(addedDialog(page)).toBeHidden()
    await context.close()
  })

  test(`at 1280 ${scheme}: a comment in a card's panel adds a request on that task, and the board's card then counts the customer with their revenue`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await laptop(browser, testInfo, scheme)
    const server = customers()
    await openBoard(page, testInfo, scheme, { ...server.answers, ...cardWithComment(), "/user/profile": profile(false) })
    const card = page.locator(`[data-board] [data-task-id="${CARD}"]`).first()
    await expect(card).toBeVisible()
    // The board read its cards' counts once: nobody has asked for any of them yet.
    await expect.poll(() => server.reads.length).toBeGreaterThan(0)
    expect(server.reads[0]).toContain(CARD)
    await expect(page.locator("[data-board] [data-demand]")).toHaveCount(0)
    await card.getByText(CARD_NAME).first().click()
    const panel = page.locator("[data-right-panel]")
    const comment = panel.locator("[data-message-row]").filter({ hasText: COMMENT_TEXT }).first()
    await expect(comment).toBeVisible({ timeout: 60_000 })
    await comment.hover()
    await comment.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Add as a request", exact: true }).click()
    const dialog = addDialog(page)
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    // From a comment the dialog starts on its task: no search to make.
    await expect(dialog.locator("[data-request-task]")).toContainText(CARD_NAME)
    await expect(dialog.getByPlaceholder("Search tasks…")).toHaveCount(0)
    await expect(dialog.getByLabel("What they asked")).toHaveValue(COMMENT_TEXT)
    await pickAcme(page, dialog)
    await dialog.getByRole("button", { name: "Add request" }).click()
    await expect(addedDialog(page)).toContainText("Acme asked for")
    expect(server.sent[0]).toMatchObject({ task_uuid: CARD, customer_id: ACME.id, source_kind: "comment", source_id: COMMENT })
    await addedDialog(page).getByRole("button", { name: "Done" }).click()
    // The task's own panel shows the request at once, from the add's answer: the quote, who asked, and the counts.
    const part = panel.locator("[data-task-requests]")
    await expect(part.locator("[data-request]")).toHaveCount(1)
    await expect(part.locator("[data-request]")).toContainText(COMMENT_TEXT)
    await expect(part.locator("[data-request]")).toContainText("Acme")
    await expect(part.locator("[data-demand]")).toHaveText("1 customer · 48k revenue")
    // The add sent its change: the board read its counts again, and the card says 1 customer, with the revenue for an admin.
    const count = card.locator("[data-demand]")
    await expect(count).toHaveAttribute("data-demand", "1", { timeout: 15_000 })
    await expect(count).toContainText("· 48k")
    await expect(count).toHaveAttribute("title", "1 customer asked, in 1 request, 48k in revenue")
    await shot(page, "requests-board-count-1280", scheme)
    await context.close()
  })

  test(`at 1280 ${scheme}: a mail in Mail is added as a request, its way back the person's own`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await laptop(browser, testInfo, scheme)
    const server = customers()
    await stubBackend(page, testInfo, { ...server.answers, ...mailAnswers(), "/user/profile": profile(false) })
    await page.goto(`/app/mail?thread=${MAIL_THREAD}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    // The deep link opens the conversation with the page.
    await expect(page.getByRole("article").getByText(MAIL_BODY)).toBeVisible({ timeout: 60_000 })
    await tidy(page)
    await page.getByRole("button", { name: "Add as a request" }).click()
    const dialog = addDialog(page)
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await expect(dialog.getByText("from a mail", { exact: false })).toBeVisible()
    await expect(dialog.getByLabel("What they asked")).toHaveValue(MAIL_BODY)
    await pickTask(page, dialog)
    await pickAcme(page, dialog)
    await shot(page, "requests-mail-1280", scheme)
    await dialog.getByRole("button", { name: "Add request" }).click()
    await expect(addedDialog(page)).toContainText("Acme asked for")
    expect(server.sent[0]).toMatchObject({
      task_uuid: TASK, customer_id: ACME.id, source_kind: "mail", source_id: `${SAM.user_uuid}:${MAIL_THREAD}`, source_link: `/app/mail?thread=${MAIL_THREAD}`,
    })
    await context.close()
  })

  test(`at 1280 and at 390 with touch, ${scheme}: a guest is offered no way to add a request and reads no counts`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    // A message's More menu at 1280: every row but the request's.
    let { context, page } = await laptop(browser, testInfo, scheme)
    let server = customers({ demand: { [CARD]: { customers: 2, requests: 3 } } })
    await stubChannel(page, testInfo, server.answers, true)
    await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const row = page.locator("[data-message-row]").filter({ hasText: QUOTE }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.hover()
    await row.getByRole("button", { name: "More actions" }).click()
    await expect(page.getByRole("menuitem", { name: "Copy text" })).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "Add as a request" })).toHaveCount(0)
    await page.keyboard.press("Escape")
    // The board: no counts drawn, and none read.
    await openBoard(page, testInfo, scheme, { ...server.answers, "/user/profile": profile(true) })
    await expect(page.locator(`[data-board] [data-task-id="${CARD}"]`).first()).toBeVisible()
    await page.waitForTimeout(1_500)
    await expect(page.locator("[data-demand]")).toHaveCount(0)
    expect(server.reads).toEqual([])
    // Mail: no button.
    await stubBackend(page, testInfo, { ...server.answers, ...mailAnswers(), "/user/profile": profile(true) })
    await page.goto(`/app/mail?thread=${MAIL_THREAD}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.getByRole("article").getByText(MAIL_BODY)).toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole("button", { name: "Add as a request" })).toHaveCount(0)
    await context.close()
    // A phone's long-press sheet: every row but the request's.
    ;({ context, page } = await phone(browser, testInfo, scheme))
    server = customers()
    await stubChannel(page, testInfo, server.answers, true)
    await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    const phoneRow = page.locator("[data-message-row]").filter({ hasText: QUOTE }).first()
    await expect(phoneRow).toBeVisible({ timeout: 60_000 })
    const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
    await holdUntil(page, phoneRow.getByText(QUOTE).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
    await untilStill(page)
    await expect(sheet.getByRole("button", { name: "Copy text", exact: true })).toBeVisible()
    await expect(sheet.getByRole("button", { name: "Add as a request" })).toHaveCount(0)
    await shot(page, "requests-guest-sheet-390", scheme)
    await context.close()
    expect(server.sent).toEqual([])
  })

  test(`at 1280 and at 390 with touch, ${scheme}: a project's list counts the customers who asked, with the revenue for an admin only`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    const demand = { [CARD]: { customers: 2, requests: 3, revenue: 48_000 } }
    // An admin at 1280: the count and the revenue beside it.
    let { context, page } = await laptop(browser, testInfo, scheme)
    const admin = customers({ demand })
    await openList(page, testInfo, scheme, admin.answers)
    let count = page.locator(`[data-task-id="${CARD}"]:visible [data-demand]`).first()
    await expect(count).toHaveAttribute("data-demand", "2", { timeout: 30_000 })
    await expect(count).toContainText("· 48k")
    await expect(count).toHaveAttribute("title", "2 customers asked, in 3 requests, 48k in revenue")
    // A task nobody asked for draws no count.
    await expect(page.locator(`[data-demand]:visible`)).toHaveCount(1)
    await shot(page, "requests-list-admin-1280", scheme)
    await context.close()
    // A member who isn't an admin: the server leaves the revenue out, so the row has the count alone.
    ;({ context, page } = await laptop(browser, testInfo, scheme))
    const member = customers({ admin: false, demand: { [CARD]: { customers: 2, requests: 3 } } })
    await openList(page, testInfo, scheme, member.answers)
    count = page.locator(`[data-task-id="${CARD}"]:visible [data-demand]`).first()
    await expect(count).toHaveAttribute("data-demand", "2", { timeout: 30_000 })
    await expect(count).not.toContainText("·")
    await expect(count).toHaveAttribute("title", "2 customers asked, in 3 requests")
    await context.close()
    // A phone's rows: the count, the money left to the computer's wider row.
    ;({ context, page } = await phone(browser, testInfo, scheme))
    await openList(page, testInfo, scheme, customers({ demand }).answers)
    const phoneRow = page.locator("[data-phone-task-row]").filter({ hasText: CARD_NAME }).first()
    await expect(phoneRow.locator("[data-demand]")).toHaveAttribute("data-demand", "2", { timeout: 30_000 })
    await expect(phoneRow.locator("[data-demand]")).toBeInViewport()
    await shot(page, "requests-list-390", scheme)
    await context.close()
  })
}

/** The board's first card's panel, with Maya's comment on it. */
function cardWithComment(): Answers {
  const project = { project_uuid: P, project_name: "Website relaunch", project_is_admin: 1, project_is_member: 1, project_members: [SAM] }
  return {
    [`/task/info/${CARD}`]: {
      msg: "ok",
      data: {
        task_uuid: CARD, task_name: CARD_NAME, task_status: "todo", task_priority: "medium", task_label: "",
        task_due_date: "0001-01-01T00:00:00Z", task_start_date: "0001-01-01T00:00:00Z", task_created_at: "2026-10-01T09:00:00Z",
        task_status_since: "2026-10-01T09:00:00Z", task_deleted_at: "0001-01-01T00:00:00Z", task_sub_task_count: 0, task_comment_count: 1,
        task_assignee: SAM, task_project: project, task_description: "", task_sub_tasks: [], task_activities: [], task_attachments: [],
        task_blocked_by: [], task_blocks: [], task_collaborators: [],
        task_comments: [{ comment_uuid: COMMENT, comment_text: `<p>${COMMENT_TEXT}</p>`, comment_by: MAYA, comment_created_at: at(9, 0), comment_reactions: [], comment_attachments: [] }],
      },
    },
    "/task/time/": { msg: "ok", data: null },
    "/task/recurrence/": { msg: "ok", data: null },
    "/task/cycle/": { msg: "ok", data: null },
    "/task/clientReview/": { msg: "ok", data: null },
    "/task/views": { msg: "ok", data: [] },
  }
}

const MAIL_THREAD = "18c2f0a9d1e4b7aa"
const MAIL_BODY = "Could your boards export to CSV? Our finance team rebuilds them by hand every month."

/** Mail with one conversation from Acme, the person's Gmail connected. */
function mailAnswers(): Answers {
  const message = { id: "m1", from: "Dana Ortiz <dana@acme.com>", to: SAM.user_email_id, date: at(9, 30), subject: "CSV export", body: `<p>${MAIL_BODY}</p>` }
  return {
    "/connectors/gmail/inbox": { msg: "ok", data: { threads: [{ id: MAIL_THREAD, subject: "CSV export", from: message.from, snippet: MAIL_BODY, date: message.date, unread: false, messages: 1 }] } },
    "/connectors/gmail/threads/": { msg: "ok", data: { id: MAIL_THREAD, subject: "CSV export", messages: [message], gmail_url: "https://mail.google.com/" } },
  }
}

/** The project's list (the board's project, its three to-do tasks), a page at a time. */
async function openList(page: Page, testInfo: TestInfo, scheme: "light" | "dark", answers: Answers) {
  const project = { project_uuid: P, project_name: "Website relaunch", project_is_admin: 1, project_is_member: 1, project_members: [SAM] }
  const names = [CARD_NAME, "Fix login redirect on Safari", "Review pricing page copy"]
  const tasks = names.map((name, i) => ({
    task_uuid: `00000000-0000-4000-8000-1${String(i).padStart(11, "0")}`, task_name: name, task_status: "todo", task_priority: "medium", task_label: "",
    task_due_date: "", task_start_date: "", task_created_at: "2026-10-01T09:00:00Z", task_status_since: "2026-10-01T09:00:00Z",
    task_deleted_at: "0001-01-01T00:00:00Z", task_sub_task_count: 0, task_comment_count: 0, task_assignee: SAM, task_project: { project_uuid: P, project_name: "Website relaunch" },
  }))
  await page.addInitScript((t) => {
    localStorage.setItem("ui-theme", t)
    localStorage.setItem("oc_keys_tip_seen", "1")
  }, scheme)
  await stubBackend(page, testInfo, {
    [`/project/taskList/${P}`]: { msg: "ok", data: { ...project, project_task_count: tasks.length, project_tasks: tasks }, pageCount: 1 },
    [`/project/info/${P}`]: { msg: "ok", data: project },
    [`/project/membersInfo/${P}`]: { msg: "ok", data: project },
    [`/project/${P}/statuses`]: { msg: "ok", data: null },
    [`/project/${P}/fields`]: { msg: "ok", data: { fields: [], can_edit: true } },
    [`/project/${P}/tags`]: { msg: "ok", data: [] },
    [`/project/${P}/updates`]: { msg: "ok", data: { updates: [], can_post: false } },
    [`/project/${P}/goals`]: { msg: "ok", data: { goals: [] } },
    [`/project/${P}/cycles`]: { msg: "ok", data: { cycles: [], can_edit: false } },
    [`/project/${P}/milestones`]: { msg: "ok", data: { milestones: [], can_manage: false } },
    [`/project/${P}/estimates`]: { msg: "ok", data: { scale: null, kinds: [], can_edit: false } },
    "/task/views": { msg: "ok", data: [] },
    "/entities": { msg: "ok", data: [] },
    "/user/dm-ai-targets": { msg: "ok", data: [] },
    "/notices": { msg: "ok", data: { notices: [] } },
    "/user/profile": profile(false),
    ...answers,
  })
  await page.goto(`/app/project/${P}?tab=list`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText(CARD_NAME).locator("visible=true").first()).toBeVisible({ timeout: 60_000 })
}
