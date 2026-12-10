import { expect, test, type Locator, type Page, type Request } from "@playwright/test"
import { SAM, stubBackend, untilStill } from "./stubbedApp"

// A workspace's own emoji (chat B25b, D-M8), in a real browser with no
// backend: a message's `:name:` (read as HTML, no editor) is drawn with its picture, a reaction by one
// shows it in its pill, the reaction picker's Custom group reacts with one, the
// composer's `:pa` suggests it first and puts in `:party-parrot:`; a name
// whose picture is gone (deleted since the page read the list) stays words;
// Admin › Settings holds only the admins-only switch and a link to Settings ›
// Custom emoji (the emoji's one home), where an admin adds one and deletes a
// member's, each row one line at every width; a member adds one in Settings › Custom emoji and finds
// it in the picker, whose Custom group ends with Add emoji, and while admins
// keep adding to themselves sees no way to add one. At 1280 with a mouse and
// 390 with touch, light and dark. With SHOTS=<dir> each step is saved too.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const SHIP = "0c4a0000-0000-4000-8000-0000000000e1"
const PLAN = "0c4a0000-0000-4000-8000-0000000000e2"
const at = (m: number) => new Date(Date.UTC(2026, 11, 7, 9, m)).toISOString()
const reaction = (uid: string, emoji: string, by: typeof SAM | typeof MAYA) => ({
  uid, reaction_emoji_id: emoji, reaction_added_by: by, reaction_added_at: at(5), reaction_on_content_added_by: SAM,
})
const chat = (id: string, by: typeof SAM | typeof MAYA, to: typeof SAM | typeof MAYA, html: string, m: number, reactions: unknown[] = []) => ({
  chat_uuid: id, chat_from: by, chat_to: to, chat_created_at: at(m), chat_attachments: [], chat_comment_count: 0, chat_body_text: html, chat_reactions: reactions,
})
const chats = [
  chat(SHIP, SAM, MAYA, "<p>Shipped it :party-parrot: on time, and the notes are out. :old-badge:</p>", 4, [reaction("0x1", "shipit", MAYA)]),
  chat(PLAN, MAYA, SAM, "<p>The launch checklist is in the Q4 doc.</p>", 2),
]

// The workspace's emoji as GET /emoji answers them (controllers/Emoji).
const emoji = (id: string, name: string, aliases: string[], mine: boolean) => ({ id, name, aliases, created_by: mine ? SAM.user_uuid : MAYA.user_uuid, created_at: at(0), mine })
const LIST = () => [emoji("e0000000-0000-4000-8000-000000000001", "party-parrot", ["parrot"], true), emoji("e0000000-0000-4000-8000-000000000002", "shipit", [], false)]

// The stub's picture, for every custom emoji: the real server redirects to the
// stored PNG, JPG or GIF; any image draws the same here.
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="#f472b6"/><circle cx="11" cy="13" r="3" fill="#fff"/><circle cx="21" cy="13" r="3" fill="#fff"/><path d="M9 20q7 7 14 0" stroke="#fff" stroke-width="2.5" fill="none" stroke-linecap="round"/></svg>`
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPhfDwAEhwHx6pXVfwAAAABJRU5ErkJggg==", "base64")

const QUIET = {
  "/command/catalog": { msg: "ok", data: { commands: [] } },
  "/message/scheduled": { msg: "ok", data: [] },
  "/user/notificationStatus": { msg: "ok", data: {} },
  "/ai/voice-input": { msg: "ok", data: {} },
}

const views = [
  { name: "1280", viewport: { width: 1280, height: 860 }, phone: false },
  { name: "390", viewport: { width: 390, height: 844 }, phone: true },
] as const

// A name in GONE was deleted after the page read the list: its picture is a 404.
const GONE = new Set(["old-badge"])
async function pictures(page: Page, asked: string[]) {
  await page.route(
    (url) => /\/emoji\/[^/]+\/picture$/.test(url.pathname),
    (route) => {
      const name = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-2) ?? "")
      asked.push(name)
      if (GONE.has(name)) return route.fulfill({ status: 404, contentType: "application/json", body: '{"msg":"There\'s no custom emoji by that name."}' })
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: PICTURE })
    },
  )
}

const shot = async (page: Page, name: string, view: string, scheme: string) => {
  if (!process.env.SHOTS) return
  await untilStill(page)
  await page.screenshot({ path: `${process.env.SHOTS}/custom-emoji-${name}-${view}-${scheme}.png` })
}

const drawn = (img: Locator) => img.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0)

// Each row of the list is one line at every width (picture, :name:, Delete):
// at 390 Delete stacked under the name, so every row was twice as tall.
async function oneLineRows(rows: Locator) {
  for (const row of await rows.getByRole("listitem").all()) {
    const box = (await row.boundingBox())!
    // A row the reader may not delete has no button.
    const button = row.getByRole("button")
    const del = (await button.count()) ? await button.boundingBox() : null
    expect(box.height, await row.innerText()).toBeLessThanOrEqual(64)
    if (del) expect(del.y + del.height / 2 - (box.y + box.height / 2), "Delete on the row's own line").toBeLessThan(4)
  }
}

// Adds one from the card's Add emoji, in its dialog (a sheet at 390, its actions at its foot).
async function addOne(page: Page, card: Locator, phone: boolean, name: string, other: string) {
  const open = card.getByRole("button", { name: "Add emoji" })
  if (phone) await open.tap()
  else await open.click()
  const dialog = page.getByRole("dialog", { name: "Add a custom emoji" })
  await dialog.locator('input[type="file"]').setInputFiles({ name: "rocket.png", mimeType: "image/png", buffer: PNG })
  await dialog.getByLabel("Name", { exact: true }).fill(name)
  await dialog.getByLabel("Other names").fill(other)
  const add = dialog.getByRole("button", { name: "Add emoji" })
  await expect(add).toBeEnabled()
  if (phone) {
    // The sheet's action sits at its foot, inside the screen, once the sheet has slid up.
    await expect.poll(async () => { const box = (await add.boundingBox())!; return box.y + box.height }).toBeLessThanOrEqual(page.viewportSize()!.height)
    await add.tap()
  } else await add.click()
  await expect(dialog).toHaveCount(0)
}

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name}, ${scheme}: a message's :name: and a reaction show the picture, the picker's Custom group reacts, and :pa suggests it`, async ({ browser }, testInfo) => {
      test.setTimeout(180_000)
      const context = await browser.newContext({
        baseURL: String(testInfo.project.use.baseURL),
        viewport: view.viewport,
        colorScheme: scheme,
        ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
      })
      const page = await context.newPage()
      const reacted: Request[] = []
      const asked: string[] = []
      let reads = 0
      await stubBackend(page, testInfo, {
        ...QUIET,
        "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
        [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
        [`/dm/latestChat/${MAYA.user_uuid}`]: { msg: "ok", data: { chats, has_more: false } },
        "/pins": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
        "/dm/addOrCreateReaction": (_url: URL, request: Request) => {
          reacted.push(request)
          return { msg: "ok", data: { reaction_dgraph_id: "0x9" } }
        },
        "/dm/": { msg: "ok", data: [] },
        "/user/dm-ai-suggestions": { msg: "ok", data: [] },
        "/emoji": () => {
          reads++
          return { msg: "ok", data: [...LIST(), emoji("e0000000-0000-4000-8000-000000000009", "old-badge", [], false)], may_add: true }
        },
      })
      await pictures(page, asked)

      await page.goto(`/app/chat/${MAYA.user_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const message = page.locator(`#msg-${SHIP}`)
      await expect(message.getByText("Shipped it")).toBeVisible({ timeout: 60_000 })

      // The message's `:party-parrot:` is drawn with its picture; the words stay its text.
      const parrot = message.locator('[data-custom-emoji="party-parrot"]')
      await expect(parrot).toBeVisible({ timeout: 30_000 })
      await expect(parrot).toHaveText(":party-parrot:")
      expect(await parrot.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("/emoji/party-parrot/picture")
      // :old-badge: is in the list the page read, but its picture is gone: it stays words, never a blank.
      await expect.poll(() => asked.includes("old-badge")).toBe(true)
      await expect(message.locator('[data-custom-emoji="old-badge"]')).toHaveCount(0)
      await expect(message).toContainText(":old-badge:")
      // Maya's reaction by :shipit: shows its picture in the pill.
      const shipit = message.locator("[data-reaction]").locator('img[src*="/emoji/shipit/picture"]')
      await expect(shipit).toBeVisible()
      await expect.poll(() => drawn(shipit)).toBe(true)
      await shot(page, "message", view.name, scheme)

      // The picker's Custom group, each named by its `:name:` (its title and its
      // picture's words): Sam reacts with :party-parrot:.
      if (!view.phone) {
        await message.hover({ position: { x: 300, y: 10 } })
        await page.locator("[data-message-toolbar]").getByRole("button", { name: "Add a reaction" }).click()
        const picker = page.getByRole("dialog").filter({ has: page.getByPlaceholder("Search emoji") })
        await expect(picker.getByRole("heading", { name: "Custom" })).toBeVisible()
        const pick = picker.getByTitle(":party-parrot:", { exact: true })
        await expect.poll(() => drawn(pick.locator("img"))).toBe(true)
        await shot(page, "picker", view.name, scheme)
        await pick.click()
      } else {
        await message.getByRole("button", { name: "Add a reaction" }).tap()
        const drawer = page.getByRole("dialog", { name: "Pick an emoji" })
        const group = drawer.locator('section[data-emoji-group="custom"]')
        const pick = group.getByRole("button", { name: ":party-parrot:", exact: true })
        await expect(pick).toBeVisible()
        await expect.poll(() => drawn(pick.locator("img"))).toBe(true)
        await shot(page, "picker", view.name, scheme)
        await pick.tap()
      }
      await expect.poll(() => reacted.length).toBe(1)
      const body = reacted[0].postDataJSON() as { reaction_emoji_id?: string }
      expect(body.reaction_emoji_id).toBe("party-parrot")
      const mine = message.locator('[data-reaction][aria-pressed="true"]').locator('img[src*="/emoji/party-parrot/picture"]')
      await expect(mine).toBeVisible()
      await expect.poll(() => drawn(mine)).toBe(true)

      // The composer: `:pa` suggests the workspace's own first, with its picture,
      // and puts in `:party-parrot:` (drawn once sent, as the message above).
      const box = view.phone ? page.locator("[data-phone-composer] [contenteditable='true']") : page.locator("[contenteditable='true']").last()
      if (view.phone) await box.tap()
      else await box.click()
      await page.keyboard.type("Good one :pa")
      const list = page.locator("[data-emoji-suggest]")
      const first = list.getByRole("option").first()
      await expect(first).toHaveAccessibleName(":party-parrot:")
      await expect.poll(() => drawn(first.locator("img"))).toBe(true)
      await shot(page, "suggest", view.name, scheme)
      if (view.phone) await first.tap()
      else await page.keyboard.press("Enter")
      await expect(list).toHaveCount(0)
      await expect(box).toContainText("Good one :party-parrot:")

      // One catalogue read for the page, shared by the message, the picker and
      // the suggestions; pictures asked for only by a live emoji's name.
      expect(reads).toBe(1)
      expect(asked.every((n) => n === "party-parrot" || n === "shipit" || n === "old-badge"), asked.join(", ")).toBe(true)
      await context.close()
    })

    test(`at ${view.name}, ${scheme}: the admin page holds the switch and a link to Settings, where an admin adds a custom emoji and deletes a member's`, async ({ browser }, testInfo) => {
      test.setTimeout(180_000)
      const context = await browser.newContext({
        baseURL: String(testInfo.project.use.baseURL),
        viewport: view.viewport,
        colorScheme: scheme,
        ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
      })
      const page = await context.newPage()
      let list = LIST()
      const writes: [string, string, string][] = []
      await stubBackend(page, testInfo, {
        "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: true } },
        "/admin/settings": { msg: "ok", data: { read_receipts_enabled: true } },
        "/admin/policies": { msg: "ok", data: [{ key: "chat.custom_emoji_admins_only", kind: "bool", label: "Only admins add custom emoji", help: "", value: false, default: false, is_set: false }] },
        "/emoji": (url: URL, request: Request) => {
          if (request.method() === "POST") {
            const form = request.postDataBuffer()?.toString("latin1") ?? ""
            writes.push(["POST", url.pathname, form])
            const name = /name="name"\r\n\r\n([^\r]*)/.exec(form)?.[1] ?? ""
            const aliases = (/name="aliases"\r\n\r\n([^\r]*)/.exec(form)?.[1] ?? "").split(/[\s,]+/).filter(Boolean)
            const made = emoji("e0000000-0000-4000-8000-000000000003", name, aliases, true)
            list = [...list, made]
            return { msg: "ok", data: made }
          }
          if (request.method() === "DELETE") {
            writes.push(["DELETE", url.pathname, ""])
            list = list.filter((e) => !url.pathname.endsWith(`/${e.id}`))
            return { msg: "Deleted" }
          }
          return { msg: "ok", data: list, may_add: true }
        },
      })
      await pictures(page, [])

      // Admin › Settings: the switch and a link to the emoji's one home, no list.
      await page.goto("/app/admin?tab=settings", { waitUntil: "domcontentloaded", timeout: 120_000 })
      const policy = page.locator("#general-custom-emoji")
      await expect(policy.getByRole("switch", { name: "Only admins add custom emoji" })).toHaveAttribute("aria-checked", "false", { timeout: 120_000 })
      const manage = policy.getByRole("link", { name: "Manage custom emoji in Settings" })
      await expect(manage).toHaveAttribute("href", "/app/settings/emoji")
      await expect(policy.getByRole("list")).toHaveCount(0)
      await expect(policy.getByRole("button", { name: "Add emoji" })).toHaveCount(0)
      await policy.scrollIntoViewIfNeeded()
      await shot(page, "admin", view.name, scheme)
      if (view.phone) await manage.tap()
      else await manage.click()

      // Settings › Custom emoji: the list, Add emoji, and Delete on every row for an admin.
      await page.waitForURL(/\/app\/settings\/emoji$/, { timeout: 120_000 })
      const card = page.locator("#custom-emoji")
      const rows = card.getByRole("list", { name: "Custom emoji" })
      await expect(rows.getByText(":party-parrot:", { exact: true })).toBeVisible({ timeout: 120_000 })
      await expect(rows.getByText("also :parrot:")).toBeVisible()
      await expect(rows.getByText(":shipit:", { exact: true })).toBeVisible()
      await oneLineRows(rows)
      await shot(page, "admin-settings", view.name, scheme)

      // Add, in its dialog (a sheet on a phone): a picture, a name and another name.
      await addOne(page, card, view.phone, "launch-rocket", "rocket_launch")
      await expect(rows.getByText(":launch-rocket:", { exact: true })).toBeVisible()
      await expect(rows.getByText("also :rocket_launch:")).toBeVisible()
      expect(writes[0][0]).toBe("POST")
      expect(writes[0][2]).toContain('name="file"; filename="rocket.png"')

      // Delete Maya's :shipit:, by its own button, reached by the keyboard with a visible ring.
      const del = rows.getByRole("button", { name: "Delete :shipit:" })
      if (view.phone) {
        await del.tap()
      } else {
        await del.focus()
        await page.keyboard.press("Shift+Tab")
        await page.keyboard.press("Tab")
        await expect(del).toBeFocused()
        expect(await del.evaluate((el) => getComputedStyle(el).outlineStyle !== "none" || getComputedStyle(el).boxShadow !== "none"), "a visible focus ring").toBe(true)
        await page.keyboard.press("Enter")
      }
      // It asks first, in what the workspace loses.
      const ask = page.getByRole("alertdialog", { name: "Delete the :shipit: emoji?" })
      await expect(ask).toContainText(":shipit: turns back into text in every message and reaction that uses it.")
      expect(writes).toHaveLength(1)
      await shot(page, "admin-confirm", view.name, scheme)
      const yes = ask.getByRole("button", { name: "Delete emoji" })
      if (view.phone) await yes.tap()
      else await yes.click()
      await expect(rows.getByText(":shipit:", { exact: true })).toHaveCount(0)
      expect(writes[1][0]).toBe("DELETE")
      expect(writes[1][1]).toMatch(/\/emoji\/e0000000-0000-4000-8000-000000000002$/)
      await shot(page, "admin-after", view.name, scheme)
      await context.close()
    })

    test(`at ${view.name}, ${scheme}: a member adds one in Settings › Custom emoji and finds it in the picker, and sees no way to add one while admins keep it`, async ({ browser }, testInfo) => {
      test.setTimeout(240_000)
      const context = await browser.newContext({
        baseURL: String(testInfo.project.use.baseURL),
        viewport: view.viewport,
        colorScheme: scheme,
        ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
      })
      const page = await context.newPage()
      let list = LIST()
      let mayAdd = true
      const posts: string[] = []
      await stubBackend(page, testInfo, {
        ...QUIET,
        "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
        [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
        [`/dm/latestChat/${MAYA.user_uuid}`]: { msg: "ok", data: { chats, has_more: false } },
        "/pins": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
        "/dm/": { msg: "ok", data: [] },
        "/user/dm-ai-suggestions": { msg: "ok", data: [] },
        "/emoji": (_url: URL, request: Request) => {
          if (request.method() === "POST") {
            const form = request.postDataBuffer()?.toString("latin1") ?? ""
            const name = /name="name"\r\n\r\n([^\r]*)/.exec(form)?.[1] ?? ""
            posts.push(name)
            const made = emoji("e0000000-0000-4000-8000-000000000004", name, [], true)
            list = [...list, made]
            return { msg: "ok", data: made }
          }
          return { msg: "ok", data: list, may_add: mayAdd }
        },
      })
      await pictures(page, [])

      // Sam is a member, not an admin: his own section in Settings.
      await page.goto("/app/settings/emoji", { waitUntil: "domcontentloaded", timeout: 120_000 })
      const card = page.locator("#custom-emoji")
      const rows = card.getByRole("list", { name: "Custom emoji" })
      await expect(rows.getByText(":party-parrot:", { exact: true })).toBeVisible({ timeout: 120_000 })
      // Delete on his own (:party-parrot:), none on Maya's (:shipit:).
      await expect(rows.getByRole("button", { name: "Delete :party-parrot:" })).toBeVisible()
      await expect(rows.getByRole("button", { name: "Delete :shipit:" })).toHaveCount(0)
      await oneLineRows(rows)
      await shot(page, "settings", view.name, scheme)
      await addOne(page, card, view.phone, "team-cake", "cake_day")
      await expect(rows.getByText(":team-cake:", { exact: true })).toBeVisible()
      expect(posts).toEqual(["team-cake"])

      // In a chat, the picker's Custom group has it, and ends with Add emoji.
      const picker = async () => {
        await page.goto(`/app/chat/${MAYA.user_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        const message = page.locator(`#msg-${SHIP}`)
        await expect(message.getByText("Shipped it")).toBeVisible({ timeout: 60_000 })
        if (view.phone) {
          await message.getByRole("button", { name: "Add a reaction" }).tap()
          return page.getByRole("dialog", { name: "Pick an emoji" }).locator('section[data-emoji-group="custom"]')
        }
        await message.hover({ position: { x: 300, y: 10 } })
        await page.locator("[data-message-toolbar]").getByRole("button", { name: "Add a reaction" }).click()
        return page.getByRole("dialog").filter({ has: page.getByPlaceholder("Search emoji") })
      }
      let group = await picker()
      const cake = view.phone ? group.getByRole("button", { name: ":team-cake:", exact: true }) : group.getByTitle(":team-cake:", { exact: true })
      await expect(cake).toBeVisible()
      const addLink = group.getByRole("link", { name: "Add emoji" })
      await expect(addLink).toBeVisible()
      await expect(addLink).toHaveAttribute("href", "/app/settings/emoji")
      await shot(page, "picker-add", view.name, scheme)

      // Admins keep adding to themselves: no Add emoji in Settings, none in the picker.
      mayAdd = false
      await page.goto("/app/settings/emoji", { waitUntil: "domcontentloaded", timeout: 120_000 })
      await expect(rows.getByText(":team-cake:", { exact: true })).toBeVisible({ timeout: 120_000 })
      await expect(card.getByRole("button", { name: "Add emoji" })).toHaveCount(0)
      await expect(rows.getByRole("button", { name: "Delete :team-cake:" })).toBeVisible()
      group = await picker()
      await expect(view.phone ? group.getByRole("button", { name: ":team-cake:", exact: true }) : group.getByTitle(":team-cake:", { exact: true })).toBeVisible()
      await expect(group.getByRole("link", { name: "Add emoji" })).toHaveCount(0)
      await context.close()
    })
  }
}
