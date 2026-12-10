import { expect, test, type Browser, type Locator, type Request, type TestInfo } from "@playwright/test"
import { hoverWhenReachable } from "./menuReach"
import { holdUntil } from "./sheetLayout"
import { SAM, reviewShot, stubBackend, withStatus } from "./stubbedApp"

// A GROUP'S MESSAGE IS FORWARDED AS A GROUP'S, AS WRITTEN, ONCE
// (CODE-REVIEWER-886 N1, N2 and N4), in a real browser on a production build,
// at 390 with touch and at 1280 with the keyboard, light and dark. Sam forwards
// Jonas's message in their group, which Sam didn't send. A phone opened its
// forward page as a direct message's, whose preview the server refuses to all
// but its sender and the one it was written to, so Sam read "Couldn't load the
// message preview" (N1). The note's last words, typed just before Forward,
// were not sent (N2). And the first forward goes here but its answer is lost
// on the way back: Send again must carry the same id, so the server forwards
// it once (N4), and the form then closes.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const JONAS = { user_uuid: "6c2e8d3f-9a4b-4e7c-8f1d-2b3c4d5e6f70", user_name: "jonas", user_full_name: "Jonas Berg", user_email_id: "jonas@example.com" }
const GROUP = "0f0a0000-0000-4000-8000-0000000003c2"
const SAID = {
  chat_uuid: "0f0a0000-0000-4000-8000-000000000003", chat_from: JONAS, chat_created_at: "2026-10-23T09:03:00.000Z", chat_attachments: [],
  chat_comment_count: 0, chat_reactions: [], chat_body_text: "<p>Friday at 10 works for us.</p>",
}
const WORDS = "Friday at 10 works for us."
const NOTE = "For you, Maya: the plan for Friday"
const list = [{ dm_grouping_id: GROUP, dm_unread: 0, dm_last_chat_at: SAID.chat_created_at, dm_participants: [SAM, MAYA, JONAS], dm_chats: [SAID] }]

const views = [
  { name: "390", way: "with touch", viewport: { width: 390, height: 844 }, phone: true },
  { name: "1280", way: "with the keyboard", viewport: { width: 1280, height: 860 }, phone: false },
] as const
type View = (typeof views)[number]

/**
 * The forward route behind the server's send-once guard: one forward per
 * client_msg_id. The first forward is written and its answer is lost (the
 * network fails on the way back); every other one is answered. `sent` holds
 * every body taken, `written` the ids the server forwarded.
 */
function forwards() {
  const sent: Record<string, unknown>[] = []
  const written = new Set<string>()
  const answer = (_url: URL, request: Request) => {
    const body = request.postDataJSON() as Record<string, unknown>
    sent.push(body)
    written.add(typeof body.client_msg_id === "string" ? body.client_msg_id : `none-${sent.length}`)
    if (sent.length === 1) return withStatus(0, {})
    return { msg: "Forwarded messaage", status: "success" }
  }
  return { answer, sent, written }
}

async function opened(browser: Browser, testInfo: TestInfo, view: View, scheme: "light" | "dark") {
  const context = await browser.newContext({
    baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme,
    ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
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
  const forward = forwards()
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
    [`/conversations/group/${GROUP}/unread`]: { msg: "ok", data: { unread: 0 } },
    "/user/dm-ai-suggestions": { msg: "ok", data: [] },
    [`/groupChat/getDmParticipants/${GROUP}`]: { msg: "ok", data: { dm_grouping_id: GROUP, dm_participants: [SAM, MAYA, JONAS], dm_unread: 0, dm_notification_type: "all", dm_recording: [] } },
    [`/groupChat/latestChat/${GROUP}`]: page([SAID]),
    // The preview, as the server answers a member who isn't the sender: the
    // group's route reads it; a direct message's refuses it.
    [`/groupChat/getChatOnlyText/${SAID.chat_uuid}`]: { msg: "got chat successfully!", data: SAID },
    "/dm/getChatOnlyText/": withStatus(403, { msg: "Not authorized to view this message" }),
    "/user/searchUserAndChannelList": (_url: URL, request: Request) =>
      ({ msg: "ok", data: (request.postDataJSON() as { search_text: string }).search_text === "maya" ? [{ ...MAYA, user_dgraph_uid: "0x21" }] : [] }),
    "/user/fwdMessage": forward.answer,
    "/dm/": { msg: "ok", data: [] },
    "/groupChat/": { msg: "ok", data: [] },
  })
  return { context, tab, forward }
}

const press = (view: View, target: Locator) => (view.phone ? target.tap() : target.click())

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name} ${view.way}, ${scheme}: a group's message, forwarded by a member who didn't send it, shows its preview, goes with the note's last words, and goes once`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const { context, tab, forward } = await opened(browser, testInfo, view, scheme)
      await tab.goto(`/app/chat/group/${GROUP}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const row = tab.locator("[data-message-row]").filter({ hasText: WORDS }).first()
      await expect(row).toBeVisible({ timeout: 60_000 })

      // Forward, from the phone's sheet or the computer's More menu.
      if (view.phone) {
        const sheet = tab.locator("[data-message-sheet]")
        await holdUntil(tab, row.getByText(WORDS).first(), sheet)
        await sheet.getByRole("button", { name: "Forward", exact: true }).tap()
        await expect(tab).toHaveURL(new RegExp(`/app/forward/group/${SAID.chat_uuid}$`), { timeout: 60_000 })
        // The message's sheet is drawn through its exit (components/ui/keptOverlay), its preview with the words: it goes first.
        await expect(sheet).toHaveCount(0)
      } else {
        await hoverWhenReachable(row)
        await row.getByRole("button", { name: "More actions" }).click()
        await tab.getByRole("menuitem", { name: "Forward", exact: true }).click()
      }
      const form = view.phone ? tab.locator("body") : tab.getByRole("dialog", { name: "Forward this message" })

      // N1: the message's own words, read by the group's route.
      await expect(form.getByText(WORDS)).toBeVisible({ timeout: 60_000 })
      await expect(form.getByText("Couldn't load the message preview.")).toHaveCount(0)

      // On a computer, Enter in the note before a place is chosen is a new line,
      // as it was: there is nothing to forward yet (CODE-REVIEWER-897).
      if (!view.phone) {
        const empty = form.locator("[contenteditable='true']").last()
        await empty.click()
        await tab.keyboard.press("Enter")
        await expect(empty.locator("p")).toHaveCount(2)
        await tab.keyboard.press("Backspace")
        await expect(empty.locator("p")).toHaveCount(1)
        expect(forward.sent).toHaveLength(0)
      }

      // Maya, from the picker; then the note, typed, and Forward at once (Enter in the note on a computer).
      const field = form.locator('[data-forward-picker] input[type="text"]')
      await field.fill("maya")
      await press(view, tab.getByText("maya", { exact: true }).last())
      await expect(form.locator("[data-forward-count]")).toHaveText("1 of 100 places")
      const note = form.locator("[contenteditable='true']").last()
      await press(view, note)
      await tab.keyboard.type(NOTE)
      await reviewShot(tab, "forward-group", scheme)
      const forwardButton = form.getByRole("button", { name: "Forward", exact: true })
      if (view.phone) await forwardButton.tap()
      else await tab.keyboard.press("Enter")

      // The answer is lost: the form stays, with everything in it, for Send again.
      await expect.poll(() => forward.sent.length).toBe(1)
      expect(forward.sent[0]).toEqual(expect.objectContaining({ fwd_chat_uuid: SAID.chat_uuid, fwd_post_uuid: "", fwd_channel_uuid: "" }))
      // N2: the note's words to the last key (the editor's markup around them is its own).
      expect(String(forward.sent[0].fwd_text).replace(/<[^>]*>/g, "")).toBe(NOTE)
      expect(String(forward.sent[0].client_msg_id)).toMatch(/^local-/)
      await expect(forwardButton).toBeEnabled()
      await press(view, forwardButton)

      // N4: Send again is the same forward, and the form closes once it's answered.
      await expect.poll(() => forward.sent.length).toBe(2)
      expect(forward.sent[1]).toEqual(forward.sent[0])
      expect(forward.written.size).toBe(1)
      if (view.phone) await expect(tab).toHaveURL(new RegExp(`/app/chat/group/${GROUP}$`), { timeout: 60_000 })
      else await expect(tab.getByRole("dialog", { name: "Forward this message" })).toHaveCount(0)
      await context.close()
    })
  }
}
