import { expect, test, type Browser, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { brokerOn, mqttConfig, reviewShot, SAM, stubBackend, tidy, untilStill, withStatus } from "./stubbedApp"
import { LONG_PRESS_WITHIN_MS, holdUntil, sheetLayout } from "./sheetLayout"

// A person's own sidebar sections (slack-02 B1; Slack: "custom sections").
// From a heading's "..." a person makes a section, drags a channel onto it
// (or files it from the row's "...", the keyboard's way, or on a phone from a
// held row's "Move to section" sheet), folds it, and turns on the Unread
// section, which follows the sidebar live: a message arriving puts its
// channel there, reading it takes it out. The stubs keep the sections as the
// server does (POST /user/chatSections, /move, PATCH and DELETE on one) and
// send them back on the sidebar's one read, so a reload shows what was saved.
// With SHOTS_DIR=<dir> the sidebar at 1280 and the sheet at 390 are saved,
// light and dark.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const uuid = (n: number) => `0c5b0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const ACME = uuid(1)
const GENERAL = uuid(2)
const LAUNCH = uuid(3)
const OWN = `user/${SAM.user_uuid}`
const at = (h: number, m: number) => new Date(Date.UTC(2026, 11, 6, h, m)).toISOString()
const channel = (ch_uuid: string, ch_name: string, unread = 0) => ({
  ch_uuid, ch_name, ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: unread, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: 1, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
})

interface Section {
  chat_section_uuid: string
  chat_section_name: string
  chat_section_rule: string
  chat_section_only_here: boolean
  chat_section_collapsed: boolean
  chat_section_channels: { ch_uuid: string }[]
  chat_section_dms: { dm_grouping_id: string }[]
}

/** The app on stubs that keep the person's sections as the server would; answers what it was asked ("create Clients", "move channel <id> to Clients", ...). */
async function stubbed(page: Page, testInfo: TestInfo, { live = false } = {}) {
  const sections: Section[] = []
  const writes: string[] = []
  const unread = new Set<string>()
  const channels = () => [channel(ACME, "acme"), channel(GENERAL, "general"), channel(LAUNCH, "launch")].map((c) => ({ ...c, unread_post_count: unread.has(c.ch_uuid) ? 1 : 0 }))
  const nameOf = (id: unknown) => sections.find((s) => s.chat_section_uuid === id)?.chat_section_name || String(id)
  const sectionsAnswer = (url: URL, request: Request) => {
    const method = request.method()
    const body = (request.postDataJSON() ?? {}) as Record<string, unknown>
    const tail = url.pathname.split("/chatSections")[1] ?? ""
    if (method === "POST" && tail === "") {
      const made: Section = {
        chat_section_uuid: uuid(500 + sections.length), chat_section_name: String(body.name ?? ""), chat_section_rule: String(body.rule ?? ""),
        chat_section_only_here: false, chat_section_collapsed: false, chat_section_channels: [], chat_section_dms: [],
      }
      sections.push(made)
      writes.push(`create ${made.chat_section_name || made.chat_section_rule}`)
      return { msg: "ok", data: made }
    }
    if (method === "POST" && tail === "/move") {
      for (const s of sections) s.chat_section_channels = s.chat_section_channels.filter((c) => c.ch_uuid !== body.id)
      const into = sections.find((s) => s.chat_section_uuid === body.to && !s.chat_section_rule)
      if (into && body.kind === "channel") into.chat_section_channels.push({ ch_uuid: String(body.id) })
      writes.push(`move ${body.kind} ${body.id} to ${nameOf(body.to)}`)
      return { msg: "ok" }
    }
    const one = sections.find((s) => s.chat_section_uuid === tail.slice(1))
    // Another person's section, or one that is gone: the same 404, naming nothing.
    if (!one) return withStatus(404, { msg: "Not found" })
    if (method === "PATCH") {
      if (typeof body.collapsed === "boolean") one.chat_section_collapsed = body.collapsed
      if (typeof body.name === "string") one.chat_section_name = body.name
      writes.push(`patch ${one.chat_section_name} ${JSON.stringify(body)}`)
      return { msg: "ok" }
    }
    sections.splice(sections.indexOf(one), 1)
    writes.push(`delete ${one.chat_section_name}`)
    return { msg: "ok" }
  }
  // A channel's own page, enough to open it (opening it reads it).
  const channelPage = (id: string) => ({
    [`/ch/${id}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${id}`]: () => ({ msg: "ok", channel_info: channels().find((c) => c.ch_uuid === id) }),
    [`/po/latestPosts/${id}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/oldPosts/${id}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/newPosts/${id}`]: { msg: "ok", data: { posts: [], has_more: false } },
  })
  await stubBackend(page, testInfo, {
    "/command/catalog": { msg: "ok", data: { commands: [] } },
    "/message/scheduled": { msg: "ok", data: [] },
    "/user/notificationStatus": { msg: "ok", data: {} },
    "/ai/voice-input": { msg: "ok", data: {} },
    "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
    "/ch/getFile": { msg: "ok", data: [] },
    "/ch/markSeen": (url: URL, request: Request) => {
      const asked = url.pathname + url.search + (request.postData() ?? "")
      for (const c of channels()) if (asked.includes(c.ch_uuid)) unread.delete(c.ch_uuid)
      return { msg: "ok" }
    },
    "/activity/seen": { msg: "ok" },
    "/user/botKinds": { msg: "ok", data: {} },
    "/user/sidebarNav": () => ({ msg: "ok", data: { ...SAM, user_channels: channels(), chat_sections: structuredClone(sections) } }),
    "/user/chatSections": sectionsAnswer,
    "/ch/userActiveChannelsWithLatestPost": () => ({ msg: "ok", channels_list: channels() }),
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    "/dm/": { msg: "ok", data: [] },
    ...channelPage(GENERAL),
    ...(live ? { "/config/mqttConfig": mqttConfig([OWN]) } : {}),
  })
  return { writes, unread, sections }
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

async function computer(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 1280, height: 860 } })
  return { context, page: await context.newPage() }
}

async function phone(browser: Browser, testInfo: TestInfo) {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  return { context, page: await context.newPage() }
}

const section = (page: Page, title: string) => page.locator(`section[data-section="${title}"]:visible`).first()
const row = (where: Locator, id: string) => where.locator(`a[href$="/channel/${id}"]`)
const heading = (where: Locator) => where.locator("button.shell-sect-btn").first()

/** Makes a section from the Channels heading's "...": New section…, its name, Create. */
async function makeSection(page: Page, name: string) {
  await section(page, "Channels").hover()
  await page.getByRole("button", { name: "Channels options" }).click()
  await page.getByRole("menuitem", { name: "New section…" }).click()
  const dialog = page.getByRole("dialog").filter({ has: page.getByLabel("Section name") })
  await dialog.getByLabel("Section name").fill(name)
  await dialog.getByLabel("Section name").press("Enter")
  await expect(section(page, name)).toBeVisible()
}

test("at 1280: a section made, a channel dragged in, both kept over a reload; its fold kept too; the row's \"...\" files one by keyboard", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await computer(browser, testInfo)
  const { writes } = await stubbed(page, testInfo)
  // The channel list: a quiet page beside the sidebar (Home's hub keeps moving, so no shot settles there).
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(row(section(page, "Channels"), ACME)).toBeVisible({ timeout: 60_000 })

  await makeSection(page, "Clients")
  await expect.poll(() => writes).toContain("create Clients")

  // A channel dragged onto the section is filed there, and leaves Channels.
  await row(section(page, "Channels"), ACME).dragTo(heading(section(page, "Clients")))
  await expect(row(section(page, "Clients"), ACME)).toBeVisible()
  await expect(row(section(page, "Channels"), ACME)).toHaveCount(0)
  await expect.poll(() => writes).toContain(`move channel ${ACME} to Clients`)
  await shoot(page, "chat-sections-1280")

  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(row(section(page, "Clients"), ACME)).toBeVisible({ timeout: 60_000 })
  await expect(row(section(page, "Channels"), ACME)).toHaveCount(0)

  // Folded on its node: the fold is saved, and a reload keeps it folded.
  await heading(section(page, "Clients")).click()
  await expect(heading(section(page, "Clients"))).toHaveAttribute("aria-expanded", "false")
  await expect(row(section(page, "Clients"), ACME)).toHaveCount(0)
  await expect.poll(() => writes.some((w) => w.startsWith("patch Clients") && w.includes('"collapsed":true'))).toBe(true)
  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(heading(section(page, "Clients"))).toHaveAttribute("aria-expanded", "false", { timeout: 60_000 })
  await heading(section(page, "Clients")).click()
  await expect(row(section(page, "Clients"), ACME)).toBeVisible()

  // The keyboard's way: the row's "..." (Enter), arrows to the section, Enter.
  const more = page.getByRole("button", { name: "More for launch" })
  await more.focus()
  await page.keyboard.press("Enter")
  // The menu is named by its button (Radix labels it by the trigger).
  const menu = page.getByRole("menu", { name: "More for launch" })
  await expect(menu).toBeVisible()
  const clients = menu.getByRole("menuitemcheckbox", { name: "Clients" })
  for (let i = 0; i < 4 && !(await clients.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("ArrowDown")
  await expect(clients).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(row(section(page, "Clients"), LAUNCH)).toBeVisible()
  await expect.poll(() => writes).toContain(`move channel ${LAUNCH} to Clients`)
  await context.close()
})

// The sections' code is a lazy chunk the sidebar asks for with its own read
// (main's size ruling, 6 Dec 2026). A person with sections sees the loading
// rows until both are in: from its first paint on, the sidebar is the one it
// stays, never the plain lists that then jump. The chunk is held back here so
// the read answers first. Every frame from the first records each conversation
// section's rows and where they sit in the sidebar's scroller.
test("at 1280: a person with sections sees their sidebar laid out from its first paint, its code held back", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await computer(browser, testInfo)
  const { sections } = await stubbed(page, testInfo)
  sections.push({
    chat_section_uuid: uuid(400), chat_section_name: "Clients", chat_section_rule: "", chat_section_only_here: false, chat_section_collapsed: false,
    chat_section_channels: [{ ch_uuid: ACME }], chat_section_dms: [],
  })
  let held = 0
  await page.route(/\/_next\/static\/chunks\/[^/]+\.js$/, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    // The sections' chunk names its exports; core only reads them (m.laySidebar, unquoted).
    if (body.includes('"laySidebar"')) {
      held++
      await new Promise((r) => setTimeout(r, 1500))
    }
    await route.fulfill({ response, body })
  })
  await page.addInitScript(() => {
    const frames: string[] = []
    ;(window as unknown as { __sidebarFrames: string[] }).__sidebarFrames = frames
    const until = performance.now() + 60_000
    const tick = () => {
      const scroller = document.querySelector("aside .shell-scroll")
      const top = scroller?.getBoundingClientRect().top ?? 0
      const drawn: string[] = []
      for (const s of document.querySelectorAll<HTMLElement>("aside .shell-scroll section[data-section]")) {
        if (!s.offsetParent) continue
        const name = s.dataset.section ?? ""
        if (name === "Docs" || name === "Recent boards") continue
        drawn.push(`${name}@${Math.round(s.getBoundingClientRect().top - top)}`)
        for (const a of s.querySelectorAll<HTMLAnchorElement>("a[href]")) drawn.push(`  ${a.getAttribute("href")}@${Math.round(a.getBoundingClientRect().top - top)}`)
      }
      const frame = drawn.join("\n")
      if (drawn.length && frames[frames.length - 1] !== frame) frames.push(frame)
      if (performance.now() < until) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(row(section(page, "Clients"), ACME)).toBeVisible({ timeout: 60_000 })
  await untilStill(page)
  await page.waitForTimeout(500)
  const frames = await page.evaluate(() => (window as unknown as { __sidebarFrames: string[] }).__sidebarFrames)
  expect(held, "the sections' chunk was held back").toBeGreaterThan(0)
  expect(frames.length, "the sidebar was drawn").toBeGreaterThan(0)
  expect(frames[0], "the first painted sidebar already has the section, with its channel").toContain("Clients@")
  // One sidebar from the first paint to the end: never the plain lists first.
  expect(frames, frames.join("\n----\n")).toEqual([frames[frames.length - 1]])
  await context.close()
})

test("at 1280: the Unread section takes a channel when a message arrives and lets it go once it's read", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await computer(browser, testInfo)
  const { writes, unread } = await stubbed(page, testInfo, { live: true })
  const { broker } = await brokerOn(page)
  // The channel list: a quiet page beside the sidebar (Home's hub keeps moving, so no shot settles there).
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(row(section(page, "Channels"), GENERAL)).toBeVisible({ timeout: 60_000 })
  await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(OWN)

  // Turned on from a heading's "...": Show sections > Unread.
  await section(page, "Channels").hover()
  await page.getByRole("button", { name: "Channels options" }).click()
  await page.getByRole("menuitemcheckbox", { name: "Unread" }).click()
  await expect(section(page, "Unread")).toBeVisible()
  await expect.poll(() => writes).toContain("create unread")
  await expect(row(section(page, "Unread"), GENERAL)).toHaveCount(0)

  // Maya writes in #general: the row goes bold and the Unread section lists it
  // (and the server counts it, so a sidebar read meanwhile says so too).
  unread.add(GENERAL)
  expect(
    broker.publish(OWN, {
      type: 0,
      data: {
        type: 0, post_uuid: uuid(900), post_channel_uuid: GENERAL, post_html_text: "<p>Standup moved to 10:15.</p>", post_text: "Standup moved to 10:15.",
        post_created_at: new Date().toISOString(), user_uuid: MAYA.user_uuid, user_full_name: MAYA.user_full_name, post_attachments: [],
      },
    }),
    "the app is live on its own topic",
  ).toBe(1)
  await expect(row(section(page, "Unread"), GENERAL)).toBeVisible({ timeout: 15_000 })
  await expect(row(section(page, "Unread"), GENERAL)).toHaveAttribute("data-unread", "true")
  await shoot(page, "chat-sections-unread-1280")

  // Read: opening it takes it out of Unread (it stays in Channels).
  await row(section(page, "Unread"), GENERAL).click()
  await expect(page).toHaveURL(new RegExp(`/channel/${GENERAL}`))
  await expect(row(section(page, "Unread"), GENERAL)).toHaveCount(0, { timeout: 15_000 })
  await expect(row(section(page, "Channels"), GENERAL)).toBeVisible()
  await context.close()
})

test("at 1280: a right click on a conversation list's row keeps the browser's own menu; Move to section stays the row's \"...\"", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await computer(browser, testInfo)
  const { sections } = await stubbed(page, testInfo)
  sections.push({
    chat_section_uuid: uuid(410), chat_section_name: "Clients", chat_section_rule: "", chat_section_only_here: false, chat_section_collapsed: false,
    chat_section_channels: [], chat_section_dms: [],
  })
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  // The page's channel list (not the sidebar), its rows held by the sections'
  // chunk (its HeldRows' mark in the list's frame) as on a phone.
  const listRow = page.locator(`main a[href$="/channel/${GENERAL}"]`).first()
  await expect(listRow).toBeVisible({ timeout: 60_000 })
  await expect(page.locator(":has(> [data-held-rows])").filter({ has: page.locator(`a[href$="/channel/${GENERAL}"]`) }).first()).toBeAttached({ timeout: 60_000 })
  await untilStill(page)

  // What the page made of the right click, seen at the document once every handler under it ran.
  await page.evaluate(() => document.addEventListener("contextmenu", (e) => void ((window as unknown as { rightClick?: boolean }).rightClick = e.defaultPrevented)))
  await listRow.click({ button: "right" })
  // A mouse keeps "Open link in new tab" and "Copy link address": the page takes nothing.
  await expect.poll(() => page.evaluate(() => (window as unknown as { rightClick?: boolean }).rightClick)).toBe(false)
  await expect(page.getByRole("dialog").filter({ hasText: "Move to section" })).toHaveCount(0)
  await expect(page).toHaveURL(/\/app\/channel(\?|$)/)
  await context.close()
})

test("at 390 with touch: a held channel row opens the Move to section sheet, its actions in a pinned footer, and files the channel", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await phone(browser, testInfo)
  const { writes, sections } = await stubbed(page, testInfo)
  sections.push({
    chat_section_uuid: uuid(400), chat_section_name: "Clients", chat_section_rule: "", chat_section_only_here: false, chat_section_collapsed: false,
    chat_section_channels: [], chat_section_dms: [],
  })
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  const listRow = page.locator(`a[href$="/channel/${ACME}"]:visible`).first()
  await expect(listRow).toBeVisible({ timeout: 60_000 })
  // The list's rows hold once the sections' chunk is in (its HeldRows' mark in
  // the list's frame); a finger held before that is a tap, and opens the channel.
  await expect(page.locator(":has(> [data-held-rows])").filter({ has: listRow }).first()).toBeAttached({ timeout: 60_000 })
  await untilStill(page)

  const sheet = page.getByRole("dialog").filter({ hasText: "Move to section" }).first()
  await holdUntil(page, listRow.getByText("acme").first(), sheet, { within: LONG_PRESS_WITHIN_MS })
  await untilStill(page)
  // A phone's overlay is a sheet (core's dialog, laid on the screen's foot:
  // app/phone.css C5d) with its actions pinned below the list (Cancel, New section).
  await expect(sheet).toHaveAttribute("data-v3-sheet", "")
  await expect(sheet.locator("[data-overlay-footer]").getByRole("button", { name: "New section" })).toBeVisible()
  const box = await sheet.boundingBox()
  expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) - 844), "the sheet stands on the screen's foot").toBeLessThanOrEqual(1)
  const layout = await sheetLayout(sheet)
  expect(layout.sideways, "nothing runs past the sheet's sides").toEqual([])
  expect(layout.clipped).toEqual([])
  await expect(sheet.getByRole("radio", { name: "Channels" })).toHaveAttribute("aria-checked", "true")
  await shoot(page, "chat-sections-move-390")

  await sheet.getByRole("radio", { name: "Clients" }).click()
  await expect.poll(() => writes).toContain(`move channel ${ACME} to Clients`)
  await expect(sheet).toBeHidden()
  // The hold opened no channel: its own click was swallowed.
  await expect(page).toHaveURL(/\/app\/channel(\?|$)/)
  await context.close()
})

// UX review A20: a section's Delete section took it away at one tap. It asks first, saying where its conversations
// go and that only the person's own sidebar changes (sections are their own); Cancel keeps it, and the delete is
// sent only on yes.
test("at 1280: Delete section asks first, and the section goes only on yes", async ({ browser }, testInfo) => {
  test.setTimeout(240_000)
  const { context, page } = await computer(browser, testInfo)
  const { writes, sections } = await stubbed(page, testInfo)
  sections.push({
    chat_section_uuid: uuid(400), chat_section_name: "Clients", chat_section_rule: "", chat_section_only_here: false, chat_section_collapsed: false,
    chat_section_channels: [{ ch_uuid: ACME }], chat_section_dms: [],
  })
  await page.goto("/app/channel", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(row(section(page, "Clients"), ACME)).toBeVisible({ timeout: 60_000 })
  const deleteIt = async () => {
    await section(page, "Clients").hover()
    await page.getByRole("button", { name: "Clients options" }).click()
    await page.getByRole("menuitem", { name: "Delete section" }).click()
  }
  await deleteIt()
  const ask = page.getByRole("alertdialog", { name: "Delete the section “Clients”?" })
  await expect(ask).toBeVisible()
  await expect(ask).toContainText("Its conversations go back to Channels and Direct messages. Only your sidebar changes.")
  await shoot(page, "chat-sections-delete-ask-1280")
  await ask.getByRole("button", { name: "Cancel" }).click()
  await expect(ask).toHaveCount(0)
  await expect(row(section(page, "Clients"), ACME)).toBeVisible()
  expect(writes.filter((w) => w.startsWith("delete"))).toEqual([])

  await deleteIt()
  await ask.getByRole("button", { name: "Delete section" }).click()
  await expect.poll(() => writes).toContain("delete Clients")
  await expect(section(page, "Clients")).toHaveCount(0)
  await expect(row(section(page, "Channels"), ACME)).toBeVisible()
  await context.close()
})
