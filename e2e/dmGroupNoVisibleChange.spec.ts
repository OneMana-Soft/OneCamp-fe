import { expect, test, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { hoverWhenReachable } from "./menuReach"
import { holdUntil } from "./sheetLayout"
import { SAM, stubBackend } from "./stubbedApp"

// A DM and a group work as they did when their adapters came to own their
// state (slack-23 W1: nothing a person sees changes). In a real browser with
// no backend, at 1280 with the keyboard and at 390 with touch, light and dark,
// in a DM and in a group alike: the conversation opens on its messages, a
// message sent from its box lands in it, its sender edits it in place, a
// reaction is added beside another's, a message is marked unread from there,
// and an unsent draft stays in its own box across a switch to the other
// conversation and back. With SHOTS=<dir> each step is saved.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const JONAS = { user_uuid: "6c2e8d3f-9a4b-4e7c-8f1d-2b3c4d5e6f70", user_name: "jonas", user_full_name: "Jonas Berg", user_email_id: "jonas@example.com" }
const GROUP = "0c4a0000-0000-4000-8000-0000000003c2"
const PAIR = [SAM.user_uuid, MAYA.user_uuid].sort().join(" ")
const at = (m: number) => new Date(Date.UTC(2026, 9, 23, 9, m)).toISOString()
const id = (n: number) => `0c4a0000-0000-4000-8000-${String(n).padStart(12, "0")}`
type Person = typeof MAYA

// Each conversation's one message, with its author's 👀 on it.
const said = (n: number, by: Person, text: string) => ({
  chat_uuid: id(n), chat_from: by, chat_to: SAM, chat_created_at: at(n), chat_attachments: [], chat_comment_count: 0,
  chat_body_text: `<p>${text}</p>`,
  chat_reactions: [{ uid: `0x${n}`, reaction_emoji_id: "eyes", reaction_added_by: by, reaction_added_at: at(n), reaction_on_content_added_by: by }],
})
const DM_SAID = said(2, MAYA, "Is the checklist done?")
const GROUP_SAID = said(3, JONAS, "Friday at 10 works for us.")
const list = [
  { dm_grouping_id: PAIR, dm_unread: 0, dm_last_chat_at: at(2), dm_participants: [SAM, MAYA], dm_chats: [DM_SAID] },
  { dm_grouping_id: GROUP, dm_unread: 0, dm_last_chat_at: at(3), dm_participants: [SAM, MAYA, JONAS], dm_chats: [GROUP_SAID] },
]

const conversations = [
  { kind: "DM", url: `/app/chat/${MAYA.user_uuid}`, seen: "Is the checklist done?", first: DM_SAID.chat_uuid,
    send: "/dm/createChat", update: "/dm/updateChat", unread: `/conversations/dm/${encodeURIComponent(PAIR)}/unread` },
  { kind: "group", url: `/app/chat/group/${GROUP}`, seen: "Friday at 10 works for us.", first: GROUP_SAID.chat_uuid,
    send: "/groupChat/createChat", update: "/groupChat/updateChat", unread: `/conversations/group/${GROUP}/unread` },
] as const

const views = [
  { name: "1280", way: "with the keyboard", viewport: { width: 1280, height: 860 }, phone: false },
  { name: "390", way: "with touch", viewport: { width: 390, height: 844 }, phone: true },
] as const
type View = (typeof views)[number]

async function answer(tab: Page, testInfo: TestInfo) {
  let sent = 0
  const landed = () => {
    sent += 1
    return { msg: "ok", data: { uuid: id(40 + sent), chat_uuid: id(40 + sent), chat_created_at: at(30 + sent) } }
  }
  const page = (chats: unknown[]) => ({ msg: "ok", data: { chats, has_more: false } })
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
    [conversations[0].unread]: { msg: "ok", data: { unread: 1, first_unread: DM_SAID.chat_uuid } },
    [conversations[1].unread]: { msg: "ok", data: { unread: 1, first_unread: GROUP_SAID.chat_uuid } },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    [`/dm/latestChat/${MAYA.user_uuid}`]: page([DM_SAID]),
    "/user/dm-ai-suggestions": { msg: "ok", data: [] },
    [`/groupChat/getDmParticipants/${GROUP}`]: { msg: "ok", data: { dm_grouping_id: GROUP, dm_participants: [SAM, MAYA, JONAS], dm_unread: 0, dm_notification_type: "all", dm_recording: [] } },
    [`/groupChat/latestChat/${GROUP}`]: page([GROUP_SAID]),
    "/dm/createChat": landed,
    "/groupChat/createChat": landed,
    "/dm/updateChat": { msg: "ok" },
    "/groupChat/updateChat": { msg: "ok" },
    "/dm/addOrCreateReaction": { msg: "ok", data: { reaction_dgraph_id: "0x9" } },
    "/groupChat/addOrCreateReaction": { msg: "ok", data: { reaction_dgraph_id: "0x9" } },
    "/dm/": { msg: "ok", data: [] },
    "/groupChat/": { msg: "ok", data: [] },
  })
}

/** Every write the page sends: its path and its body. */
function writesOf(tab: Page) {
  const writes: { path: string; body: string }[] = []
  tab.on("request", (r: Request) => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(r.method())) writes.push({ path: new URL(r.url()).pathname, body: r.postData() ?? "" })
  })
  return writes
}

async function opened(browser: Browser, testInfo: TestInfo, view: View, scheme: "light" | "dark") {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme,
    ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
  })
  // The demo's corner card opens a moment after a visitor first posts, and on
  // a phone it sat over their message, where the long press for Mark unread
  // goes: turned down already (components/banner/DemoLeadPrompt), as other
  // walks seed it.
  await context.addInitScript(() => {
    try {
      localStorage.setItem("onecamp:demo-lead-dismissed", "1")
    } catch {
      /* the card then opens, and the press says what it met */
    }
  })
  const tab = await context.newPage()
  const writes = writesOf(tab)
  await answer(tab, testInfo)
  return { context, tab, writes }
}

const box = (tab: Page, view: View) => (view.phone ? tab.locator("[data-phone-composer] [contenteditable='true']") : tab.locator("[contenteditable='true']").last())
const press = (view: View, target: Locator) => (view.phone ? target.tap() : target.click())
const shoot = (tab: Page, name: string) => (process.env.SHOTS ? tab.screenshot({ path: `${process.env.SHOTS}/${name}.png` }) : Promise.resolve(Buffer.alloc(0)))

/** The message's own actions: the phone's long-press sheet, or the computer's More menu. */
async function action(tab: Page, view: View, row: Locator, words: string, name: string) {
  if (view.phone) {
    const sheet = tab.locator("[data-message-sheet]")
    await holdUntil(tab, row.getByText(words).first(), sheet)
    await sheet.getByRole("button", { name, exact: true }).tap()
    return
  }
  await hoverWhenReachable(row)
  await row.getByRole("button", { name: "More actions" }).click()
  await tab.getByRole("menuitem", { name, exact: true }).click()
}

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    for (const c of conversations) {
      test(`at ${view.name} ${view.way}, ${scheme}: a ${c.kind} opens, sends, edits, reacts and marks unread as it did`, async ({ browser }, testInfo) => {
        test.setTimeout(240_000)
        const { context, tab, writes } = await opened(browser, testInfo, view, scheme)
        const shot = (step: string) => shoot(tab, `w1-${c.kind}-${view.name}-${scheme}-${step}`)
        await tab.goto(c.url, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const rows = tab.locator("[data-message-row]")
        const theirs = rows.filter({ hasText: c.seen }).first()
        await expect(theirs).toBeVisible({ timeout: 60_000 })
        await shot("open")

        // Sent from its box: one write to its own endpoint, with the words; the message lands and the box is empty.
        const words = `Notes for the ${c.kind}`
        await press(view, box(tab, view))
        await tab.keyboard.type(words)
        if (view.phone) await tab.locator("[data-phone-composer]").getByRole("button", { name: "Send", exact: true }).tap()
        else await tab.keyboard.press("Enter")
        await expect.poll(() => writes.filter((w) => w.path.endsWith(c.send)).map((w) => w.body.includes(words))).toEqual([true])
        const mine = rows.filter({ hasText: words }).first()
        await expect(mine).toBeVisible()
        await expect(box(tab, view)).not.toContainText(words)
        await shot("sent")

        // Edited in place by its sender: one write to its own endpoint, and the row reads the new words.
        await action(tab, view, mine, words, "Edit message")
        const editing = mine.locator("[contenteditable='true']")
        await expect(editing).toBeVisible()
        await editing.click()
        await tab.keyboard.press("ControlOrMeta+a")
        await tab.keyboard.type(`${words}, edited`)
        if (view.phone) await tab.getByRole("button", { name: "Save", exact: true }).tap()
        else await tab.keyboard.press("Enter")
        await expect.poll(() => writes.filter((w) => w.path.endsWith(c.update)).map((w) => w.body.includes(`${words}, edited`))).toEqual([true])
        await expect(rows.filter({ hasText: `${words}, edited` }).first()).toBeVisible()
        await expect(mine.locator("[contenteditable='true']")).toHaveCount(0)
        await shot("edited")

        // A reaction beside another's: their 👀 is pressed for the reader too.
        await expect(theirs.locator('[data-reaction][aria-pressed="true"]')).toHaveCount(0)
        await press(view, theirs.locator('[data-reaction][aria-pressed="false"]').first())
        await expect.poll(() => writes.filter((w) => /Reaction/.test(w.path)).length).toBe(1)
        await expect(theirs.locator('[data-reaction][aria-pressed="true"]')).toHaveCount(1)
        await shot("reacted")

        // Marked unread from their message: the phone's sheet, or Alt-click on a computer.
        if (view.phone) await action(tab, view, theirs, c.seen, "Mark unread")
        else await theirs.getByText(c.seen).click({ modifiers: ["Alt"] })
        await expect.poll(() => writes.filter((w) => w.path === c.unread).map((w) => w.body.includes(c.first))).toEqual([true])
        await shot("unread")
        await context.close()
      })
    }

    test(`at ${view.name} ${view.way}, ${scheme}: a draft stays in its own box across a switch between a DM and a group`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const { context, tab, writes } = await opened(browser, testInfo, view, scheme)
      const [dm, group] = conversations
      const dmRow = tab.locator(`a[href$="/app/chat/${MAYA.user_uuid}"]:visible`).first()
      const groupRow = tab.locator(`a[href$="/app/chat/group/${GROUP}"]:visible`).first()
      const seen = (text: string) => expect(tab.locator("[data-message-row]").getByText(text)).toBeVisible({ timeout: 60_000 })
      // Into a conversation from the list: a phone's list is its own page, a computer's sits beside the conversation.
      const into = async (row: Locator) => {
        if (view.phone && !/\/app\/chat\/?$/.test(new URL(tab.url()).pathname)) await tab.goBack()
        await expect(row).toBeVisible({ timeout: 60_000 })
        await press(view, row)
      }
      await tab.goto(view.phone ? "/app/chat" : dm.url, { waitUntil: "domcontentloaded", timeout: 120_000 })
      if (view.phone) await into(dmRow)
      await seen(dm.seen)
      await press(view, box(tab, view))
      await tab.keyboard.type("Draft for Maya, not sent")
      await expect(box(tab, view)).toContainText("Draft for Maya, not sent")

      await into(groupRow)
      await seen(group.seen)
      await expect(box(tab, view)).not.toContainText("Draft for Maya")
      await press(view, box(tab, view))
      await tab.keyboard.type("Draft for the group, not sent")
      await expect(box(tab, view)).toContainText("Draft for the group, not sent")

      await into(dmRow)
      await seen(dm.seen)
      await expect(box(tab, view)).toContainText("Draft for Maya, not sent")
      await expect(box(tab, view)).not.toContainText("Draft for the group")
      await shoot(tab, `w1-draft-dm-${view.name}-${scheme}`)

      await into(groupRow)
      await seen(group.seen)
      await expect(box(tab, view)).toContainText("Draft for the group, not sent")
      await expect(box(tab, view)).not.toContainText("Draft for Maya")
      await shoot(tab, `w1-draft-group-${view.name}-${scheme}`)
      // Nothing was sent on the way.
      expect(writes.filter((w) => w.path.endsWith(dm.send) || w.path.endsWith(group.send))).toEqual([])
      await context.close()
    })
  }
}
