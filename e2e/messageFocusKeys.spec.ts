import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"
import { reviewShot, SAM, stubBackend, tidy, untilStill } from "./stubbedApp"
import { COLD_WAIT_MS, firstMenuRows, holdChunk, holdOpenMenu, markPress, menuWaited, watchFirstMenu } from "./coldChunks"

// Message focus and keys (slack-11 H4), as Slack's: the message list is one
// Tab stop, Up/Down/Home/End move between messages, Enter opens the focused
// message's More menu, and the letters act on it through its own controls,
// only where its menu lets the person act: E edits your own message and does
// nothing on someone else's, U marks it unread (the menu's one path). Up in an
// empty composer edits your last message. A touch phone hears no key; its
// long-press sheet draws the same rows. With SHOTS_DIR=<dir> the focused
// message is saved at 1280, light and dark.

// holdChunk answers every script itself (route.fetch, then fulfil), and the
// app fetches some ahead whenever it is idle (Firebase, the profile's
// settings): one still on its way as a test ended met a closed page, which
// Playwright counts against the test (6 Dec 2026: the cold Enter test at 1280
// light, 2 runs of 3, once the list opened faster). Its routes go first,
// errors and all.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }))

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f3"
const at = (h: number, m: number) => new Date(Date.UTC(2026, 9, 23, h, m)).toISOString()
const uuid = (n: number) => `0c4a0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const post = (n: number, by: object, text: string, m: number) => ({
  post_uuid: uuid(n), post_text: `<p>${text}</p>`, post_by: by, post_created_at: at(10, m),
  post_attachments: [], post_reactions: [], post_comment_count: 0, post_comments: [],
})
const MINE = post(90, SAM, "Banner copy is ready.", 40)
const THEIRS = post(91, MAYA, "Launch moved to 10:30.", 50)
const POSTS = [MINE, THEIRS]
/** A long conversation: 38 older notes, then the two above, so the list scrolls. */
const MANY = [...Array.from({ length: 38 }, (_, i) => post(100 + i, i % 2 ? MAYA : SAM, `Note ${i + 1} on the launch plan.`, i - 60)), ...POSTS]
const channel = {
  ch_uuid: LAUNCH, ch_name: "launch", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: 0, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
}

async function stubbed(page: Page, testInfo: TestInfo, posts = POSTS) {
  const writes: string[] = []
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
    "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [channel] } },
    "/ch/userActiveChannelsWithLatestPost": { msg: "ok", channels_list: [{ ...channel, ch_latest_post: THEIRS }] },
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: channel },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts, has_more: false } },
    [`/po/oldPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/po/newPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [], has_more: false } },
    [`/conversations/channel/${LAUNCH}/unread`]: (_url: URL, request: Request) => {
      writes.push(`unread from ${(request.postDataJSON() as { from: string }).from}`)
      return { msg: "ok", data: { unread: 1, first_unread: THEIRS.post_uuid } }
    },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    "/dm/": { msg: "ok", data: [] },
  })
  return writes
}

const row = (page: Page, text: string) => page.locator("[data-message-row]").filter({ hasText: text }).first()
const focusedText = (page: Page) => page.evaluate(() => (document.activeElement?.matches("[data-message-row]") ? document.activeElement.textContent ?? "" : ""))
const editing = (page: Page, text: string) => row(page, text).locator('[contenteditable="true"]')

async function open(page: Page) {
  await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText(THEIRS.post_text.replace(/<\/?p>/g, ""))).toBeVisible({ timeout: 60_000 })
  await untilStill(page)
}

/** Focus is on a message, or on the list that holds them (its one Tab stop until the keys have come). */
const inList = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement
    return !!a && (a.matches("[data-message-row]") || (a.hasAttribute("tabindex") && !!a.querySelector("[data-message-row]")))
  })

/**
 * Tab from the top of the page until the list holds focus: the list is one stop. On a slow line its keys
 * come a moment after that stop, and hand focus to the newest message as they bind.
 */
async function tabIn(page: Page) {
  await page.locator("body").click({ position: { x: 1, y: 1 } })
  for (let i = 0; i < 60 && !(await inList(page)); i++) await page.keyboard.press("Tab")
  await expect.poll(() => focusedText(page), { timeout: 15_000, intervals: [50] }).toContain("Launch moved")
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: Tab into the list, move with the arrows, Enter opens More, E edits only your own, U marks unread`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    const writes = await stubbed(page, testInfo)
    await open(page)
    // The demo banner's Got it is a click: done before Tab, so it never takes focus from a message.
    await tidy(page)
    await tabIn(page)
    // The focused message draws its ring, 2px solid in both themes (CR-816 D1: outline-none left its style none).
    expect(await page.evaluate(() => { const s = getComputedStyle(document.activeElement ?? document.body); return `${s.outlineStyle} ${s.outlineWidth}` })).toBe("solid 2px")
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("ArrowDown")
    expect(await focusedText(page)).toContain("Launch moved")
    await page.keyboard.press("Home")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("End")
    expect(await focusedText(page)).toContain("Launch moved")
    if (process.env.SHOTS_DIR) await reviewShot(page, "h4-focused-message", scheme)
    // Enter: the focused message's own More menu; Esc closes it, and focus is back on the message, where the
    // arrows go on (slack-11 gap 2: it landed on the More button, where they stopped).
    await page.keyboard.press("Enter")
    await expect(page.getByRole("menu")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Launch moved")
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("ArrowDown")
    expect(await focusedText(page)).toContain("Launch moved")
    // E on Maya's message: the menu offers no Edit, so nothing opens.
    await row(page, "Launch moved").focus()
    await page.keyboard.press("e")
    await page.waitForTimeout(600)
    await expect(editing(page, "Launch moved")).toHaveCount(0)
    await expect(page.getByRole("menu")).toHaveCount(0)
    // U: the menu's Mark unread, from her message.
    await page.keyboard.press("u")
    await expect.poll(() => writes).toContain(`unread from ${THEIRS.post_uuid}`)
    // E on your own: its edit box. Only the current message takes focus (one Tab stop), so the arrow moves there.
    await row(page, "Launch moved").focus()
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("e")
    await expect(editing(page, "Banner copy")).toBeVisible()
    // The box takes the caret as it opens, and keeps it as the menu leaves: Escape is the box's.
    await expect(editing(page, "Banner copy")).toBeFocused()
    await page.keyboard.press("Escape")
    await expect(editing(page, "Banner copy")).toHaveCount(0)
  })
}

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}, cold: Enter on a message before the More menu's chunk is here opens it whole on its first frame`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo)
    // The open menu is a chunk of its own (MessageDesktopDropdown), which the rows fetch ahead at their first
    // quiet moment: held from before the page loads until after Enter, so Enter finds it not yet here.
    const held = await holdOpenMenu(page)
    await open(page)
    await watchFirstMenu(page)
    await tabIn(page)
    await markPress(page)
    await page.keyboard.press("Enter")
    held.release()
    const menu = page.getByRole("menu")
    await expect(menu).toBeVisible({ timeout: 15_000 })
    const rows = await menu.locator("[data-action]").count()
    expect(rows).toBeGreaterThan(0)
    expect(await firstMenuRows(page), "its first drawn frame holds every row").toBe(rows)
    expect(await menuWaited(page), "Enter found the menu's chunk still on its way: a cold open").toBeGreaterThan(COLD_WAIT_MS)
    if (process.env.SHOTS_DIR) await reviewShot(page, "h4-more-cold-1280", scheme)
  })
}

/** Where the conversation is scrolled (the rows' nearest scrolling parent), after scrolling it to `to` if given. */
const scrollTop = (page: Page, to?: number) =>
  page.evaluate((to) => {
    let el = document.querySelector<HTMLElement>("[data-message-row]")
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement
    if (!el) return -1
    if (to !== undefined) el.scrollTop = to
    return el.scrollTop
  }, to)

/** The messages whose toolbar shows (toolbars built ahead sit hidden). */
const shownBars = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("[data-message-toolbar]")]
      .filter((bar) => !bar.closest("[hidden]") && bar.offsetParent)
      .map((bar) => bar.closest("[data-message-row]")?.textContent ?? ""),
  )

for (const scheme of ["light", "dark"] as const) {
  test(`at 1280 ${scheme}: a click on an old message's words leaves the list where it is, and hands the keys to no other message`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo, MANY)
    await open(page)
    await tidy(page)
    // The keys are bound and the newest message is the list's Tab stop.
    await tabIn(page)
    expect(await scrollTop(page), "a long conversation scrolls").toBeGreaterThan(0)
    await scrollTop(page, 0)
    await untilStill(page)
    const words = page.getByText("Note 2 on the launch plan.")
    await expect(words).toBeInViewport()
    const before = await scrollTop(page)
    await words.click()
    await page.waitForTimeout(600)
    expect(Math.abs((await scrollTop(page)) - before), "the list stays where it was clicked").toBeLessThanOrEqual(2)
    const focused = await focusedText(page)
    expect(focused === "" || focused.includes("Note 2"), `focus is on the clicked message or on none, not on "${focused}"`).toBe(true)
    for (const bar of await shownBars(page)) expect(bar, "a toolbar shows only on the clicked message").toContain("Note 2")
    // A letter next acts on the clicked message or on none: never on the newest.
    await page.keyboard.press("r")
    await page.waitForTimeout(600)
    expect(Math.abs((await scrollTop(page)) - before)).toBeLessThanOrEqual(2)
    expect(await focusedText(page)).not.toContain("Launch moved")
    for (const bar of await shownBars(page)) expect(bar).toContain("Note 2")
  })

  test(`at 1280 ${scheme}, cold: Tab and Up while the message keys' chunk is on its way are handed on as it lands`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo)
    // The keys' own chunk (the one with the keys list's words) is held from before the page loads; the page's
    // first quiet moment asks for it, and Tab and Up come while it is on its way.
    const held = await holdChunk(page, "Previous or next message")
    await open(page)
    await tidy(page)
    await held.asked
    await page.locator("body").click({ position: { x: 1, y: 1 } })
    for (let i = 0; i < 60 && !(await inList(page)); i++) await page.keyboard.press("Tab")
    expect(await inList(page), "Tab reaches the list while the keys are on their way").toBe(true)
    expect(await focusedText(page), "no message has focus before the keys come").toBe("")
    await page.keyboard.press("ArrowUp")
    held.release()
    await expect.poll(() => focusedText(page), { timeout: 15_000, intervals: [50] }).toContain("Launch moved")
  })
}

/** Focus is anywhere in the conversation's list: a message, a control in one, the list or its scroller. */
const inListAtAll = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement
    if (!a || !a.closest("[data-conversation]")) return false
    return !!(a.closest("[data-message-row]") || a.hasAttribute("data-message-viewport") || a.querySelector("[data-message-row]"))
  })

// slack-11 gap 4: R, A and U on a focused message, a row each, as Slack's: each acts through the message's own
// control (the toolbar's Add a reaction and Save for later, the More menu's Mark unread), on Maya's message.
const picker = (page: Page) => page.locator("[data-radix-popper-content-wrapper]").filter({ has: page.locator("input") })
for (const [key, does] of [
  ["r", "R opens the message's own reaction picker, and Esc gives the message its focus back"],
  ["a", "A saves the message for later through its own Save"],
  ["u", "U marks the channel unread from the message, and its New line says so"],
] as const) {
  test(`at 1280 light: ${does}`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    const writes = await stubbed(page, testInfo)
    await page.route(/\/later\/save(\?|$)/, (route) => {
      const item = (route.request().postDataJSON() as { item_id: string }).item_id
      writes.push(`saved ${item}`)
      return route.fulfill({ json: { msg: "ok", data: { id: "0c4a0000-0000-4000-8000-0000000000a9", item_type: "post", item_id: item, link: "", title: "" } } })
    })
    await open(page)
    await tidy(page)
    await tabIn(page)
    await page.keyboard.press(key)
    if (key === "r") {
      await expect(picker(page)).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(picker(page)).toHaveCount(0)
      await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Launch moved")
    } else if (key === "a") {
      await expect.poll(() => writes).toContain(`saved ${THEIRS.post_uuid}`)
    } else {
      await expect.poll(() => writes).toContain(`unread from ${THEIRS.post_uuid}`)
      await expect(page.locator('[role="separator"][aria-label="New messages"]')).toBeVisible()
    }
    expect(writes.filter((w) => w.startsWith("saved") || w.startsWith("unread")), "only its own write").toHaveLength(key === "r" ? 0 : 1)
  })
}

/** Focus is in the open dialog, menu or picker (what a key there goes to). */
const inOver = (page: Page) => page.evaluate(() => !!document.activeElement?.closest("[role=dialog],[role=menu],[role=listbox],[data-radix-popper-content-wrapper]"))

for (const scheme of ["light", "dark"] as const) {
  // CODE-REVIEWER-837: Forward's dialog, opened from a message by F, could remember the menu's row as it opened
  // (its field took focus before the menu's close handed it back), gone by the time it closed: Esc left focus on
  // the page, 4 runs in 10 at the head and every run at BASE. A race, so run it with --repeat-each.
  test(`at 1280 ${scheme}: F opens Forward on the message, and Esc gives the message its focus back`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo)
    await open(page)
    await tidy(page)
    await tabIn(page)
    await page.keyboard.press("f")
    const dialog = page.getByRole("dialog", { name: "Forward this message" })
    await expect(dialog).toBeVisible()
    await expect.poll(() => inOver(page), { timeout: 10_000, intervals: [50] }).toBe(true)
    await page.keyboard.press("Escape")
    await expect(dialog).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Launch moved")
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page), "the arrows go on from there").toContain("Banner copy")
  })

  // The other ways a message opens something over the page still give it its focus back: R's picker, M's Remind me
  // (its side menu, then More: Esc closes one layer a press), Delete's ask inside More. The composer's Send later is
  // no message's: Esc there keeps the focus in the composer.
  test(`at 1280 ${scheme}: R's picker, Remind me's side menu and Delete's ask give the message its focus back; Send later keeps the composer's`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo)
    await open(page)
    await tidy(page)
    await tabIn(page)
    const menus = page.getByRole("menu")
    await page.keyboard.press("r")
    await expect(picker(page)).toBeVisible()
    await expect.poll(() => inOver(page), { timeout: 10_000, intervals: [50] }).toBe(true)
    await page.keyboard.press("Escape")
    await expect(picker(page)).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Launch moved")
    await page.keyboard.press("m")
    await expect(menus).toHaveCount(2)
    await expect.poll(() => inOver(page), { timeout: 10_000, intervals: [50] }).toBe(true)
    await page.keyboard.press("Escape")
    await expect(menus).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expect(menus).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Launch moved")
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("Delete")
    await expect(menus.getByRole("menuitem", { name: "Cancel" })).toBeVisible()
    await expect.poll(() => inOver(page), { timeout: 10_000, intervals: [50] }).toBe(true)
    await page.keyboard.press("Escape")
    await expect(menus).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Banner copy")
    // The composer's Send later, from the keys: its menu's Esc gives the focus back in the composer, never to a message.
    await page.locator('.ProseMirror[contenteditable="true"]').last().click()
    await page.keyboard.type("The launch note is attached.")
    const later = page.getByRole("button", { name: "Send later" })
    await later.focus()
    await page.keyboard.press("Enter")
    await expect(menus).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expect(menus).toHaveCount(0)
    const composerHasIt = () => page.evaluate(() => { const a = document.activeElement; return !!a && (a.getAttribute("aria-label") === "Send later" || !!a.closest(".ProseMirror")) })
    await expect.poll(composerHasIt, { timeout: 5_000, intervals: [50] }).toBe(true)
    // Past the frames a hand-back waits for: still the composer's.
    await page.waitForTimeout(400)
    expect(await composerHasIt(), "still in the composer").toBe(true)
  })
}

for (const scheme of ["light", "dark"] as const) {
  // slack-11 gap 3: the list's scroller was a Tab stop of its own, where the arrows did nothing. Shift+Tab from
  // the composer met it first, and so did Tab from the top once a message had been current (the walk's run
  // where Tab from the top woke no message: More had opened and closed, and the list itself was no longer the stop).
  test(`at 1280 ${scheme}: the list is one Tab stop: Tab from the top and Shift+Tab from the composer land on the current message, and Shift+Tab leaves`, async ({ page }, testInfo) => {
    test.setTimeout(240_000)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.emulateMedia({ colorScheme: scheme })
    await stubbed(page, testInfo)
    await open(page)
    await tidy(page)
    await tabIn(page)
    await page.keyboard.press("ArrowUp")
    expect(await focusedText(page)).toContain("Banner copy")
    await page.keyboard.press("Enter")
    await expect(page.getByRole("menu")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect.poll(() => focusedText(page), { timeout: 5_000, intervals: [50] }).toContain("Banner copy")

    // From the top: the first stop in the list is the current message.
    await page.locator("body").click({ position: { x: 1, y: 1 } })
    let presses = 0
    for (; presses < 80 && !(await inListAtAll(page)); presses++) await page.keyboard.press("Tab")
    expect(await inListAtAll(page), "Tab from the top reaches the list").toBe(true)
    expect(await focusedText(page), `the list's first stop (after ${presses} Tabs) is the current message`).toContain("Banner copy")
    await page.keyboard.press("ArrowDown")
    expect(await focusedText(page), "and the arrows act there").toContain("Launch moved")

    // From the composer, back: the first stop in the list is the current message.
    await page.locator('[data-conversation] [contenteditable="true"]').last().click()
    for (presses = 0; presses < 40 && !(await inListAtAll(page)); presses++) await page.keyboard.press("Shift+Tab")
    expect(await inListAtAll(page), "Shift+Tab from the composer reaches the list").toBe(true)
    expect(await focusedText(page), `the list's first stop back (after ${presses} Shift+Tabs) is the current message`).toContain("Launch moved")

    // Shift+Tab on the message leaves the list, never through the older messages' buttons.
    await page.keyboard.press("Shift+Tab")
    expect(await inListAtAll(page), "Shift+Tab from the message leaves the list").toBe(false)
    if (process.env.SHOTS_DIR) await reviewShot(page, "gap3-left-list", scheme)
  })
}

test("at 1280: Up in an empty composer edits your last message", async ({ page }, testInfo) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1280, height: 800 })
  await stubbed(page, testInfo)
  await open(page)
  const composer = page.locator('[data-conversation] [contenteditable="true"]').last()
  await composer.click()
  await page.keyboard.press("ArrowUp")
  await expect(editing(page, "Banner copy")).toBeVisible()
})

for (const scheme of ["light", "dark"] as const) {
  test(`at 390 with touch ${scheme}: no key fires, and the long-press sheet draws the same rows`, async ({ browser }, testInfo) => {
    test.setTimeout(240_000)
    const context = await browser.newContext({
      baseURL: String(testInfo.project.use.baseURL),
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      colorScheme: scheme,
    })
    const page = await context.newPage()
    await stubbed(page, testInfo)
    await open(page)
    const mine = row(page, "Banner copy")
    await mine.evaluate((el: HTMLElement) => {
      el.tabIndex = 0
      el.focus()
    })
    await page.keyboard.press("e")
    await page.waitForTimeout(600)
    await expect(editing(page, "Banner copy")).toHaveCount(0)
    // The finger's sheet: its rows are the registered ones.
    await page.waitForTimeout(1500)
    const b = (await mine.boundingBox())!
    await page.mouse.move(b.x + b.width / 2, b.y + Math.min(20, b.height / 2))
    await page.mouse.down()
    await page.waitForTimeout(900)
    await page.mouse.up()
    const sheet = page.locator("[data-message-sheet]")
    await expect(sheet).toBeVisible({ timeout: 10_000 })
    for (const id of ["thread", "react", "copy-text", "edit", "delete"]) await expect(sheet.locator(`[data-action="${id}"]`).first()).toBeVisible()
    await context.close()
  })
}
