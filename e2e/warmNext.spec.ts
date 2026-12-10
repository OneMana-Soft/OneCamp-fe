import { expect, test, type Page, type Request } from "@playwright/test"
import { SAM, brokerOn, mqttConfig, stubBackend, tidy } from "./stubbedApp"

// The conversations likely next are read before they are opened (fluid-03, lib/conversation/warmNext), in a real
// browser with no backend, at 1280 (a phone reads only on a touch, which opens at once):
// - a read that would mark a conversation seen (a DM's or group's latest page, READAHEAD-BE-1) is only ever asked
//   ahead with the read-ahead header, at idle or on the pointer's rest, so nobody is told it was seen unopened;
// - a message posted between that read and the open shows on the open: its live message lets the read go;
// - so does one posted while the live connection was down: the connection's return lets every read go.

const person = (n: string, user_name: string) => ({ user_uuid: `5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e${n}`, user_name, user_full_name: user_name, uid: `0x${n}`, user_profile_object_key: "" })
const MAYA = person("6f", "Maya Chen")
const JONAS = person("70", "Jonas Weber")
const ME = { ...SAM, uid: "0x99", user_name: "Sam Rivera" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f2"
const DESIGN = "0c4a0000-0000-4000-8000-0000000000f3"
const at = (m: number) => new Date(Date.UTC(2026, 11, 7, 9, m)).toISOString()
const channel = (ch_uuid: string, ch_name: string) => ({ ch_uuid, ch_name, ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(0), ch_is_member: true, ch_is_admin: 1, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [] })
let n = 0
const id = () => `0c4a0000-0000-4000-8000-0000000004${String(++n).padStart(2, "0")}`
const post = (text: string, m: number) => ({ post_uuid: id(), post_text: `<p>${text}</p>`, post_by: MAYA, post_created_at: at(m), post_attachments: [], post_reactions: [], post_comment_count: 0, post_comments: [] })
const DM = { dm_grouping_id: [ME.user_uuid, JONAS.user_uuid].sort().join(" "), dm_unread: 1, dm_participants: [ME, JONAS], dm_notification_type: "all",
  dm_chats: [{ chat_uuid: id(), chat_from: JONAS, chat_to: ME, chat_created_at: at(30), chat_body_text: "Are you in today?", chat_attachments: [], chat_comment_count: 0 }] }
const OWN = "user/sam"
// MqttMessageType.Post and MqttActionType.Create (services/mqttService.ts).
const POST_MESSAGE = 0
const CREATE = 0
/** A request the stub answered: its path, method, read-ahead header, and the answer it fetched (as JSON). */
type Seen = { path: string; method: string; header?: string; got?: string }

// The reads that write (a "seen" mark) unless they carry the header.
const WRITES = /^\/(dm|groupChat)\/latestChat\//

/** The channel page's reads, with design's latest page as `design` says now; every request's path and header kept. */
function reads(design: { posts: object[] }, seen: Seen[]) {
  const keep = (answer: unknown) => (_url: URL, request: Request) => {
    const got = typeof answer === "function" ? answer() : answer
    seen.push({ path: new URL(request.url()).pathname, method: request.method(), header: request.headers()["x-read-ahead"], got: JSON.stringify(got) })
    return got
  }
  return {
    "/command/catalog": { msg: "ok", data: { commands: [] } },
    "/message/scheduled": { msg: "ok", data: [] },
    "/user/notificationStatus": { msg: "ok", data: {} },
    "/ai/voice-input": { msg: "ok", data: {} },
    "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
    "/ch/getFile": { msg: "ok", data: [] },
    "/ch/markSeen": { msg: "ok" },
    "/activity/seen": { msg: "ok" },
    "/user/botKinds": { msg: "ok", data: {} },
    "/ch/publishChannelTyping": { msg: "ok" },
    "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [channel(LAUNCH, "launch"), channel(DESIGN, "design")], user_dms: [DM] } },
    "/user/allUsers": { msg: "ok", users: [ME, MAYA, JONAS] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/${DESIGN}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: keep({ msg: "ok", channel_info: channel(LAUNCH, "launch") }),
    [`/po/latestPosts/${LAUNCH}`]: keep({ msg: "ok", data: { posts: [post("Staging is green.", 10)], has_more: false } }),
    [`/ch/channelBasicInfo/${DESIGN}`]: keep({ msg: "ok", channel_info: channel(DESIGN, "design") }),
    [`/po/latestPosts/${DESIGN}`]: keep(() => ({ msg: "ok", data: { posts: [...design.posts].reverse(), has_more: false } })),
    [`/user/profile/${JONAS.user_uuid}`]: keep({ msg: "ok", data: JONAS }),
    [`/dm/latestChat/${JONAS.user_uuid}`]: keep({ msg: "ok", data: { chats: DM.dm_chats, has_more: false } }),
    "/conversations/channel/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
  }
}

async function openLaunch(page: Page, design: { posts: object[] }, seen: Seen[], testInfo: Parameters<typeof stubBackend>[1]) {
  page.on("pageerror", (e) => console.log(`PAGEERROR ${e.message}`))
  await stubBackend(page, testInfo, { ...reads(design, seen), "/config/mqttConfig": mqttConfig([OWN]) })
  const { broker } = await brokerOn(page)
  await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText("Staging is green.")).toBeVisible({ timeout: 150_000 })
  await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(OWN)
  await tidy(page)
  return broker
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280, ${scheme}: nothing that marks a conversation seen is read ahead without the header`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 }, colorScheme: scheme })
    const page = await context.newPage()
    const seen: Seen[] = []
    await openLaunch(page, { posts: [post("Moodboard is up.", 5)] }, seen, testInfo)
    // At idle: the likeliest others are read (the DM with an unread message first, then design).
    await expect.poll(() => seen.filter((s) => s.path === `/po/latestPosts/${DESIGN}`).length, { timeout: 20_000 }).toBe(1)
    await expect.poll(() => seen.filter((s) => s.path === `/dm/latestChat/${JONAS.user_uuid}`).length, { timeout: 20_000 }).toBe(1)
    // The pointer resting on each row, never clicking.
    for (const href of [`/app/chat/${JONAS.user_uuid}`, `/app/channel/${DESIGN}`]) {
      await page.locator(`a[href="${href}"]`).first().hover()
      await page.waitForTimeout(300)
    }
    await page.mouse.move(900, 500)
    await page.waitForTimeout(500)
    const ahead = seen.filter((s) => s.path !== `/ch/channelBasicInfo/${LAUNCH}` && s.path !== `/po/latestPosts/${LAUNCH}`)
    expect(ahead.length).toBeGreaterThan(0)
    expect(ahead.filter((s) => WRITES.test(s.path) && s.header !== "1"), "a read that marks a conversation seen, asked ahead without the header").toEqual([])
    // Every read ahead says so, and each conversation's reads went once (held, not asked again on the pointer's rest).
    expect(ahead.every((s) => s.method === "GET" && s.header === "1")).toBe(true)
    expect(new Set(ahead.map((s) => s.path)).size).toBe(ahead.length)
    await context.close()
  })
}

test("at 1280: a message posted between the read ahead and the open shows on the open", async ({ browser }, testInfo) => {
  test.setTimeout(300_000)
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 } })
  const page = await context.newPage()
  const seen: Seen[] = []
  const design = { posts: [post("Moodboard is up.", 5)] }
  const broker = await openLaunch(page, design, seen, testInfo)
  await expect.poll(() => seen.filter((s) => s.path === `/po/latestPosts/${DESIGN}`).length, { timeout: 20_000 }).toBe(1)
  // Maya posts in design: the server has it, and the realtime layer says so.
  const later = { ...post("New logo, take a look.", 40), post_by: MAYA }
  design.posts = [...design.posts, later]
  const posted = seen.length
  broker.publish(OWN, {
    type: POST_MESSAGE,
    data: { type: CREATE, post_uuid: later.post_uuid, post_channel_uuid: DESIGN, post_html_text: later.post_text, user_uuid: MAYA.user_uuid, user_full_name: MAYA.user_name, post_created_at: later.post_created_at },
  })
  await page.waitForTimeout(500)
  await page.locator(`a[href="/app/channel/${DESIGN}"]`).first().click()
  await expect(page.getByText("New logo, take a look.").and(page.locator(":not([data-announcer])"))).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText("Moodboard is up.")).toBeVisible()
  // The page was asked again after the message (by the open, or by the press that reads ahead at once): the read
  // ahead before it was let go when the message came.
  // Judged by what the reads fetched, not by how many there were: the press's read and the open's own may be one read
  // or two, as the timing falls, and either way each read after the message fetched the page with it.
  const after = seen.slice(posted).filter((s) => s.path === `/po/latestPosts/${DESIGN}`)
  expect(after.length, "design's page read again after the message").toBeGreaterThan(0)
  expect(after.filter((s) => !s.got?.includes("New logo, take a look.")), "a read after the message that fetched the old page").toEqual([])
  expect(seen.slice(0, posted).filter((s) => s.path === `/po/latestPosts/${DESIGN}` && s.got?.includes("New logo, take a look.")), "a read before the message that had it").toEqual([])
  await context.close()
})

test("at 1280: a message posted while the live connection was down shows on the open", async ({ browser }, testInfo) => {
  test.setTimeout(300_000)
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 } })
  const page = await context.newPage()
  const seen: Seen[] = []
  const design = { posts: [post("Moodboard is up.", 5)] }
  const broker = await openLaunch(page, design, seen, testInfo)
  // Idle: design is read ahead (once the connection is live) and held. Fixed waits, not a wait on the open
  // channel's catch-up read: that read was not always asked within 30 s, on the old code and the new alike.
  await page.waitForTimeout(10_000)
  expect(seen.filter((s) => s.path === `/po/latestPosts/${DESIGN}`).length, "design read ahead before the drop").toBe(1)
  // The connection drops (a broker restart, a network blip) and Maya posts in design meanwhile: nobody is told.
  expect(broker.drop()).toBeGreaterThan(0)
  const later = { ...post("New logo, take a look.", 40), post_by: MAYA }
  design.posts = [...design.posts, later]
  const posted = seen.length
  // The app connects again: the open channel reads what came while it was down (RealtimeEngine onSubscribed), and what
  // was read ahead before then is let go, so design's open asks the server.
  await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(OWN)
  await page.waitForTimeout(1_000)
  await page.locator(`a[href="/app/channel/${DESIGN}"]`).first().click()
  await expect(page.getByText("New logo, take a look.").and(page.locator(":not([data-announcer])")), "the message posted while the connection was down").toBeVisible({ timeout: 15_000 })
  await expect(page.getByText("Moodboard is up.")).toBeVisible()
  const after = seen.slice(posted).filter((s) => s.path === `/po/latestPosts/${DESIGN}`)
  expect(after.length, "design's page read again after the gap").toBeGreaterThan(0)
  expect(after.filter((s) => !s.got?.includes("New logo, take a look.")), "a read after the gap that fetched the old page").toEqual([])
  await context.close()
})
