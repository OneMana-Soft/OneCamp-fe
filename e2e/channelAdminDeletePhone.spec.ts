import { expect, test, type Locator, type Page, type Request } from "@playwright/test"
import { reviewShot, SAM, stubBackend, tidy, untilStill } from "./stubbedApp"
import { LONG_PRESS_WITHIN_MS, holdUntil } from "./sheetLayout"

// A CHANNEL ADMIN MAY DELETE ON A PHONE TOO (the 7 Dec UX review's 21b), in a
// real browser with no backend, at 390 with touch, light and dark. The phone
// channel page never told its list who was an admin, so a long press on
// someone else's message offered an admin no Delete, where a computer's menu
// did. Now both read one rule (lib/conversation/messageActions canDo: delete
// is the author's or a channel admin's; the server stays the authority): an
// admin's sheet on Maya's message has Delete, which asks first and then
// deletes; a member's has none. Neither is offered Edit on another's words.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f2"
const at = (h: number, m: number) => new Date(Date.UTC(2026, 9, 23, h, m)).toISOString()
const POST = {
  post_uuid: "0c4a0000-0000-4000-8000-000000000201", post_text: "<p>Banner copy is ready for review.</p>", post_by: MAYA, post_created_at: at(10, 59),
  post_attachments: [], post_reactions: [], post_comment_count: 0, post_comments: [],
}
const channel = (admin: boolean) => ({
  ch_uuid: LAUNCH, ch_name: "launch", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: admin ? 1 : 0, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
})

type Deleted = { path: string; body: Record<string, unknown> }

async function stubbed(page: Page, testInfo: Parameters<typeof stubBackend>[1], admin: boolean) {
  const deleted: Deleted[] = []
  const took = (path: string) => (_url: URL, request: Request) => {
    deleted.push({ path, body: request.postDataJSON() as Record<string, unknown> })
    return { msg: "ok" }
  }
  const info = channel(admin)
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
    "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [info] } },
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: info },
    "/ch/userActiveChannelsWithLatestPost": { msg: "ok", channels_list: [info] },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [POST], has_more: false } },
    [`/po/oldPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/newPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    "/agent-card/channel": { msg: "ok", data: [] },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    "/later": { msg: "ok", data: [] },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    "/dm/": { msg: "ok", data: [] },
    "/po/deletePost": took("/po/deletePost"),
  })
  return deleted
}

/** A finger held on Maya's message until its sheet opens; the settled sheet. */
async function longPress(page: Page): Promise<Locator> {
  const text = "Banner copy is ready for review."
  const row = page.locator("[data-message-row]").filter({ hasText: text }).first()
  const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
  await holdUntil(page, row.getByText(text).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
  await untilStill(page)
  return sheet
}

for (const scheme of ["light", "dark"] as const) {
  for (const admin of [true, false]) {
    const who = admin ? "a channel admin" : "a member"
    test(`at 390 with touch, ${scheme}: ${who} long-presses someone else's message on the channel page and ${admin ? "gets Delete, which asks first" : "gets no Delete"}`, async ({ browser }, testInfo) => {
      test.setTimeout(180_000)
      const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme })
      const page = await context.newPage()
      const deleted = await stubbed(page, testInfo, admin)
      await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(page.getByText("Banner copy is ready for review.")).toBeVisible({ timeout: 60_000 })
      await tidy(page)

      const sheet = await longPress(page)
      await expect(sheet.getByRole("button", { name: "Copy text" })).toBeVisible()
      await expect(sheet.getByRole("button", { name: "Edit message" })).toHaveCount(0)
      const remove = sheet.getByRole("button", { name: "Delete message" })
      if (!admin) {
        await expect(remove).toHaveCount(0)
        await reviewShot(page, "channel-member-sheet", scheme)
        await context.close()
        return
      }
      await remove.scrollIntoViewIfNeeded()
      await expect(remove).toBeVisible()
      await reviewShot(page, "channel-admin-sheet", scheme)
      await remove.tap()
      const ask = sheet.getByRole("group", { name: "Delete this message?" })
      await expect(ask).toContainText("Delete for everyone?")
      await expect(ask).toBeInViewport({ ratio: 1 })
      expect(deleted).toEqual([])
      await ask.getByRole("button", { name: "Delete", exact: true }).tap()
      await expect.poll(() => deleted, { timeout: 15_000 }).toEqual([{ path: "/po/deletePost", body: { post_id: POST.post_uuid } }])
      await context.close()
    })
  }
}
