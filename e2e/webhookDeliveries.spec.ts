import { expect, test, type Browser, type BrowserContextOptions, type Locator, type Page, type TestInfo } from "@playwright/test"

import { reviewShot, SAM, SHOT_THEMES, stubBackend, withStatus } from "./stubbedApp"
import { missed } from "./touchTarget"

// UXA5-1: an outgoing webhook's deliveries, in Admin › Webhooks under its row
// (components/admin/WebhookDeliveries, webhookDeliveries.ts): what waits and
// what failed, Send again (once, however fast it is pressed), Send all failed
// again, Pause deliveries and Resume deliveries in its ⋯, and each try's
// request and answer with what looks like a credential hidden. Admins only:
// a member's /app/admin is the locked card, and the page never asks for a
// webhook; an admin the server refuses is told so on the row.
// PAPIWEB-3 (DESIGN-REVIEWER-11): a long error reads in full on its own line,
// Send again keeps its width when busy, the times line up from md, the list
// reads again on Pause and Resume, and code draws in the mono stack.

const DEVICES = {
  computer: { viewport: { width: 1280, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
} satisfies Record<string, BrowserContextOptions>

const HOOK_ID = "5a7e0000-0000-4000-8000-0000000000e1"
const SECRET = "whsec_e2e_7c6b5a4d3e"
const CRM = {
  id: HOOK_ID,
  name: "CRM sync",
  type: "outgoing",
  secret: SECRET,
  target_url: "https://crm.example.com/hook",
  events: '["task.created","post.created"]',
  is_active: true,
  created_by: SAM.user_uuid,
  bot_name: "CRM",
  failure_count: 3,
  scope_type: "org",
  created_at: "2026-10-30T09:00:00Z",
  updated_at: "2026-10-30T09:00:00Z",
}

/** A TLS failure as Go says it: the row's most useful words, longer than one line. */
const LONG_ERROR =
  'Couldn\'t reach it: Post "https://crm.example.com/hook": tls: failed to verify certificate: x509: certificate signed by unknown authority (possibly because of "crypto/rsa: verification error" while trying to verify candidate authority certificate "crm-internal-ca")'

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const delivery = (id: number, over: Record<string, unknown>) => ({
  id,
  webhook_id: HOOK_ID,
  event_id: `0000000${id}-0000-4000-8000-000000000000`,
  event_type: "task.created",
  state: "dead",
  attempts: 10,
  next_at: ago(0),
  created_at: ago(id * 7),
  ...over,
})

/** The webhook's server, as far as these screens ask it: what it was asked, and how it answers. */
type Server = { paused: boolean; replays: string[]; pauses: number; replayRefusal?: string; listsFail?: boolean; asked: string[]; hold?: Promise<void> }

function answers(server: Server) {
  return {
    "/admin/webhooks/event-types": { event_types: ["task.created", "post.created"] },
    "/admin/webhook": async (url: URL, request: { method(): string }) => {
      const path = url.pathname
      server.asked.push(`${request.method()} ${path}`)
      if (request.method() === "POST" && path.endsWith("/replay")) {
        server.replays.push(path)
        await server.hold
        if (server.replayRefusal) return withStatus(403, { msg: server.replayRefusal })
        return { msg: "Sending it again." }
      }
      if (request.method() === "POST" && path.endsWith("/pause")) {
        server.pauses++
        server.paused = true
        return { msg: "Paused. What it would send waits until you resume it." }
      }
      if (request.method() === "POST" && path.endsWith("/resume")) {
        server.paused = false
        return { msg: "Resumed. What was waiting is on its way.", took_over: false }
      }
      if (path.endsWith("/deliveries")) {
        if (server.listsFail) return withStatus(503, { msg: "Couldn't read the deliveries. Try again in a moment." })
        const pending = [delivery(1, { state: "pending", attempts: 2, next_at: new Date(Date.now() + 40_000).toISOString(), last_status: 502, last_error: "Bad gateway" })]
        const resent = server.replays.length > 0 && !server.replayRefusal
        if (resent) pending.unshift(delivery(2, { event_type: "post.created", state: "pending", attempts: 0, last_error: undefined }))
        const dead = [
          ...(resent ? [] : [delivery(2, { event_type: "post.created", last_status: 500, last_error: 'Post "https://crm.example.com/hook?token=t0ps3cret": 500' })]),
          delivery(3, { event_type: "task.created", last_error: LONG_ERROR }),
        ]
        return { data: { items: url.searchParams.get("state") === "pending" ? pending : dead } }
      }
      if (path.endsWith("/logs")) {
        return {
          logs: [
            {
              id: "1a000000-0000-4000-8000-000000000001",
              webhook_id: HOOK_ID,
              event_type: "task.created",
              request_body: JSON.stringify({ event: "task.created", event_id: "e3", data: { title: "Ship the launch", api_token: "tok-e2e-123" } }),
              response_status: 401,
              response_body: `Authorization: Bearer far-end-xyz\nunknown signature ${SECRET}`,
              success: false,
              duration_ms: 230,
              error_message: "It answered 401: Unauthorized, the signature didn't match the body",
              created_at: ago(21),
            },
          ],
        }
      }
      return { webhooks: [{ ...CRM, ...(server.paused ? { paused_at: ago(0), paused_reason: "admin" } : {}) }] }
    },
  }
}

async function webhooksPage(browser: Browser, testInfo: TestInfo, use: BrowserContextOptions, server: Server, admin = true) {
  const context = await browser.newContext({ ...use })
  const page = await context.newPage()
  await stubBackend(page, testInfo, { "/user/profile": { msg: "ok", data: { ...SAM, user_is_admin: admin } }, ...answers(server) })
  // The keys tip would sit over the shots (onboarding/KeyboardTip).
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await page.goto("/app/admin?tab=webhooks", { waitUntil: "domcontentloaded", timeout: 120_000 })
  return { context, page }
}

const fresh = (): Server => ({ paused: false, replays: [], pauses: 0, asked: [] })
const press = (el: Locator, touch: boolean) => (touch ? el.tap() : el.click())

async function shotInThemes(page: Page, name: string) {
  for (const theme of SHOT_THEMES) {
    await page.emulateMedia({ colorScheme: theme })
    await reviewShot(page, name, theme)
  }
  await page.emulateMedia({ colorScheme: "light" })
}

async function openRow(page: Page, touch: boolean) {
  await expect(page.getByRole("list", { name: "Webhooks" })).toBeVisible({ timeout: 60_000 })
  await press(page.getByRole("button", { name: "Show recent deliveries" }), touch)
  const waiting = page.getByRole("list", { name: "Waiting" })
  await expect(waiting).toBeVisible()
  return { waiting, failed: page.getByRole("list", { name: "Failed" }) }
}

/** Every error line: as wide as its row, under the row's time, two lines at most; the longest uses both. */
async function errorLines(page: Page) {
  return page.locator("[data-delivery-error]").evaluateAll((els) =>
    els.map((el) => {
      const li = el.closest("li")!
      const pad = parseFloat(getComputedStyle(li).paddingLeft) + parseFloat(getComputedStyle(li).paddingRight)
      const box = el.getBoundingClientRect()
      const time = li.querySelector("[data-delivery-time]")!.getBoundingClientRect()
      return { width: box.width / (li.getBoundingClientRect().width - pad), lines: Math.round(box.height / parseFloat(getComputedStyle(el).lineHeight)), under: box.top >= time.bottom - 1 }
    }),
  )
}

for (const [device, use] of Object.entries(DEVICES)) {
  const touch = device === "phone"
  test.describe(`on a ${device}`, () => {
    test("what waits and what failed, a failed one sent again once, with its error's token hidden", async ({ browser }, testInfo) => {
      const server = fresh()
      const { context, page } = await webhooksPage(browser, testInfo, use, server)
      const { waiting, failed } = await openRow(page, touch)
      await expect(waiting.getByRole("listitem")).toHaveCount(1)
      await expect(failed.getByRole("listitem")).toHaveCount(2)
      await expect(waiting.getByRole("listitem").first()).toContainText(/Retrying · try 2 of 10 failed/)
      await expect(failed).toContainText("Failed after 10 tries")
      await expect(page.locator("body")).not.toContainText("t0ps3cret")
      // A long error reads in full: its own line, the row's width, two lines.
      const lines = await errorLines(page)
      expect(lines).toHaveLength(3)
      for (const l of lines) {
        expect(l.width).toBeGreaterThan(0.97)
        expect(l.under).toBe(true)
        expect(l.lines).toBeLessThanOrEqual(2)
      }
      expect(Math.max(...lines.map((l) => l.lines))).toBe(2)
      // From md up every row keeps its action's slot, so the times end at one x.
      if (!touch) {
        const ends = await page.locator("[data-delivery-time]").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right))
        expect(Math.max(...ends) - Math.min(...ends)).toBeLessThanOrEqual(0.5)
      }
      // Recent deliveries' error has its own line too (a phone read "4.").
      const logError = page.locator("[data-log-error]").first()
      const logRow = await logError.evaluate((el) => el.closest("button")!.getBoundingClientRect().width)
      expect((await logError.boundingBox())!.width / logRow).toBeGreaterThan(0.9)
      // Nothing under the row runs past the card: on a phone the panel took its widest line's width.
      const detail = page.locator("[data-webhook-detail]")
      expect(await detail.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
      const edge = await detail.evaluate((el) => el.getBoundingClientRect().right)
      for (const b of await detail.getByRole("button").all()) {
        const at = await b.boundingBox()
        expect(at!.x + at!.width, (await b.getAttribute("aria-label")) ?? (await b.textContent()) ?? "").toBeLessThanOrEqual(edge + 0.5)
      }
      const again = page.getByRole("button", { name: "Send the post.created delivery again" })
      await again.scrollIntoViewIfNeeded()
      // Every control of the section meets a finger whole (app/phone.css F3).
      if (touch) expect(await missed(page.locator("[data-webhook-deliveries]"), "button")).toEqual([])
      await shotInThemes(page, "webhook-deliveries")
      // Twice in one task, before the page can draw the button busy: one resend.
      // Busy, it keeps its place and its width: the spinner takes its icon's.
      const idle = (await again.boundingBox())!
      let answer = () => {}
      server.hold = new Promise((resolve) => (answer = resolve))
      await again.evaluate((b) => {
        ;(b as HTMLButtonElement).click()
        ;(b as HTMLButtonElement).click()
      })
      await expect(again).toHaveAttribute("aria-busy", "true")
      const busy = (await again.boundingBox())!
      expect(Math.abs(busy.width - idle.width)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(busy.x - idle.x) + Math.abs(busy.y - idle.y)).toBeLessThanOrEqual(0.5)
      await shotInThemes(page, "webhook-deliveries-busy")
      answer()
      await expect(waiting.getByRole("listitem").first()).toContainText("Waiting to send")
      await expect(page.getByRole("button", { name: "Send the post.created delivery again" })).toHaveCount(0)
      expect(server.replays).toEqual([`/admin/webhooks/${HOOK_ID}/deliveries/2/replay`])
      await context.close()
    })

    test("Pause deliveries from its ⋯, once; paused, it says why and offers Resume deliveries", async ({ browser }, testInfo) => {
      const server = fresh()
      const { context, page } = await webhooksPage(browser, testInfo, use, server)
      // The row open: its waiting delivery's line follows the pause.
      const { waiting } = await openRow(page, touch)
      await expect(waiting).toContainText(/Retrying · try 2 of 10 failed · next in/)
      const listReads = () => server.asked.filter((a) => a.startsWith("GET") && a.endsWith("/deliveries")).length
      const beforePause = listReads()
      await press(page.getByRole("button", { name: "More for CRM sync" }), touch)
      await press(page.getByRole("menuitem", { name: "Pause deliveries" }), touch)
      await expect(page.locator("[data-webhook-notice=paused]")).toContainText("Paused by an admin.")
      await expect(waiting).toContainText("Waiting while paused · 2 tries failed")
      expect(listReads()).toBeGreaterThan(beforePause)
      expect(server.pauses).toBe(1)
      await shotInThemes(page, "webhook-deliveries-paused")
      await press(page.getByRole("button", { name: "More for CRM sync" }), touch)
      await expect(page.getByRole("menuitem", { name: "Resume deliveries" })).toBeVisible()
      await expect(page.getByRole("menuitem", { name: "Pause deliveries" })).toHaveCount(0)
      await shotInThemes(page, "webhook-paused-menu")
      const beforeResume = listReads()
      await press(page.getByRole("menuitem", { name: "Resume deliveries" }), touch)
      await expect(page.locator("[data-webhook-notice=paused]")).toHaveCount(0)
      await expect(waiting).toContainText(/Retrying · try 2 of 10 failed · next in/)
      await expect.poll(listReads).toBeGreaterThan(beforeResume)
      await context.close()
    })

    test("a try's request and answer, with what looks like a credential hidden", async ({ browser }, testInfo) => {
      const server = fresh()
      const { context, page } = await webhooksPage(browser, testInfo, use, server)
      await openRow(page, touch)
      await press(page.getByRole("button", { name: /task\.created.*401/ }), touch)
      const sheet = page.getByRole("dialog")
      await press(sheet.getByRole("tab", { name: "Request" }), touch)
      await expect(sheet.getByText("Request body · 1 secret hidden")).toBeVisible()
      await expect(sheet).toContainText('"title": "Ship the launch"')
      await expect(sheet).toContainText('"api_token": "••••••••"')
      // Code draws in the mono stack (globals.css --font-mono read itself, so it drew in Inter).
      const face = await sheet.locator("pre").first().evaluate((el) => getComputedStyle(el).fontFamily)
      expect(face).toMatch(/^ui-monospace,/)
      expect(face).not.toMatch(/Inter/)
      await shotInThemes(page, "webhook-delivery-request")
      await press(sheet.getByRole("tab", { name: "Response" }), touch)
      await expect(sheet.getByText("Response body · 2 secrets hidden")).toBeVisible()
      await expect(page.locator("body")).not.toContainText(/tok-e2e-123|far-end-xyz/)
      await expect(page.locator("body")).not.toContainText(SECRET)
      await shotInThemes(page, "webhook-delivery-response")
      await context.close()
    })

    test("a failed read says so with Try again, and the server's refusal is said on the row", async ({ browser }, testInfo) => {
      const server = { ...fresh(), listsFail: true, replayRefusal: "Only workspace admins can do that." }
      const { context, page } = await webhooksPage(browser, testInfo, use, server)
      await expect(page.getByRole("list", { name: "Webhooks" })).toBeVisible({ timeout: 60_000 })
      await press(page.getByRole("button", { name: "Show recent deliveries" }), touch)
      const failed = page.getByText("Couldn't load the waiting and failed deliveries")
      await expect(failed).toBeVisible()
      await shotInThemes(page, "webhook-deliveries-failed")
      server.listsFail = false
      await press(page.locator("[data-webhook-deliveries]").getByRole("button", { name: "Try again" }), touch)
      const again = page.getByRole("button", { name: "Send the post.created delivery again" })
      await press(again, touch)
      await expect(page.locator("[data-webhook-deliveries] [role=alert]")).toHaveText("Only workspace admins can do that.")
      await expect(again).toBeEnabled()
      await expect(page.getByText("Sending it again")).toHaveCount(0)
      await shotInThemes(page, "webhook-deliveries-refused")
      // Said once, on the row: the shared write toast stays quiet (by now it would have come).
      await expect(page.getByText("Only workspace admins can do that.")).toHaveCount(1)
      await context.close()
    })

    test("a member's Admin is the locked card: no webhook is asked for, no Send again, no Pause", async ({ browser }, testInfo) => {
      const server = fresh()
      const { context, page } = await webhooksPage(browser, testInfo, use, server, false)
      await expect(page.getByRole("note")).toContainText("Only workspace admins can open Admin.", { timeout: 60_000 })
      await expect(page.getByRole("list", { name: "Webhooks" })).toHaveCount(0)
      await expect(page.getByRole("button", { name: /Send .* again|More for CRM sync/ })).toHaveCount(0)
      expect(server.asked).toEqual([])
      await context.close()
    })
  })
}
