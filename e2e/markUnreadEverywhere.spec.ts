import { expect, test, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { reviewShot, SAM, stubBackend, tidy, untilStill } from "./stubbedApp"
import { LONG_PRESS_WITHIN_MS, holdUntil } from "./sheetLayout"
import { toast } from "./toasts"

// Mark unread everywhere (slack-11 H1; Slack: "mark unread anywhere"). A
// computer's More menu could mark a channel's, a DM's or a group's message
// unread; now a phone's long-press sheet can too, a thread's reply marks its
// thread unread (for someone who follows it; nobody else is offered a row
// that would do nothing), and Alt-click on a message marks it unread, as in
// Slack. Each goes to the server as the menu's does: POST
// /conversations/{kind}/{id}/unread from the message, or PUT
// /chat-threads/{root}/read {read: false}. The stubs answer as the server
// would: the channel's lists say unread 1 once the mark has landed, and 0 again
// after a markSeen, so the list's "1", the Channels tab's dot and the sidebar's
// bold row show only if nothing reads the channel after the mark. With
// SHOTS_DIR=<dir> the sheets and the list at 390 and the menu and the sidebar
// at 1280 are saved, light and dark.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f2"
const at = (h: number, m: number) => new Date(Date.UTC(2026, 9, 23, h, m)).toISOString()
const uuid = (n: number) => `0c4a0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const reply = (i: number, text: string) => ({
  comment_uuid: uuid(100 + i), comment_created_at: at(11, i), comment_by: MAYA,
  comment_text: `<p>${text}</p>`, comment_reactions: [], comment_attachments: [],
})
const ROOT = {
  post_uuid: uuid(99), post_text: "<p>Launch moved to 10:30.</p>", post_by: MAYA, post_created_at: at(10, 59),
  post_attachments: [], post_reactions: [], post_comment_count: 2,
  post_comments: [reply(0, "Banner copy is ready."), reply(1, "Rollout window confirmed.")],
}
const channel = {
  ch_uuid: LAUNCH, ch_name: "launch", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: 1, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
}
const UNREAD = `/conversations/channel/${LAUNCH}/unread`
const THREAD_READ = `/chat-threads/${ROOT.post_uuid}/read`

/** The app on stubs; answers the unread requests it took ("unread from <id>", "thread read <bool>"). */
async function stubbed(page: Page, testInfo: TestInfo, following: boolean, extra: (writes: string[]) => Record<string, unknown> = () => ({})) {
  const writes: string[] = []
  // The channel is unread once a mark lands, until something reads it again (markSeen).
  let marked = false
  const unread = () => ({ ...channel, unread_post_count: marked ? 1 : 0 })
  await stubBackend(page, testInfo, {
    "/command/catalog": { msg: "ok", data: { commands: [] } },
    "/message/scheduled": { msg: "ok", data: [] },
    "/user/notificationStatus": { msg: "ok", data: {} },
    "/ai/voice-input": { msg: "ok", data: {} },
    "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
    "/ch/getFile": { msg: "ok", data: [] },
    "/ch/markSeen": () => {
      marked = false
      return { msg: "ok" }
    },
    "/activity/seen": { msg: "ok" },
    "/user/botKinds": { msg: "ok", data: {} },
    "/user/sidebarNav": () => ({ msg: "ok", data: { ...SAM, user_channels: [unread()] } }),
    "/ch/userActiveChannelsWithLatestPost": () => ({ msg: "ok", channels_list: [{ ...unread(), ch_latest_post: ROOT }] }),
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: channel },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [ROOT], has_more: false } },
    [`/po/allComments/${ROOT.post_uuid}`]: { msg: "ok", data: { ...ROOT, post_channel: { ch_uuid: LAUNCH, ch_name: "launch" } } },
    [`/po/newPostsIncludingCurrent/${LAUNCH}/${ROOT.post_uuid}`]: { msg: "ok", data: { posts: [ROOT], has_more: false } },
    [`/po/oldPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/newPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/chat-threads/${ROOT.post_uuid}/follow`]: { msg: "ok", data: { root: ROOT.post_uuid, following, follow: following ? "on" : "off" } },
    [THREAD_READ]: (_url: URL, request: Request) => {
      if (request.method() === "PUT") writes.push(`thread read ${(request.postDataJSON() as { read: boolean }).read}`)
      return { msg: "ok", data: { root: ROOT.post_uuid, read: true } }
    },
    [UNREAD]: (_url: URL, request: Request) => {
      writes.push(`unread from ${(request.postDataJSON() as { from: string }).from}`)
      marked = true
      return { msg: "ok", data: { unread: 1, first_unread: ROOT.post_uuid } }
    },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    "/dm/": { msg: "ok", data: [] },
    ...extra(writes),
  })
  return writes
}

async function phone(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  return { context, page: await context.newPage() }
}

/** With SHOTS_DIR, the page as it stands, light and then dark; back in light after. */
async function shoot(page: Page, name: string) {
  if (!process.env.SHOTS_DIR) return
  await tidy(page)
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme })
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark")
    await reviewShot(page, name, scheme)
  }
  await page.emulateMedia({ colorScheme: "light" })
}

/** A finger held on the message saying `text` until its sheet opens. */
async function longPress(page: Page, text: string): Promise<Locator> {
  const row = page.locator("[data-message-row]").filter({ hasText: text }).first()
  const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
  // Held until the sheet is up, then lifted (sheetLayout's holdUntil, which also waits out the list's settling
  // scroll): a fixed 900 ms hold is a tap on a busy page, where useLongPress's late timer lets the lift go first.
  await holdUntil(page, row.getByText(text).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
  await untilStill(page)
  return sheet
}

const threadPage = `/app/channel/${LAUNCH}/${ROOT.post_uuid}`
const openThread = async (page: Page, where: Page | Locator = page) => {
  await page.goto(threadPage, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(where.getByText("Rollout window confirmed.")).toBeVisible({ timeout: 60_000 })
}

test("at 390 with touch: a channel message's sheet marks it unread from there, and the list and the Channels tab say so", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await phone(browser, testInfo)
  const writes = await stubbed(page, testInfo, true)
  // From the channel list, as a phone goes: nothing unread yet.
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  const listRow = page.locator(`a[href$="/channel/${LAUNCH}"]:visible`).first()
  const channelsTab = page.getByRole("link", { name: "Channels" })
  await expect(listRow).toBeVisible({ timeout: 60_000 })
  await expect(listRow.getByText("1", { exact: true })).toHaveCount(0)
  await expect(channelsTab.locator("[data-tab-dot]")).toHaveCount(0)
  await listRow.tap()
  await expect(page.getByText("Launch moved to 10:30.")).toBeVisible({ timeout: 60_000 })
  const sheet = await longPress(page, "Launch moved to 10:30.")
  const row = sheet.getByRole("button", { name: "Mark unread", exact: true })
  // In the settled sheet, on the screen whole, at a finger's height.
  await expect(row).toBeInViewport({ ratio: 1 })
  expect(Math.round((await row.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
  await shoot(page, "unread-sheet-channel")
  await row.tap()
  await expect(sheet).toBeHidden({ timeout: 10_000 })
  await expect.poll(() => writes).toEqual([`unread from ${ROOT.post_uuid}`])
  // Back in the list: the channel reads unread 1 (nothing read it after the mark), and the Channels tab has its dot.
  await page.goBack()
  await expect(listRow.getByText("1", { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(channelsTab.locator("[data-tab-dot]")).toBeVisible()
  await shoot(page, "unread-list-after")
  await context.close()
})

test("at 390 with touch: a reply's sheet marks its thread unread for a follower, and offers nothing to anyone else", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await phone(browser, testInfo)
  const writes = await stubbed(page, testInfo, true)
  await openThread(page)
  let sheet = await longPress(page, "Banner copy is ready.")
  const row = sheet.getByRole("button", { name: "Mark thread unread", exact: true })
  await expect(row).toBeInViewport({ ratio: 1 })
  await shoot(page, "unread-sheet-reply")
  await row.tap()
  await expect(sheet).toBeHidden({ timeout: 10_000 })
  await expect.poll(() => writes).toContain("thread read false")
  await expect(toast(page, "Thread marked unread")).toBeVisible()
  await context.close()

  const other = await phone(browser, testInfo)
  await stubbed(other.page, testInfo, false)
  await openThread(other.page)
  sheet = await longPress(other.page, "Banner copy is ready.")
  await expect(sheet.getByRole("button", { name: "Copy text", exact: true })).toBeVisible()
  await expect(sheet.getByRole("button", { name: /unread/i })).toHaveCount(0)
  await other.context.close()
})

test("at 1280 with a mouse: a reply's More menu marks its thread unread, and Alt-click marks a message unread", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 } })
  const page = await context.newPage()
  const writes = await stubbed(page, testInfo, true)
  const panel = page.locator("[data-right-panel]")
  await openThread(page, panel)
  const replyRow = panel.locator("[data-message-row]").filter({ hasText: "Banner copy is ready." }).first()
  await replyRow.hover()
  await replyRow.getByRole("button", { name: "More actions" }).click()
  const item = page.getByRole("menuitem", { name: "Mark thread unread" })
  await expect(item).toBeVisible()
  await shoot(page, "unread-menu-reply")
  await item.click()
  await expect.poll(() => writes).toContain("thread read false")

  // Alt-click on the channel's message, in the list beside the thread: from there.
  const listRow = page.locator("[data-message-row]:not([data-right-panel] [data-message-row])").filter({ hasText: "Launch moved to 10:30." }).first()
  const sidebarRow = page.locator(`a[href$="/channel/${LAUNCH}"][data-unread="true"]`)
  await expect(sidebarRow).toHaveCount(0)
  await listRow.getByText("Launch moved to 10:30.").click({ modifiers: ["Alt"] })
  await expect.poll(() => writes).toContain(`unread from ${ROOT.post_uuid}`)
  // The sidebar's row is bold (unread), and stays so: the open channel doesn't read it again.
  await expect(sidebarRow).toBeVisible({ timeout: 10_000 })
  await shoot(page, "unread-sidebar-after")
  // A plain click marks nothing.
  const before = writes.length
  await listRow.getByText("Launch moved to 10:30.").click()
  await page.waitForTimeout(500)
  expect(writes.length).toBe(before)
  await context.close()
})

// slack-11 gap 5: the walk's paths at 1280 (ROWWALK-SLACK11 unread.mjs), light and dark: a channel
// message's More, a DM message's More, and the Inbox's row. The unread mark and the sidebar follow.
for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: a channel message's More marks it unread: the sidebar row is bold and the New line shows; Esc reads it again`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
    const page = await context.newPage()
    const writes = await stubbed(page, testInfo, true)
    await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.getByText("Launch moved to 10:30.")).toBeVisible({ timeout: 60_000 })
    await tidy(page)
    const sidebarRow = page.locator(`a[href$="/channel/${LAUNCH}"][data-unread="true"]`)
    await expect(sidebarRow).toHaveCount(0)
    const row = page.locator("[data-message-row]").filter({ hasText: "Launch moved to 10:30." }).first()
    await row.hover()
    await row.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Mark unread", exact: true }).click()
    await expect.poll(() => writes).toContain(`unread from ${ROOT.post_uuid}`)
    await expect(sidebarRow).toBeVisible({ timeout: 10_000 })
    await expect(page.locator("[data-unread-line]")).toBeVisible({ timeout: 10_000 })
    if (process.env.SHOTS_DIR) await reviewShot(page, "gap5-channel-more", scheme)
    // Esc: Mark this conversation read (the walk's last step), from the page.
    await page.locator("body").click({ position: { x: 640, y: 5 } })
    await page.keyboard.press("Escape")
    await expect(sidebarRow).toHaveCount(0, { timeout: 10_000 })
    await context.close()
  })

  test(`at 1280 ${scheme}: a DM message's More marks it unread, and the sidebar's DM row is bold`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
    const page = await context.newPage()
    const writes = await stubbedDm(page, testInfo)
    await page.goto(`/app/chat/${MAYA.user_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    // The message in the conversation's list: at 1280 the DMs list beside it shows the same words as Maya's row's
    // last message (a second place a person meets them, rightly), and the row in the list can be in the page,
    // still hidden while the list measures it, as the DMs row shows: a bare getByText met both (WZFIX-1).
    const row = page.locator("[data-message-row]").filter({ hasText: "Can you review the banner?" }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await tidy(page)
    const dmRow = page.locator(`a[href$="/chat/${MAYA.user_uuid}"][data-unread="true"]`)
    await expect(dmRow).toHaveCount(0)
    await row.hover()
    await row.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Mark unread", exact: true }).click()
    await expect.poll(() => writes).toContain(`dm unread from ${DM_CHAT.chat_uuid}`)
    await expect(dmRow).toBeVisible({ timeout: 10_000 })
    if (process.env.SHOTS_DIR) await reviewShot(page, "gap5-dm-more", scheme)
    await context.close()
  })

  test(`at 390 with touch, ${scheme}: a DM message's sheet marks it unread, and the DMs list says so`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme })
    const page = await context.newPage()
    const writes = await stubbedDm(page, testInfo)
    await page.goto(`/app/chat/${MAYA.user_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(page.getByText("Can you review the banner?")).toBeVisible({ timeout: 60_000 })
    const sheet = await longPress(page, "Can you review the banner?")
    const row = sheet.getByRole("button", { name: "Mark unread", exact: true })
    await expect(row).toBeInViewport({ ratio: 1 })
    await row.tap()
    await expect(sheet).toBeHidden({ timeout: 10_000 })
    await expect.poll(() => writes).toContain(`dm unread from ${DM_CHAT.chat_uuid}`)
    // Back in the DMs list: Maya's row reads unread.
    await page.goto("/app/chat", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const listRow = page.locator(`a[href$="/chat/${MAYA.user_uuid}"]:visible`).first()
    await expect(listRow).toBeVisible({ timeout: 60_000 })
    await expect(listRow.getByText("1", { exact: true })).toBeVisible({ timeout: 30_000 })
    if (process.env.SHOTS_DIR) await reviewShot(page, "gap5-dm-sheet-390", scheme)
    await context.close()
  })
}

const DM_SAM = { user_uuid: SAM.user_uuid, user_name: SAM.user_name, user_full_name: SAM.user_full_name }
const DM_CHAT = {
  chat_uuid: uuid(300), chat_from: MAYA, chat_to: DM_SAM, chat_created_at: at(10, 30), chat_body_text: "<p>Can you review the banner?</p>",
  chat_attachments: [], chat_comment_count: 0, chat_reactions: [],
}

/** The app on stubs with Sam's DM with Maya: unread 1 once a mark has landed (POST /conversations/dm/{id}/unread). */
async function stubbedDm(page: Page, testInfo: TestInfo) {
  const grouping = [SAM.user_uuid, MAYA.user_uuid].sort().join(" ")
  let dmUnread = 0
  const dms = () => [{ dm_grouping_id: grouping, dm_unread: dmUnread, dm_chats: [DM_CHAT], dm_participants: [MAYA, DM_SAM], dm_notification_type: "all" }]
  const chat = DM_CHAT
  return stubbed(page, testInfo, true, (writes) => ({
    "/user/sidebarNav": () => ({ msg: "ok", data: { ...SAM, user_channels: [channel], user_dms: dms() } }),
    [`/dm/latestChat/${MAYA.user_uuid}`]: { msg: "ok", data: { chats: [chat], has_more: false, unread: 0 } },
    "/user/dm-ai-suggestions": { msg: "ok", data: [] },
    "/conversations/dm/": (url: URL, request: Request) => {
      if (url.pathname.endsWith("/unread") && request.method() === "POST") {
        writes.push(`dm unread from ${(request.postDataJSON() as { from: string }).from}`)
        dmUnread = 1
        return { msg: "ok", data: { unread: 1, first_unread: chat.chat_uuid } }
      }
      return { msg: "ok", data: { pins: [], can_pin: true, max: 100 } }
    },
    "/dm/getLatestChatList": () => ({ msg: "ok", data: { ...SAM, user_dms: dms() } }),
  }))
}

// slack-11 gap 5: the Inbox's row (the walk's step f): Mark unread puts its dot back, Mark read takes it away,
// at 1280 light and dark. The Inbox badge is the server's count of what came since the last look, so a row
// marked unread here keeps its dot without counting on the badge.
for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: an Inbox row's Mark unread puts its dot back, and Mark read takes it away`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
    const page = await context.newPage()
    const item = {
      activity_type: "MENTION", time: at(10, 40), priority: "high", unread: false, actor_kind: "person",
      mention: { mention_created_at: at(10, 40), mention_post: { post_uuid: uuid(400), post_text: "Can you check the rollback steps?", post_channel: { ch_uuid: LAUNCH, ch_name: "launch" }, post_by: MAYA } },
    }
    await stubbed(page, testInfo, true, () => ({
      "/activity/unified": { msg: "ok", data: { has_more: false, activities: [item] } },
      "/activity/unread": { msg: "ok", data: { count: 0 } },
    }))
    await page.goto("/app/inbox", { waitUntil: "domcontentloaded", timeout: 120_000 })
    const row = page.locator("[data-feed-row]").filter({ hasText: "Can you check the rollback steps?" }).first()
    await expect(row).toBeVisible({ timeout: 60_000 })
    await tidy(page)
    await expect(row).not.toHaveAttribute("data-unread", /.*/)
    await row.hover()
    await row.getByRole("button", { name: "Mark unread" }).click()
    await expect(row).toHaveAttribute("data-unread", /.*/)
    if (process.env.SHOTS_DIR) await reviewShot(page, "gap5-inbox-unread", scheme)
    await row.hover()
    await row.getByRole("button", { name: "Mark read" }).click()
    await expect(row).not.toHaveAttribute("data-unread", /.*/)
    await context.close()
  })
}

// slack-11 (ROWMEASURE-WZ40P): at 1280, Mark thread unread from the Inbox's reading pane never reached a fresh
// page: the Threads tab read a thread its pane showed whenever it came back unread, so the mark was taken back at
// once. The stubs keep the thread's read as the server does (PUT /chat-threads/{root}/read flips it, the list
// and the count follow), so a fresh page shows only what the server kept.
function followedThread(writes: string[]) {
  let unread = false
  const thread = () => ({
    root: ROOT.post_uuid, conversation: { kind: "channel", id: LAUNCH }, place: { name: "launch" },
    message: { html: ROOT.post_text, by: MAYA, created_at: ROOT.post_created_at }, replies: 2, new: unread ? 1 : 0,
    latest: [], last_reply_at: at(11, 1), unread, follow: "on",
  })
  return {
    [THREAD_READ]: (_url: URL, request: Request) => {
      const read = (request.postDataJSON() as { read: boolean }).read
      writes.push(`thread read ${read}`)
      unread = !read
      return { msg: "ok", data: { root: ROOT.post_uuid, read } }
    },
    "/chat-threads/unread": () => ({ msg: "ok", data: { unread: unread ? 1 : 0 } }),
    "/chat-threads": () => ({ msg: "ok", data: { threads: [thread()], unread: unread ? 1 : 0 } }),
  }
}

// The list names a person as everywhere (displayNameOf): Maya by her user name.
const threadRow = (page: Page, unread: boolean) => page.getByRole("link", { name: unread ? /^maya in #launch\. 2 replies, 1 new$/ : /^maya in #launch\. 2 replies$/ })

/** A fresh page of the Inbox's Threads tab: the thread is unread there, and the tab counts it. */
async function threadsSayUnread(page: Page) {
  await page.goto("/app/inbox?tab=threads", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(threadRow(page, true)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole("tab", { name: /Threads/ })).toContainText("1")
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: Mark thread unread from the Inbox's reading pane stays unread, there and on a fresh page`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
    const page = await context.newPage()
    const writes: string[] = []
    await stubbed(page, testInfo, true, () => followedThread(writes))
    await page.goto("/app/inbox?tab=threads", { waitUntil: "domcontentloaded", timeout: 120_000 })
    await threadRow(page, false).click()
    const panel = page.locator("[data-right-panel]")
    const replyRow = panel.locator("[data-message-row]").filter({ hasText: "Banner copy is ready." }).first()
    await expect(replyRow).toBeVisible({ timeout: 60_000 })
    await replyRow.hover()
    await replyRow.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Mark thread unread" }).click()
    await expect.poll(() => writes).toContain("thread read false")
    // The list comes back unread beside the pane that still shows the thread, and nothing reads it again.
    await expect(threadRow(page, true)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1_500)
    expect(writes.slice(writes.indexOf("thread read false"))).toEqual(["thread read false"])
    await shoot(page, "unread-pane-thread")
    await threadsSayUnread(page)
    // Opened again from its row, it is read.
    await threadRow(page, true).click()
    await expect.poll(() => writes.at(-1)).toBe("thread read true")
    await context.close()
  })

  test(`at 390 with touch, ${scheme}: Mark thread unread from a thread opened from Threads stays unread on a fresh page`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await phone(browser, testInfo)
    await page.emulateMedia({ colorScheme: scheme })
    const writes: string[] = []
    await stubbed(page, testInfo, true, () => followedThread(writes))
    await page.goto("/app/inbox?tab=threads", { waitUntil: "domcontentloaded", timeout: 120_000 })
    await threadRow(page, false).tap()
    await expect(page.getByText("Rollout window confirmed.")).toBeVisible({ timeout: 60_000 })
    const sheet = await longPress(page, "Banner copy is ready.")
    await sheet.getByRole("button", { name: "Mark thread unread", exact: true }).tap()
    await expect.poll(() => writes).toContain("thread read false")
    await threadsSayUnread(page)
    await context.close()
  })

  // The list's own Mark unread (its row's tool, and U on the row) says unread on screen before its write is sent:
  // the hold (lib/conversation/threadFollow) is set before the write, so the pane showing the thread leaves it.
  for (const how of ["tool", "key"] as const) {
    test(`at 1280 ${scheme}: the Threads row's own Mark unread (${how}) on the thread the pane shows stays unread`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
      const page = await context.newPage()
      const writes: string[] = []
      await stubbed(page, testInfo, true, () => followedThread(writes))
      await page.goto("/app/inbox?tab=threads", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await threadRow(page, false).click()
      const panel = page.locator("[data-right-panel]")
      await expect(panel.locator("[data-message-row]").filter({ hasText: "Banner copy is ready." }).first()).toBeVisible({ timeout: 60_000 })
      await page.waitForTimeout(1_500)
      const before = writes.length
      if (how === "tool") {
        await threadRow(page, false).hover()
        await page.getByRole("button", { name: /^Mark unread/ }).first().click()
      } else {
        await threadRow(page, false).focus()
        await page.keyboard.press("u")
      }
      await expect.poll(() => writes.slice(before)).toContain("thread read false")
      await expect(threadRow(page, true)).toBeVisible({ timeout: 10_000 })
      await page.waitForTimeout(2_000)
      expect(writes.slice(before)).toEqual(["thread read false"])
      await threadsSayUnread(page)
      await context.close()
    })
  }

  test(`at 390 with touch, ${scheme}: the Threads row's Actions marks its thread unread, and a fresh page says so`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const { context, page } = await phone(browser, testInfo)
    await page.emulateMedia({ colorScheme: scheme })
    const writes: string[] = []
    await stubbed(page, testInfo, true, () => followedThread(writes))
    await page.goto("/app/inbox?tab=threads", { waitUntil: "domcontentloaded", timeout: 120_000 })
    // The row's link stretches over it; its Actions (the tools' drawer, on a screen that can't hover) sits beside it.
    await page.locator("[data-thread-row]").filter({ has: threadRow(page, false) }).getByRole("button", { name: "Actions" }).tap()
    await page.getByRole("menu").getByRole("menuitem", { name: /^Mark unread/ }).tap()
    await expect.poll(() => writes).toContain("thread read false")
    await expect(threadRow(page, true)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1_500)
    expect(writes).toEqual(["thread read false"])
    await threadsSayUnread(page)
    await context.close()
  })
}
