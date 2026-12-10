import { expect, test, type Locator, type Page, type Request } from "@playwright/test"
import { SAM, stubBackend, untilStill } from "./stubbedApp"
import { LONG_PRESS_WITHIN_MS, holdUntil } from "./sheetLayout"

// Chat P4: a message's link to another site shows a card under it, read by
// the workspace's server (GET /unfurl?in=message) and its picture served by
// it (GET /unfurl/picture): the page never loads anything from the site. Its
// sender takes the card off: on a computer the x on the card, on a phone the
// message's sheet. Another person's card offers no x. At 1280 with a mouse and
// 390 with touch, light and dark, against a stubbed server. With SHOTS=<dir>
// the conversation is saved for the hand-back's shots.

const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const MINE = "0c4a0000-0000-4000-8000-0000000000a1"
const HERS = "0c4a0000-0000-4000-8000-0000000000a2"
const at = (m: number) => new Date(Date.UTC(2026, 11, 7, 9, m)).toISOString()
const LAUNCH = "https://news.example/launch"
const GUIDE = "https://docs.example/guide"
const chat = (id: string, by: typeof SAM | typeof MAYA, to: typeof SAM | typeof MAYA, html: string, m: number) => ({
  chat_uuid: id, chat_from: by, chat_to: to, chat_created_at: at(m), chat_attachments: [], chat_comment_count: 0, chat_body_text: html, chat_reactions: [],
})
const chats = [
  chat(MINE, SAM, MAYA, `<p>The write-up is out: <a href="${LAUNCH}" target="_blank" rel="noopener">${LAUNCH}</a></p>`, 4),
  chat(HERS, MAYA, SAM, `<p>Setup steps are in <a href="${GUIDE}">the guide</a>.</p>`, 2),
]
const cards: Record<string, unknown> = {
  [LAUNCH]: { url: LAUNCH, fetched: true, title: "We shipped the new release", description: "Faster search, calmer notifications and a fresh look across the app. Here is what changed and why.", site_name: "News", image_url: "https://cdn.news.example/hero.png", icon_url: "https://news.example/favicon.ico" },
  [GUIDE]: { url: GUIDE, fetched: true, title: "Getting started guide", description: "Install, sign in and invite your team.", image_url: "https://cdn.docs.example/cover.png" },
}
// A 1x1 PNG, the picture route's answer.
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

async function longPress(page: Page, text: string): Promise<Locator> {
  const row = page.locator("[data-message-row]").filter({ hasText: text }).first()
  const sheet = page.getByRole("dialog").filter({ hasText: "Message actions" }).first()
  await holdUntil(page, row.getByText(text).first(), sheet, { within: LONG_PRESS_WITHIN_MS })
  await untilStill(page)
  return sheet
}

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name}, ${scheme}: a link to another site shows its card, and its sender takes it off`, async ({ browser }, testInfo) => {
      test.setTimeout(180_000)
      const context = await browser.newContext({
        baseURL: String(testInfo.project.use.baseURL),
        viewport: view.viewport,
        colorScheme: scheme,
        ...(view.phone ? { isMobile: true, hasTouch: true } : {}),
      })
      const page = await context.newPage()
      const hides: Request[] = []
      const outside: string[] = []
      await stubBackend(page, testInfo, {
        ...QUIET,
        "/drafts": { msg: "ok", data: { drafts: [], max: 500 } },
        [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
        [`/dm/latestChat/${MAYA.user_uuid}`]: { msg: "ok", data: { chats, has_more: false } },
        "/pins": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
        "/dm/": { msg: "ok", data: [] },
        "/user/dm-ai-suggestions": { msg: "ok", data: [] },
        "/unfurl/hide": (_url: URL, request: Request) => {
          hides.push(request)
          return { msg: "ok", data: { hidden: true, changed: true } }
        },
        "/unfurl": (url: URL) => ({ msg: "ok", data: cards[url.searchParams.get("url") ?? ""] ?? { url: url.searchParams.get("url"), fetched: false } }),
      })
      await page.route("**/unfurl/picture?**", (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG }))
      page.on("request", (r) => {
        if (/news\.example|docs\.example/.test(new URL(r.url()).hostname)) outside.push(r.url())
      })

      await page.goto(`/app/chat/${MAYA.user_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
      const mine = page.locator(`#msg-${MINE}`)
      const hers = page.locator(`#msg-${HERS}`)
      const myCard = mine.locator("[data-link-preview]").filter({ hasText: "We shipped the new release" })
      const herCard = hers.locator("[data-link-preview]").filter({ hasText: "Getting started guide" })
      await expect(myCard).toBeVisible({ timeout: 60_000 })
      await expect(herCard).toBeVisible()
      await expect(myCard).toContainText("News")
      await expect(myCard.locator('img[width="72"]')).toHaveJSProperty("naturalWidth", 1)
      await untilStill(page)
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/link-previews-${view.name}-${scheme}.png` })

      if (!view.phone) {
        // Her card: no x for Sam. His own: the x shows on hover, and Tab reaches it.
        await herCard.hover()
        await expect(herCard.getByRole("button", { name: /Remove the preview/ })).toHaveCount(0)
        await myCard.hover()
        const x = myCard.getByRole("button", { name: "Remove the preview of News" })
        await expect(x).toBeVisible()
        await expect.poll(() => x.evaluate((el) => getComputedStyle(el).opacity)).toBe("1")
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/link-previews-remove-${view.name}-${scheme}.png` })
        await x.click()
      } else {
        // A phone has no x: the message's sheet takes the card off.
        await expect(myCard.getByRole("button", { name: /Remove the preview/ })).toBeHidden()
        const sheet = await longPress(page, "The write-up is out:")
        const remove = sheet.getByRole("button", { name: "Remove preview" })
        await expect(remove).toBeVisible()
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/link-previews-sheet-${view.name}-${scheme}.png` })
        await remove.click()
      }
      await expect(myCard).toHaveCount(0)
      await expect(mine.getByRole("link", { name: LAUNCH })).toBeVisible()
      await expect(herCard).toBeVisible()
      await expect.poll(() => hides.length).toBe(1)
      expect(hides[0].postDataJSON()).toEqual({ kind: "chat", id: MINE, url: LAUNCH })
      expect(outside, "the page loaded nothing from the linked sites").toEqual([])
      await context.close()
    })
  }
}
