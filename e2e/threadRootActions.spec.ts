import { expect, test, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { hoverWhenReachable } from "./menuReach"
import { holdUntil } from "./sheetLayout"
import { SAM, reviewShot, stubBackend, withStatus } from "./stubbedApp"

// A THREAD'S ROOT NAMES ITS MESSAGE AS ITS LIST DOES (FWD-1), in a real
// browser on a production build, light and dark. On a computer the thread
// panel's root of a DM or a group offered no Forward, Save for later or Copy
// link: the panel handed its toolbar the message's id where the list hands the
// other person, and no message. At 1280 Sam opens the thread of a message in
// a group and in a DM: its root forwards the message by its own kind (the
// preview read by its kind's route), and Save for later keeps a link that
// opens that message in its conversation. At 390 with touch, the phone's
// thread page's root forwards the group's message as a group's, as it did.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const JONAS = { user_uuid: "6c2e8d3f-9a4b-4e7c-8f1d-2b3c4d5e6f70", user_name: "jonas", user_full_name: "Jonas Berg", user_email_id: "jonas@example.com" }
const GROUP = "0f0a0000-0000-4000-8000-0000000003c2"
const DM = [SAM.user_uuid, MAYA.user_uuid].sort().join(" ")
const message = (id: string, from: typeof MAYA, words: string) => ({
  chat_uuid: id, chat_from: from, chat_created_at: "2026-10-23T09:03:00.000Z", chat_attachments: [],
  chat_comment_count: 1, chat_reactions: [], chat_body_text: `<p>${words}</p>`,
})
const IN_GROUP = message("0f0a0000-0000-4000-8000-000000000003", JONAS, "Friday at 10 works for us.")
const IN_DM = message("0f0a0000-0000-4000-8000-000000000004", MAYA, "The launch notes are in.")
const words = (m: typeof IN_GROUP) => m.chat_body_text.replace(/<[^>]*>/g, "")
const list = [
  { dm_grouping_id: GROUP, dm_unread: 0, dm_last_chat_at: IN_GROUP.chat_created_at, dm_participants: [SAM, MAYA, JONAS], dm_chats: [IN_GROUP] },
  { dm_grouping_id: DM, dm_unread: 0, dm_last_chat_at: IN_DM.chat_created_at, dm_participants: [SAM, MAYA], dm_chats: [IN_DM] },
]

const kinds = [
  {
    name: "a group's", shot: "group", said: IN_GROUP, path: `/app/chat/group/${GROUP}`,
    // A group's preview route answers a member who didn't send it; a DM's refuses (CODE-REVIEWER-886 N1).
    preview: `/groupChat/getChatOnlyText/${IN_GROUP.chat_uuid}`, refused: "/dm/getChatOnlyText/",
  },
  {
    name: "a DM's", shot: "dm", said: IN_DM, path: `/app/chat/${MAYA.user_uuid}`,
    preview: `/dm/getChatOnlyText/${IN_DM.chat_uuid}`, refused: "/groupChat/getChatOnlyText/",
  },
] as const
type Kind = (typeof kinds)[number]

async function opened(browser: Browser, testInfo: TestInfo, kind: Kind, scheme: "light" | "dark", phone: boolean) {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 860 }, colorScheme: scheme,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
  })
  await context.addInitScript(() => {
    try {
      localStorage.setItem("onecamp:demo-lead-dismissed", "1")
      localStorage.setItem("oc_keys_tip_seen", "1")
    } catch {
      /* the cards then open, and the presses say what they met */
    }
  })
  const tab = await context.newPage()
  // Every Later entry saved, as the server took it.
  const saved: Record<string, unknown>[] = []
  const page = (chats: unknown[]) => ({ msg: "ok", data: { chats, has_more: false } })
  const said = kind.said
  await stubBackend(tab, testInfo, {
    "/command/catalog": { msg: "ok", data: { commands: [] } },
    "/message/scheduled": { msg: "ok", data: [] },
    "/user/notificationStatus": { msg: "ok", data: {} },
    "/ai/voice-input": { msg: "ok", data: {} },
    "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
    "/activity/seen": { msg: "ok" },
    "/user/botKinds": { msg: "ok", data: {} },
    "/dm/publishChatTyping": { msg: "ok" },
    "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [], user_dms: list } },
    "/dm/getLatestChatList": { msg: "ok", data: { ...SAM, user_dms: list } },
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA, JONAS] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    "/user/dm-ai-suggestions": { msg: "ok", data: [] },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    [`/groupChat/getDmParticipants/${GROUP}`]: { msg: "ok", data: { dm_grouping_id: GROUP, dm_participants: [SAM, MAYA, JONAS], dm_unread: 0, dm_notification_type: "all", dm_recording: [] } },
    [`/groupChat/latestChat/${GROUP}`]: page([IN_GROUP]),
    // A phone's thread page reads the group's messages from its root on.
    [`/groupChat/newChatsIncludingCurrentChat/${GROUP}/${IN_GROUP.chat_uuid}`]: page([IN_GROUP]),
    [`/dm/latestChat/${MAYA.user_uuid}`]: page([IN_DM]),
    // The thread: its root and one reply.
    [`/dm/chatWithAllComments/${said.chat_uuid}`]: {
      msg: "ok",
      data: { ...said, chat_comments: [{ comment_uuid: "0f0a0000-0000-4000-8000-0000000000c1", comment_text: "<p>Agreed.</p>", comment_by: SAM, comment_created_at: "2026-10-23T09:05:00.000Z" }] },
    },
    // The preview, read by the message's own kind's route; the other kind's refuses it.
    [kind.preview]: { msg: "got chat successfully!", data: said },
    [kind.refused]: withStatus(403, { msg: "Not authorized to view this message" }),
    "/later/save": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as Record<string, unknown>
      saved.push(body)
      return { msg: "ok", data: { id: "later-1", ...body, created_at: "2026-10-23T09:10:00.000Z" } }
    },
    "/later": { msg: "ok", data: { items: [], has_more: false } },
    "/dm/": { msg: "ok", data: [] },
    "/groupChat/": { msg: "ok", data: [] },
  })
  return { context, tab, saved }
}

/** The thread panel open on the message, its root's toolbar shown. */
async function rootOf(tab: Page, kind: Kind): Promise<Locator> {
  await tab.goto(kind.path, { waitUntil: "domcontentloaded", timeout: 120_000 })
  const row = tab.locator("[data-message-row]").filter({ hasText: words(kind.said) }).first()
  await expect(row).toBeVisible({ timeout: 60_000 })
  await hoverWhenReachable(row)
  await row.getByRole("button", { name: "Reply in thread" }).click()
  const panel = tab.locator("[data-right-panel-thread]")
  await expect(panel.getByText("Agreed.")).toBeVisible({ timeout: 60_000 })
  const root = panel.locator("[data-thread-root]")
  await hoverWhenReachable(root)
  await expect(root.getByRole("toolbar", { name: "Message actions" })).toBeVisible()
  return root
}

for (const kind of kinds) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at 1280, ${scheme}: ${kind.name} thread's root forwards its message by its kind and saves a link that opens it`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const { context, tab, saved } = await opened(browser, testInfo, kind, scheme, false)
      const root = await rootOf(tab, kind)

      // Forward, from the root's More menu: the dialog shows the message's own words, read by its kind's route.
      await root.getByRole("button", { name: "More actions" }).click()
      const menu = tab.getByRole("menu")
      for (const row of ["Forward", "Copy link", "Mark unread", "Pin to this conversation"]) {
        await expect(menu.getByRole("menuitem", { name: row, exact: true })).toBeVisible()
      }
      await reviewShot(tab, `thread-root-more-${kind.shot}`, scheme)
      await menu.getByRole("menuitem", { name: "Forward", exact: true }).click()
      const dialog = tab.getByRole("dialog", { name: "Forward this message" })
      await expect(dialog.getByText(words(kind.said))).toBeVisible({ timeout: 60_000 })
      await expect(dialog.getByText("Couldn't load the message preview.")).toHaveCount(0)
      await tab.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)

      // Save for later, from the root's toolbar: the message, with a link that opens it in its conversation.
      await hoverWhenReachable(root)
      await root.getByRole("button", { name: "Save for later" }).click()
      await tab.getByRole("menuitem", { name: "Save, no reminder" }).click()
      await expect.poll(() => saved.length).toBe(1)
      expect(saved[0]).toEqual(expect.objectContaining({ item_type: "chat", item_id: kind.said.chat_uuid, link: `${kind.path}/${kind.said.chat_uuid}` }))
      await context.close()
    })
  }
}

// D1's notes on the root (DESIGN-REVIEWER-6): its toolbar lay 2px over the panel header's hairline (N3), and
// "Tomorrow morning" with its time wrapped to a 52px row in Remind me (N1) and ran 6px past its column in
// Save for later (N2). Tuesday noon on the browser's clock, so tomorrow is a Wednesday, the widest day.
const TUESDAY_NOON = new Date("2026-10-20T06:30:00.000Z")

/**
 * Each open menu's rows: the words (any space as one plain space: a time's "9:00 AM" has a no-break space),
 * the height, and how far the row's last piece runs past its content box (px, + = over).
 */
const menuRows = (tab: Page) =>
  tab.evaluate(() =>
    [...document.querySelectorAll("[role=menu]")].map((m) =>
      [...m.querySelectorAll("[role=menuitem]")].map((i) => {
        const b = i.getBoundingClientRect()
        const last = i.lastElementChild?.getBoundingClientRect()
        return { text: (i.textContent ?? "").replace(/\s+/g, " ").trim(), height: Math.round(b.height), over: last ? Math.round(last.right - (b.right - parseFloat(getComputedStyle(i).paddingRight))) : 0 }
      }),
    ),
  )

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280, ${scheme}: a DM thread's root sits clear of the panel's header, and its reminder times stay on their rows`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const kind = kinds[1]
    const { context, tab } = await opened(browser, testInfo, kind, scheme, false)
    await tab.clock.setFixedTime(TUESDAY_NOON)
    const root = await rootOf(tab, kind)
    const panel = tab.locator("[data-right-panel-thread]")

    // N3: the toolbar starts below the header's bottom line, not on it.
    const gap = await panel.evaluate((p) => {
      const bar = p.querySelector("[data-thread-root] [data-message-toolbar]")!.getBoundingClientRect()
      return bar.top - p.firstElementChild!.getBoundingClientRect().bottom
    })
    expect(gap, "the root's toolbar clears the panel header's hairline").toBeGreaterThanOrEqual(1)
    await reviewShot(tab, "thread-root-bar-dm", scheme)

    // N1: Remind me's rows are one line each, the time inside its row.
    await root.getByRole("button", { name: "More actions" }).click()
    await tab.getByRole("menu").getByRole("menuitem", { name: /Remind me/ }).hover()
    await expect(tab.getByRole("menu")).toHaveCount(2, { timeout: 10_000 })
    const remind = (await menuRows(tab))[1]
    expect(remind.map((r) => r.text)).toContain("Tomorrow morningWed 9:00 AM")
    for (const row of remind) {
      expect(row.height, `${row.text}: one line`).toBeLessThanOrEqual(32)
      expect(row.over, `${row.text}: its time inside the row`).toBeLessThanOrEqual(0)
    }
    await reviewShot(tab, "thread-root-remind-dm", scheme)
    await tab.keyboard.press("Escape")
    await tab.keyboard.press("Escape")
    await expect(tab.getByRole("menu")).toHaveCount(0)

    // N2: Save for later's times end on one column, inside their rows.
    await hoverWhenReachable(root)
    await root.getByRole("button", { name: "Save for later" }).click()
    await expect(tab.getByRole("menuitem", { name: "Save, no reminder" })).toBeVisible()
    const later = (await menuRows(tab))[0]
    expect(later.map((r) => r.text)).toContain("Tomorrow morningWed 9:00 AM")
    for (const row of later) {
      expect(row.height, `${row.text}: one line`).toBeLessThanOrEqual(32)
      expect(row.over, `${row.text}: its time inside the row`).toBeLessThanOrEqual(0)
    }
    await reviewShot(tab, "thread-root-save-dm", scheme)
    await context.close()
  })
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 390 with touch, ${scheme}: the thread page's root forwards a group's message as a group's`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const kind = kinds[0]
    const { context, tab } = await opened(browser, testInfo, kind, scheme, true)
    await tab.goto(`${kind.path}/${kind.said.chat_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
    await expect(tab.getByText("Agreed.")).toBeVisible({ timeout: 60_000 })
    const sheet = tab.locator("[data-message-sheet]")
    await holdUntil(tab, tab.getByText(words(kind.said)).first(), sheet)
    await reviewShot(tab, "thread-root-sheet-group", scheme)
    await sheet.getByRole("button", { name: "Forward", exact: true }).tap()
    await expect(tab).toHaveURL(new RegExp(`/app/forward/group/${kind.said.chat_uuid}$`), { timeout: 60_000 })
    await expect(tab.getByText(words(kind.said))).toBeVisible({ timeout: 60_000 })
    await expect(tab.getByText("Couldn't load the message preview.")).toHaveCount(0)
    await context.close()
  })
}
