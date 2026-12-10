import { expect, test, type Page } from "@playwright/test"

import { pageArrived } from "./arrived"
import { LAUNCH, POST, VIEWS, channel, openChannel } from "./channelPage"
import { SAM } from "./stubbedApp"

// slack-11 H3: the app's keys are one table (lib/keys/chatKeys), bound by the
// shell's one listener on a computer and listed by the shortcuts dialog. At
// 1280 with a mouse every row's key reaches what it names; at 390 with touch
// none fires. Off a Mac, Mod is Ctrl. Playwright's presses go to the page,
// never to the browser's own shortcuts, so a chord a browser keeps would pass
// here: lib/keys/chatKeys.test.tsx holds the table to none of them.

const DESIGN = "0c4a0000-0000-4000-8000-0000000000f6"
const design = { ...channel, ch_uuid: DESIGN, ch_name: "design", unread_post_count: 2 }
// A second unread conversation, after launch by name (the sidebar sorts by name): design, launch, ops.
const OPS = "0c4a0000-0000-4000-8000-0000000000f7"
const ops = { ...channel, ch_uuid: OPS, ch_name: "ops", unread_post_count: 1 }
const ROOT = "0c4a0000-0000-4000-8000-0000000000a1"
const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const thread = {
  root: ROOT, conversation: { kind: "channel", id: LAUNCH }, place: { name: "launch" },
  message: { html: "<p>Rollback plan for Friday's release</p>", by: SAM, created_at: ago(180) },
  replies: 2, new: 1, latest: [], last_reply_at: ago(4), unread: true, follow: "on",
}
// An unread notice, so the Inbox's All tab has a row for Mark all read (as inboxMentionNotices answers one).
const TASK = "0c4a0000-0000-4000-8000-0000000000c1"
const notice = {
  activity_type: "NOTICE", time: ago(30), priority: "normal", actor_kind: "person", unread: true,
  notice: {
    id: "0c4a0000-0000-4000-8000-0000000000b1", kind: "task.commented", resource_kind: "task", resource_uuid: TASK, title: "Launch checklist",
    data: { comment_uuid: "0c4a0000-0000-4000-8000-0000000000b2" }, can_open: true, reason: "participant",
    actor: { user_uuid: "0c4a0000-0000-4000-8000-0000000000e1", user_name: "Akash", user_full_name: "Akash" }, created_at: ago(30),
  },
}

const answers = () => ({
  "/user/sidebarNav": { msg: "ok", data: { ...SAM, user_channels: [channel, design, ops] } },
  [`/conversations/channel/${LAUNCH}/unread`]: { msg: "ok", data: { unread: 1, first_unread: POST.post_uuid } },
  "/activity/unified": { msg: "ok", data: { activities: [notice], has_more: false } },
  "/chat-threads/unread": { msg: "ok", data: { unread: 1 } },
  "/chat-threads": { msg: "ok", data: { threads: [thread], unread: 1 } },
})

const path = (page: Page) => new URL(page.url()).pathname + new URL(page.url()).search
/** Where a Go-to key landed: the URL's pathname, with only the query keys `to` names, so a page's own ?tab= default never counts. */
const landed = (page: Page, to: string) => {
  const u = new URL(page.url())
  const keys = [...new URL(to, u).searchParams.keys()]
  return u.pathname + (keys.length ? `?${keys.map((k) => `${k}=${u.searchParams.get(k) ?? ""}`).join("&")}` : "")
}
/** The page's part that holds the focus: the sidebar, the view (split view's page pane) or the right panel. */
const region = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement
    const parts = { sidebar: 'aside[aria-label="Sidebar"]', main: '[data-split-view="-1"]', panel: "[data-right-panel-sheet]" }
    return (Object.keys(parts) as (keyof typeof parts)[]).find((k) => at?.closest(parts[k])) ?? null
  })
const SHOTS = process.env.SHOTS_DIR
/** Nothing typed into: a page that puts the focus in its field (Search) would take the next chord as typing. */
const idle = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

for (const scheme of ["light", "dark"] as const) {
  test(`1280, ${scheme}: every key in the table reaches what it names, and the list shows the table`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    const page = await openChannel(browser, testInfo, VIEWS[0], scheme, answers)
    const seen: string[] = []
    page.on("request", (r) => r.method() === "POST" && /markSeen/.test(r.url()) && seen.push(r.url()))
    const launchRow = page.locator(`aside[aria-label="Sidebar"] a.shell-row[href="/app/channel/${LAUNCH}"]`)
    await expect(launchRow).toBeVisible()
    const message = page.locator("[data-message-row]").filter({ hasText: "Staging is green." })

    // ? lists the table, Conversation's rows among them.
    await page.locator("body").click({ position: { x: 640, y: 400 } })
    await page.keyboard.press("?")
    const list = page.getByRole("dialog")
    await expect(list.getByRole("heading", { name: "Conversation" })).toBeVisible()
    for (const does of ["Conversation details", "Mark this conversation read", "React to the last message", "Next unread conversation", "Toggle the sidebar",
      "New message", "Search in this conversation", "Upload a file", "Start or join a huddle"])
      await expect(list.getByText(does, { exact: true })).toBeVisible()
    // Slack's keys a browser keeps for itself are said so, beside the keys that do it here (slack-11 gap 4). The
    // dialog draws each key and word as its own piece (its text runs them together; a reader hears them apart).
    for (const does of ["New message", "Threads", "Search or ask"])
      await expect(list.locator("[data-shortcut-row]").filter({ has: page.getByText(does, { exact: true }) })).toContainText(/kept\s*by\s*the\s*browser/)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-list-1280-${scheme}.png` })
    await page.keyboard.press("Escape")
    await expect(list).toHaveCount(0)

    // Ctrl+Shift+I: the channel's Details, as its name opens them.
    await message.click()
    await page.keyboard.press("Control+Shift+I")
    await expect(page.getByRole("button", { name: "Close details" })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("button", { name: "Close details" })).toHaveCount(0)

    // Ctrl+Shift+\: the newest message's own Add reaction.
    await page.keyboard.press("Control+Shift+Backslash")
    await expect(page.locator("[data-radix-popper-content-wrapper]").filter({ has: page.locator("input") })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.locator("[data-radix-popper-content-wrapper]").filter({ has: page.locator("input") })).toHaveCount(0)

    // Esc: a conversation marked unread is read again, once nothing open takes the press.
    await message.hover()
    await message.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Mark unread" }).click()
    await expect(launchRow).toHaveAttribute("data-unread", "true")
    const before = seen.length
    await expect.poll(async () => {
      await page.keyboard.press("Escape")
      return launchRow.getAttribute("data-unread")
    }, { timeout: 20_000 }).toBeNull()
    expect(seen.length).toBeGreaterThan(before)

    // Ctrl+.: the right panel closes, and opens again on what it showed.
    await message.hover()
    await message.getByRole("button", { name: "Reply in thread" }).click()
    const panel = page.locator("[data-right-panel-sheet]")
    await expect(panel).toBeVisible()
    await page.locator('[data-split-view="-1"]').focus()
    await page.keyboard.press("Control+Period")
    await expect(panel).toHaveCount(0)
    await page.keyboard.press("Control+Period")
    await expect(panel).toBeVisible()

    // F6 and Shift+F6 walk the page's parts.
    await page.locator('[data-split-view="-1"]').focus()
    await page.keyboard.press("F6")
    await expect.poll(() => region(page)).toBe("panel")
    await page.keyboard.press("F6")
    await expect.poll(() => region(page)).toBe("sidebar")
    await page.keyboard.press("Shift+F6")
    await expect.poll(() => region(page)).toBe("panel")
    await page.keyboard.press("Control+Period")
    await expect(panel).toHaveCount(0)

    // Ctrl+\: the sidebar folds and comes back.
    // Folded, the sidebar is gone: measured without waiting for it to come back.
    const width = () => page.locator('aside[aria-label="Sidebar"]').evaluateAll((els) => els[0]?.getBoundingClientRect().width ?? 0)
    const open = await width()
    await page.keyboard.press("Control+Backslash")
    await expect.poll(width).not.toBe(open)
    await page.keyboard.press("Control+Backslash")
    await expect.poll(width).toBe(open)

    // Ctrl+Shift+Y: set your status.
    await page.keyboard.press("Control+Shift+Y")
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toHaveCount(0)

    // From launch, Alt+Shift+Down: the next unread conversation (ops); Alt+Up: the one before;
    // Alt+Shift+Up: the unread one before (design); Alt+Down: the one after.
    await page.locator('[data-split-view="-1"]').focus()
    await page.keyboard.press("Alt+Shift+ArrowDown")
    await expect.poll(() => path(page)).toBe(`/app/channel/${OPS}`)
    await page.keyboard.press("Alt+ArrowUp")
    await expect.poll(() => path(page)).toBe(`/app/channel/${LAUNCH}`)
    await page.keyboard.press("Alt+Shift+ArrowUp")
    await expect.poll(() => path(page)).toBe(`/app/channel/${DESIGN}`)
    await page.keyboard.press("Alt+ArrowDown")
    await expect.poll(() => path(page)).toBe(`/app/channel/${LAUNCH}`)

    // Go to: each place, every row starting somewhere else so its key must move the person.
    for (const [chord, to] of [
      ["Control+Shift+Digit2", "/app/chat"], ["Control+Shift+M", "/app/inbox"], ["Control+Shift+L", "/app/channel"], ["Control+Shift+E", "/app/team"],
      ["Control+Shift+Digit1", "/app/home"],
      ["Control+G", "/app/search"], ["Control+Shift+A", "/app/inbox?tab=all&unread=1"], ["G then F", "/app/inbox?tab=threads"],
    ] as const) {
      await idle(page)
      expect(landed(page, to), `${chord} starts elsewhere`).not.toBe(to)
      for (const key of chord.split(" then ")) await page.keyboard.press(chord.includes(" then ") ? key.toLowerCase() : key)
      await expect.poll(() => landed(page, to), { message: chord }).toBe(to)
      // The next chord only once this page is drawn and its mount effects ran: the channel list's and the Inbox's
      // write their tab into the address, and a chord's push made before that was discarded by it.
      await pageArrived(page, chord)
    }

    // Shift+Esc in the Inbox: mark all read, after a confirm.
    await expect(page.getByText("Rollback plan for Friday's release")).toBeVisible({ timeout: 60_000 })
    await idle(page)
    await page.keyboard.press("Shift+Escape")
    await expect(page.getByRole("alertdialog")).toContainText("Mark all read?")
    await expect(page.getByRole("alertdialog")).toContainText("Every thread you follow is marked read.")
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-readall-1280-${scheme}.png` })
    await page.keyboard.press("Escape")
    await expect(page.getByRole("alertdialog")).toHaveCount(0)

    // On an Inbox tab (All, unread only), Shift+Esc asks to mark everything in the Inbox read; Esc marks nothing.
    await idle(page)
    await page.keyboard.press("Control+Shift+A")
    await expect.poll(() => landed(page, "/app/inbox?tab=all&unread=1")).toBe("/app/inbox?tab=all&unread=1")
    await expect(page.getByRole("link", { name: /Akash commented on Launch checklist/ })).toBeVisible({ timeout: 60_000 })
    await idle(page)
    await page.keyboard.press("Shift+Escape")
    await expect(page.getByRole("alertdialog")).toContainText("Mark all read?")
    await expect(page.getByRole("alertdialog")).toContainText("Everything unread in your Inbox is marked read.")
    await page.keyboard.press("Escape")
    await expect(page.getByRole("alertdialog")).toHaveCount(0)
    // Still something to mark: the row is unread yet.
    await expect(page.getByRole("link", { name: /Akash commented on Launch checklist/ })).toBeVisible()
    await expect(page.locator("[data-mark-all]")).toHaveCount(1)
    await page.context().close()
  })

  test(`390 touch, ${scheme}: no key fires`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    const page = await openChannel(browser, testInfo, VIEWS[1], scheme, answers)
    const at = path(page)
    for (const chord of ["Control+Shift+K", "Control+Shift+Digit2", "Control+Shift+M", "Control+G", "Alt+ArrowDown", "Control+Shift+I", "Control+Shift+Y", "Control+Shift+H", "Control+Comma", "Control+Shift+S", "Control+Shift+D", "Control+BracketLeft"])
      await page.keyboard.press(chord)
    await page.waitForTimeout(1_500)
    expect(path(page)).toBe(at)
    await expect(page.getByRole("button", { name: "Close details" })).toHaveCount(0)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-390-${scheme}.png` })
    await page.context().close()
  })
}

// slack-11 gap 4: Slack's conversation keys, as its: from the composer too, each through the conversation's own
// control (none drawn, nothing happens), and Ctrl+Shift+K's New message, as Slack's web app has it.
test("1280, light: Ctrl+Shift+K writes a new message; Ctrl+O, Ctrl+F and Ctrl+Shift+H upload, search this conversation and start a huddle, from the composer too", async ({ browser }, testInfo) => {
  test.setTimeout(300_000)
  const calls = { "/config/client": { msg: "ok", data: { features: { calls: true } } } }
  const page = await openChannel(browser, testInfo, VIEWS[0], "light", () => ({ ...answers(), ...calls }))
  await expect(page.locator("[data-message-row]").filter({ hasText: "Staging is green." })).toBeVisible()
  await page.locator("body").click({ position: { x: 640, y: 400 } })
  await page.keyboard.press("Control+Shift+K")
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)

  // Ctrl+O in the composer: its own attach, which asks for files.
  const composer = page.locator('[data-conversation] [contenteditable="true"]').last()
  await composer.click()
  const chooser = page.waitForEvent("filechooser", { timeout: 15_000 })
  await page.keyboard.press("Control+O")
  await chooser

  // Ctrl+F in the composer: the header's Search in, the search page kept to this channel.
  await composer.click()
  await page.keyboard.press("Control+F")
  await expect.poll(() => landed(page, `/app/search?channel=${LAUNCH}`)).toBe(`/app/search?channel=${LAUNCH}`)
  await page.goBack()
  await expect(page.locator("[data-message-row]").filter({ hasText: "Staging is green." })).toBeVisible({ timeout: 60_000 })

  // Ctrl+Shift+H in the composer: the header's own Start a huddle, as a click on it.
  const huddle = page.getByRole("link", { name: "Start a huddle" })
  await expect(huddle).toBeVisible()
  await huddle.evaluate((a) => a.addEventListener("click", () => ((window as unknown as { huddled?: boolean }).huddled = true), { once: true }))
  await composer.click()
  await page.keyboard.press("Control+Shift+H")
  await expect.poll(() => page.evaluate(() => (window as unknown as { huddled?: boolean }).huddled ?? false)).toBe(true)
  await page.context().close()
})

// slack-11 (ROWMEASURE-WZ40P, 7 Dec): the rest of Slack's published keys. Ctrl+, opens your preferences; Shift+Esc
// outside the Inbox reads every channel and DM of yours with something unread, after the confirm, each through its
// own seen write; the message box links the chosen text (Ctrl+Shift+U), applies its Markdown (Ctrl+Shift+F) and
// makes a code block on Slack's snippet key (Ctrl+Shift+Enter). The list names each, and says where it isn't Slack's.
for (const scheme of ["light", "dark"] as const) {
  test(`1280, ${scheme}: Ctrl+, opens preferences, Shift+Esc reads every conversation, and the composer takes Slack's format keys`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    const page = await openChannel(browser, testInfo, VIEWS[0], scheme, answers)
    const seen: string[] = []
    page.on("request", (r) => {
      const m = /\/ch\/markSeen\/([^/?]+)/.exec(new URL(r.url()).pathname)
      if (r.method() === "POST" && m && m[1] !== LAUNCH) seen.push(m[1])
    })
    await expect(page.locator("[data-message-row]").filter({ hasText: "Staging is green." })).toBeVisible()
    const unreadRows = page.locator('aside[aria-label="Sidebar"] a.shell-row[data-unread]')
    await expect(unreadRows).toHaveCount(2)

    // The list: the new rows, and the words under the ones that aren't Slack's.
    await idle(page)
    await page.keyboard.press("?")
    const list = page.getByRole("dialog")
    // A row by its words (its id is "<group>:<words>"): a row's note is under its words, in the same cell.
    const row = (does: string) => list.locator(`[data-shortcut-row$=":${does}"]`)
    await expect(row("Preferences")).toBeVisible()
    await expect(row("Mark all read")).toContainText("elsewhere every channel and direct message")
    await expect(row("Link the selected text")).toContainText("Ctrl/⌘ + U underlines")
    await expect(row("Apply Markdown formatting")).toBeVisible()
    await expect(row("Code block")).toContainText("OneCamp has no snippets")
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-slackrest-list-1280-${scheme}.png` })
    await page.keyboard.press("Escape")
    await expect(list).toHaveCount(0)

    // Shift+Esc on a channel: asks, and Esc marks nothing.
    await idle(page)
    await page.keyboard.press("Shift+Escape")
    const ask = page.getByRole("alertdialog")
    await expect(ask).toContainText("Every channel and direct message with something unread is marked read.")
    await page.keyboard.press("Escape")
    await expect(ask).toHaveCount(0)
    expect(seen).toEqual([])
    // Again, and confirmed: both unread channels are read, there and on the server.
    await idle(page)
    await page.keyboard.press("Shift+Escape")
    await ask.getByRole("button", { name: "Mark all read" }).click()
    await expect.poll(() => [...seen].sort()).toEqual([DESIGN, OPS].sort())
    await expect(unreadRows).toHaveCount(0)

    // The composer: Markdown applied, a code block on Slack's snippet key, and the link form on the chosen text.
    const composer = page.locator('[data-conversation] [contenteditable="true"]').last()
    await composer.click()
    await page.keyboard.insertText("ship **it** now")
    await page.keyboard.press("Control+Shift+F")
    await expect(composer.locator("strong")).toHaveText("it")
    await page.keyboard.press("Control+A")
    await page.keyboard.press("Control+Shift+U")
    const form = page.locator("[data-link-bar]")
    await expect(form.getByLabel("Link")).toBeVisible()
    await expect(form.getByLabel("Text")).toHaveValue("ship it now")
    await expect(composer.locator("u")).toHaveCount(0)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-slackrest-link-1280-${scheme}.png` })
    await page.keyboard.press("Escape")
    await composer.click()
    await page.keyboard.press("Control+A")
    await page.keyboard.press("Delete")
    await page.keyboard.press("Control+Shift+Enter")
    await expect(composer.locator("pre")).toHaveCount(1)

    // Ctrl+, from the composer: your own settings.
    await page.keyboard.press("Control+Comma")
    await expect.poll(() => path(page)).toBe("/app/settings/profile")
    await page.context().close()
  })
}

// The wZ40r walk (7 Dec) found Slack's Later, sidebar and history keys doing nothing. Each acts now, from anywhere
// but a field, where the message box keeps its own (Ctrl+Shift+S strikes through) and [ is typed.
for (const scheme of ["light", "dark"] as const) {
  test(`1280, ${scheme}: Ctrl+Shift+S opens Later, Ctrl+Shift+D folds the sidebar, Ctrl+[ and Ctrl+] walk the app's history`, async ({ browser }, testInfo) => {
    test.setTimeout(300_000)
    const page = await openChannel(browser, testInfo, VIEWS[0], scheme, answers)
    await expect(page.locator("[data-message-row]").filter({ hasText: "Staging is green." })).toBeVisible()
    const here = `/app/channel/${LAUNCH}`
    expect(path(page)).toBe(here)

    // Opened fresh, nothing of the app's is behind: Ctrl+[ never leaves it.
    await idle(page)
    await page.keyboard.press("Control+BracketLeft")
    await page.waitForTimeout(1_000)
    expect(path(page)).toBe(here)

    // Later, then back and forward through the app's own history.
    await page.keyboard.press("Control+Shift+S")
    await expect.poll(() => path(page)).toBe("/app/later")
    await pageArrived(page, "Later")
    await idle(page)
    await page.keyboard.press("Control+BracketLeft")
    await expect.poll(() => path(page)).toBe(here)
    await pageArrived(page, "back")
    await idle(page)
    await page.keyboard.press("Control+BracketRight")
    await expect.poll(() => path(page)).toBe("/app/later")
    await pageArrived(page, "forward")
    await idle(page)
    await page.keyboard.press("Control+BracketLeft")
    await expect.poll(() => path(page)).toBe(here)
    await expect(page.locator("[data-message-row]").filter({ hasText: "Staging is green." })).toBeVisible()

    // Ctrl+Shift+D: the sidebar folds and comes back, as Ctrl+\ does.
    await idle(page)
    const width = () => page.locator('aside[aria-label="Sidebar"]').evaluateAll((els) => els[0]?.getBoundingClientRect().width ?? 0)
    const open = await width()
    await page.keyboard.press("Control+Shift+D")
    await expect.poll(width).not.toBe(open)
    await page.keyboard.press("Control+Shift+D")
    await expect.poll(width).toBe(open)

    // In the message box the keys are the box's: Ctrl+Shift+S strikes the chosen text through, Ctrl+[ goes nowhere.
    const composer = page.locator('[data-conversation] [contenteditable="true"]').last()
    await composer.click()
    await page.keyboard.insertText("draft stays")
    await page.keyboard.press("Control+BracketLeft")
    await page.keyboard.press("Control+A")
    await page.keyboard.press("Control+Shift+S")
    await expect(composer.locator("s")).toHaveText("draft stays")
    await page.waitForTimeout(1_000)
    expect(path(page)).toBe(here)

    // The list shows the three.
    await idle(page)
    await page.keyboard.press("?")
    const list = page.getByRole("dialog")
    const keys = (does: string) => list.locator(`[data-shortcut-row$=":${does}"] kbd`).allInnerTexts()
    await expect(list.locator('[data-shortcut-row$=":Later"]')).toBeVisible()
    expect(await keys("Later")).toEqual(expect.arrayContaining(["Ctrl", "Shift", "S", "G", "L"]))
    expect(await keys("Toggle the sidebar")).toEqual(expect.arrayContaining(["Shift", "D"]))
    expect(await keys("Back in history")).toEqual(["Ctrl", "["])
    expect(await keys("Forward in history")).toEqual(["Ctrl", "]"])
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/chatKeys-later-history-list-1280-${scheme}.png` })
    await page.context().close()
  })
}
