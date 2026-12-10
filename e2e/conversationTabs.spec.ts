import { expect, test, type Locator, type Page, type Request, type TestInfo } from "@playwright/test"
import { SAM, brokerOn, docInfo, mqttConfig, tidy } from "./stubbedApp"
import { TableServer } from "./tables/tableServer"

// Conversation tabs (chat B16), in a real browser with no backend: Sam pins a
// doc and a table beside #launch's messages through the picker (a sheet at
// 390), sees each live in its tab, renames one, moves it left and removes it;
// Ada, who can't open the doc pinned there, sees a private tab with no title.
// The server decides who sees what (business/ConversationTab); this stub
// answers as it does. With SHOTS=<dir> each view is saved at 1280 and 390,
// light and dark.

const person = (n: string, user_name: string) => ({ ...SAM, user_uuid: `5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e${n}`, user_name, user_full_name: user_name, uid: `0x${n}` })
const MAYA = person("6f", "Maya Chen")
const ADA = person("71", "Ada Okafor")
const ME = { ...SAM, uid: "0x99" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f2"
const PLAN = "0d0c0000-0000-4000-8000-0000000001a1"
const at = (h: number, m: number) => new Date(Date.UTC(2026, 11, 6, h, m)).toISOString()
const channel = (admin: boolean) => ({
  ch_uuid: LAUNCH, ch_name: "launch", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "Ship on Friday", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: admin ? 1 : 0, ch_posts: [], ch_created_by: MAYA, ch_member_count: 8, ch_recording: [],
})
const POSTS = [
  { post_attachments: [], post_reactions: [], post_comment_count: 0, post_comments: [], post_uuid: "0c4a0000-0000-4000-8000-000000000301", post_text: "<p>Staging is green.</p>", post_by: MAYA, post_created_at: at(9, 30) },
]
// Sam's own realtime topic, and a message Maya posts on it (services/mqttService: a post, created).
const OWN = "user/sam"
const POST_MESSAGE = 0
const CREATE = 0

type Tab = { id: string; kind: string; item_id?: string; url?: string; title?: string; locked?: boolean; can_change: boolean }

/**
 * A channel's tabs as business/ConversationTab answers them: every write
 * answers the tabs as they are now. It keeps what each write sent.
 */
class TabsStub {
  sent: { method: string; path: string; body: unknown }[] = []
  private made = 0
  constructor(
    public tabs: Tab[],
    private readonly canAdd: boolean,
    private readonly items: Record<string, string>,
  ) {}

  answer = (url: URL, request: Request) => {
    const method = request.method()
    const rest = url.pathname.slice(url.pathname.indexOf("/tabs") + "/tabs".length)
    const body = (method === "POST" || method === "PATCH" ? request.postDataJSON() : null) as Record<string, unknown> | null
    if (method !== "GET") this.sent.push({ method, path: rest, body })
    const id = decodeURIComponent(rest.slice(1))
    if (method === "POST" && rest === "" && body) {
      const item = String(body.item_id)
      this.tabs.push({ id: `7ab00000-0000-4000-8000-00000000000${++this.made}`, kind: String(body.kind), item_id: item, title: this.items[item], can_change: true })
    } else if (method === "POST" && rest === "/order" && body) {
      this.tabs = (body.ids as string[]).map((i) => this.tabs.find((t) => t.id === i)!)
    } else if (method === "PATCH" && body) {
      // An empty name goes back to the item's title, or a link's site.
      this.tabs = this.tabs.map((t) => (t.id === id ? { ...t, title: String(body.label) || (t.url ? new URL(t.url).host : this.items[t.item_id ?? ""]) } : t))
    } else if (method === "DELETE") {
      this.tabs = this.tabs.filter((t) => t.id !== id)
    }
    return { msg: "ok", data: { tabs: this.tabs, can_add: this.canAdd, max: 20 } }
  }
}

/**
 * Answers these paths (the longest prefix that matches) over what the table
 * server attached: a route set later answers first, and every other call still
 * reaches the table's own answers or the stubbed shell.
 */
async function answerOver(page: Page, testInfo: TestInfo, answers: Record<string, unknown>) {
  const app = new URL(String(testInfo.project.use.baseURL))
  const prefixes = Object.keys(answers).sort((a, b) => b.length - a.length)
  const hit = (url: URL) => prefixes.find((p) => url.pathname.startsWith(p) || url.pathname.includes(p))
  await page.route(
    (url) => url.origin !== app.origin && !!hit(url),
    async (route) => {
      const request = route.request()
      const headers = {
        "access-control-allow-origin": request.headers()["origin"] || app.origin,
        "access-control-allow-credentials": "true",
        "access-control-allow-headers": request.headers()["access-control-request-headers"] || "*",
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      }
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
      const url = new URL(request.url())
      const answer = answers[hit(url)!]
      return route.fulfill({ status: 200, headers, json: await (typeof answer === "function" ? (answer as (u: URL, r: Request) => unknown)(url, request) : answer) })
    },
  )
}

const views = [
  { name: "1280", viewport: { width: 1280, height: 860 }, phone: false },
  { name: "390", viewport: { width: 390, height: 844 }, phone: true },
] as const

/** Picks a tab menu's item; the menu is opened only while it isn't (a press on an open menu's trigger closes it). */
async function pickFromTabMenu(page: Page, press: (l: Locator) => Promise<void>, tabName: string, item: string) {
  // The last menu gone first: one still sliding out would take the press.
  await expect(page.getByRole("menu")).toHaveCount(0)
  await expect(async () => {
    if (!(await page.getByRole("menu").isVisible())) await press(page.getByRole("button", { name: `${tabName} tab options` }))
    await expect(page.getByRole("menuitem", { name: item })).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await press(page.getByRole("menuitem", { name: item }))
}

async function openLaunch(page: Page, testInfo: TestInfo, who: typeof ME, tabs: TabsStub, table: TableServer, { late = 0, posts = POSTS, live = false } = {}) {
  page.on("pageerror", (e) => console.log(`PAGEERROR ${e.message}`))
  await table.attach(page, testInfo, who)
  await answerOver(page, testInfo, {
    // live: Sam holds his own topic, on a broker of the test's own.
    ...(live ? { "/config/mqttConfig": mqttConfig([OWN]) } : {}),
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
    "/user/sidebarNav": { msg: "ok", data: { ...who, user_channels: [channel(who === ME)] } },
    "/user/allUsers": { msg: "ok", users: [ME, MAYA, ADA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: channel(who === ME) },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts, has_more: false } },
    "/conversations/channel/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    // Answered late when asked, as a slow network would.
    [`/conversations/channel/${LAUNCH}/tabs`]: late
      ? async (url: URL, r: Request) => {
          await new Promise((done) => setTimeout(done, late))
          return tabs.answer(url, r)
        }
      : tabs.answer,
    // The workspace search the picker asks (a POST of its words), and the doc a tab shows.
    "/search/unifiedSearch": { msg: "ok", data: { page: [{ type: "doc", doc: { doc_uuid: PLAN, doc_title: "Launch plan" } }], has_more: false } },
    [`/doc/getDocInfo/${PLAN}`]: docInfo({ doc_uuid: PLAN, doc_title: "Launch plan", doc_body: "<p>Shoot on Friday.</p>" }),
    [`/doc/access/${PLAN}`]: { data: { doc_uuid: PLAN, level: "view", owner: false, lock: "", locked: false, can_share: false, can_lock_soft: false, can_lock_hard: false } },
  })
  const broker = live ? (await brokerOn(page)).broker : null
  await page.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText("Staging is green.")).toBeVisible({ timeout: 150_000 })
  if (broker) await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(OWN)
  await tidy(page)
  return broker
}

for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name}, ${scheme}: a doc and a table pinned as tabs show live, move and go; a tab Ada can't open shows no title`, async ({ browser }, testInfo) => {
      test.setTimeout(300_000)
      const options = { baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) }
      const press = (l: Locator) => (view.phone ? l.tap() : l.click())
      const menu = (page: Page, tabName: string, item: string) => pickFromTabMenu(page, press, tabName, item)
      const shot = async (page: Page, what: string) => {
        if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-${what}-${view.name}-${scheme}.png` })
      }

      const table = new TableServer(
        [
          { id: "item", name: "Item", type: "text" },
          { id: "amount", name: "Amount", type: "number" },
        ],
        [
          { item: "Venue", amount: 1200 },
          { item: "Film crew", amount: 800 },
        ],
      )
      table.name = "Launch budget"
      const tabs = new TabsStub([], true, { [PLAN]: "Launch plan", [table.id]: "Launch budget" })
      const context = await browser.newContext(options)
      const page = await context.newPage()
      await openLaunch(page, testInfo, ME, tabs, table)
      const strip = page.getByRole("tablist", { name: "Conversation tabs" })
      await expect(strip.getByRole("tab", { name: "Messages" })).toHaveAttribute("aria-selected", "true")

      // The doc, found by the workspace search; the picker is a sheet on a phone.
      await press(page.getByRole("button", { name: "Add a tab" }))
      const picker = page.getByRole("dialog", { name: "Add a tab" })
      await expect(picker).toBeVisible()
      if (view.phone) {
        await expect(picker).toHaveAttribute("data-v3-sheet", "")
        // Its foot on the screen's, once it has slid up.
        await expect.poll(async () => {
          const box = await picker.boundingBox()
          return Math.round((box?.y ?? 0) + (box?.height ?? 0))
        }).toBe(view.viewport.height)
      }
      // Each way to add fits its pill: its words on one line, at 390 too.
      for (const mode of [/^Find a doc/, /^Add a link/]) {
        await expect(picker.getByRole("radio", { name: mode })).toBeVisible()
        expect(await picker.getByRole("radio", { name: mode }).evaluate((e) => e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth)).toBe(true)
      }
      await picker.getByRole("textbox", { name: "Search" }).fill("launch")
      await shot(page, "picker")
      await press(picker.getByRole("button", { name: /Launch plan/ }))
      await expect(picker).toBeHidden()
      expect(tabs.sent[0]).toEqual({ method: "POST", path: "", body: { kind: "doc", item_id: PLAN } })
      // It opens at once, live, in the messages' place.
      await expect(strip.getByRole("tab", { name: /Launch plan/ })).toHaveAttribute("aria-selected", "true")
      const panel = page.getByRole("region", { name: "Launch plan tab" })
      await expect(panel.getByText("Shoot on Friday.")).toBeVisible({ timeout: 60_000 })
      await expect(page.getByText("Staging is green.")).toBeHidden()

      // The table, from the reader's own tables; the doc pinned already can't be picked twice.
      await press(page.getByRole("button", { name: "Add a tab" }))
      await picker.getByRole("textbox", { name: "Search" }).fill("launch")
      await expect(picker.getByRole("button", { name: /Launch plan/ })).toBeDisabled()
      await press(picker.getByRole("button", { name: /Launch budget/ }))
      await expect(picker).toBeHidden()
      expect(tabs.sent[1]).toEqual({ method: "POST", path: "", body: { kind: "table", item_id: table.id } })
      await expect(page.getByRole("region", { name: "Launch budget tab" }).getByText("Film crew").first()).toBeVisible({ timeout: 60_000 })
      // One head on a table: the embed's own (its name, its link), not the panel's as well.
      await expect(page.getByRole("region", { name: "Launch budget tab" }).getByRole("link", { name: /Open in full/ })).toHaveCount(0)
      await shot(page, "table")

      // Renamed, then moved left: the strip reads in the server's order.
      await menu(page, "Launch budget", "Rename")
      const rename = page.getByRole("dialog", { name: "Rename tab" })
      // Save waits for a change: the title untouched would become the tab's own name.
      await expect(rename.getByRole("textbox", { name: "Tab name" })).toHaveValue("Launch budget")
      await expect(rename.getByRole("button", { name: "Save" })).toBeDisabled()
      await rename.getByRole("textbox", { name: "Tab name" }).fill("Budget")
      await expect(rename.getByRole("button", { name: "Save" })).toBeEnabled()
      await press(rename.getByRole("button", { name: "Save" }))
      await expect(strip.getByRole("tab", { name: /Budget/ })).toHaveAttribute("aria-selected", "true")
      await menu(page, "Budget", "Move left")
      await expect(strip.getByRole("tab")).toHaveText([/Messages/, /Budget/, /Launch plan/])
      expect(tabs.sent.at(-1)).toEqual({ method: "POST", path: "/order", body: { ids: [tabs.tabs[0].id, tabs.tabs[1].id] } })
      expect(tabs.tabs.map((t) => t.kind)).toEqual(["table", "doc"])

      // Removed: Messages again, and the doc's tab stays.
      await menu(page, "Budget", "Remove tab")
      await expect(strip.getByRole("tab")).toHaveText([/Messages/, /Launch plan/])
      await expect(strip.getByRole("tab", { name: "Messages" })).toHaveAttribute("aria-selected", "true")
      await expect(page.getByText("Staging is green.")).toBeVisible()
      expect(tabs.sent.at(-1)?.method).toBe("DELETE")
      await context.close()

      // Ada can read #launch but not the doc pinned there: its kind and a lock, no title; she can't add.
      // Its item's id comes with it, as the server sends it, and she asks for access on the doc's page.
      const theirs = new TabsStub([{ id: "7ab00000-0000-4000-8000-0000000000aa", kind: "doc", item_id: PLAN, locked: true, can_change: false }], false, {})
      const adaContext = await browser.newContext(options)
      const ada = await adaContext.newPage()
      await openLaunch(ada, testInfo, ADA, theirs, table)
      const adaStrip = ada.getByRole("tablist", { name: "Conversation tabs" })
      await press(adaStrip.getByRole("tab", { name: "Private doc" }))
      await expect(ada.getByText("You can't open this doc")).toBeVisible()
      await expect(ada.getByRole("link", { name: "Ask for access" })).toHaveAttribute("href", `/app/doc/${PLAN}`)
      await expect(ada.getByRole("button", { name: "Add a tab" })).toHaveCount(0)
      await expect(ada.getByRole("button", { name: "Private doc tab options" })).toHaveCount(0)
      await shot(ada, "locked")
      await adaContext.close()
    })
  }
}

// An open tab hides the conversation and keeps it mounted (TabsAndPanel): back on
// Messages, the composer and the list are the same nodes, with the draft, the
// place read up to, and a message that came while the tab was open. Forty
// messages, the last one "Staging is green.", so the list scrolls.
for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name}, ${scheme}: back from a tab, the draft, the place and a message that came meanwhile are there`, async ({ browser }, testInfo) => {
      test.setTimeout(300_000)
      const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) })
      const page = await context.newPage()
      const posts = Array.from({ length: 40 }, (_, i) => ({
        ...POSTS[0],
        post_uuid: `0c4a0000-0000-4000-8000-${String(500 + i).padStart(12, "0")}`,
        post_text: i === 39 ? POSTS[0].post_text : `<p>Line ${i + 1} of the launch talk, long enough to wrap once on a phone.</p>`,
        post_created_at: at(8, i),
      }))
      const tabs = new TabsStub([{ id: "7ab00000-0000-4000-8000-000000000001", kind: "doc", item_id: PLAN, title: "Launch plan", can_change: true }], true, {})
      const broker = (await openLaunch(page, testInfo, ME, tabs, new TableServer([{ id: "item", name: "Item", type: "text" }], []), { posts: [...posts].reverse(), live: true }))!
      const strip = page.getByRole("tablist", { name: "Conversation tabs" })
      let said = 0
      const say = (html: string) =>
        broker.publish(OWN, {
          type: POST_MESSAGE,
          data: { type: CREATE, post_uuid: `0c4a0000-0000-4000-8000-${String(600 + ++said).padStart(12, "0")}`, post_channel_uuid: LAUNCH, post_html_text: html, user_uuid: MAYA.user_uuid, user_full_name: MAYA.user_name, post_created_at: new Date().toISOString() },
        })
      // Marked in the page: a node drawn again comes back without its mark.
      const mark = (l: Locator, as: string) => l.evaluate((el, as) => void ((el as unknown as { __mark?: string }).__mark = as), as)
      const markOf = (l: Locator) => l.evaluate((el) => (el as unknown as { __mark?: string }).__mark ?? "drawn again")
      const openTab = async () => {
        await strip.getByRole("tab", { name: /Launch plan/ }).click()
        await expect(page.getByRole("region", { name: "Launch plan tab" }).getByText("Shoot on Friday.")).toBeVisible({ timeout: 60_000 })
      }

      const box = page.locator("[contenteditable='true']").last()
      await box.click()
      await page.keyboard.type("half a thought")
      await expect(box).toContainText("half a thought")
      await mark(box, "composer")
      // The list's own scroller: the nearest box over the last line that scrolls.
      await page.getByText("Staging is green.").evaluate((el) => {
        let n = el.parentElement
        while (n && !(n.scrollHeight > n.clientHeight + 4 && /(auto|scroll)/.test(getComputedStyle(n).overflowY))) n = n.parentElement
        n?.setAttribute("data-e2e-scroller", "")
      })
      const list = page.locator("[data-e2e-scroller]")
      await expect(list).toHaveCount(1)
      await mark(list, "list")

      // At the foot: a message comes while the doc's tab is open.
      await openTab()
      await expect(page.getByText("Staging is green.")).toBeHidden()
      await expect(box).toBeHidden()
      expect(say("<p>Fresh from Maya.</p>")).toBeGreaterThan(0)
      await page.waitForTimeout(3_000)
      await strip.getByRole("tab", { name: "Messages" }).click()
      await expect(box).toBeVisible()
      await expect(box).toContainText("half a thought")
      expect(await markOf(box)).toBe("composer")
      expect(await markOf(list)).toBe("list")
      // The line itself: a live line is also said once by the list's polite announcer.
      await expect(page.getByText("Fresh from Maya.").and(page.locator(":not([data-announcer])"))).toBeVisible({ timeout: 15_000 })

      // Read back up: the place is kept across a tab's visit, and a message that comes meanwhile doesn't move it.
      // The list lands at its end first. Back on Messages it goes to its end, and virtua's scroll there puts it back
      // at the end each time rows measure, until 150 ms pass with none; a reader's own wheel or touch stops that, a
      // script's scroll doesn't, and the rows it brings in measure. Read up inside that window, the place went back
      // to the end (11 runs in 12 on a quick build).
      await page.waitForTimeout(1_000)
      await list.evaluate((el) => el.scrollTo({ top: 300 }))
      await page.waitForTimeout(1_000)
      const before = await list.evaluate((el) => el.scrollTop)
      expect(before).toBeGreaterThan(0)
      await openTab()
      expect(say("<p>Another from Maya.</p>")).toBeGreaterThan(0)
      await page.waitForTimeout(1_500)
      await strip.getByRole("tab", { name: "Messages" }).click()
      await expect(box).toBeVisible()
      await page.waitForTimeout(1_000)
      expect(Math.abs((await list.evaluate((el) => el.scrollTop)) - before)).toBeLessThanOrEqual(8)
      expect(await markOf(list)).toBe("list")
      await expect(box).toContainText("half a thought")
      await context.close()
    })
  }
}

// The strip's room is held from the first frame, so a member's messages never
// move when the strip lands: its tabs answered 300 ms late, at 390 with touch,
// where the messages fill the screen. Watched in the page: where the last
// message is just before the strip comes and once it has, and every layout
// shift (not after a touch) from the strip's coming on. Thirty messages, the
// last one "Staging is green.", so the list is held to its foot.
test("at 390: the strip lands where its room was held, and the messages don't move", async ({ browser }, testInfo) => {
  test.setTimeout(300_000)
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await page.addInitScript(() => {
    const w = window as unknown as { __steady: { shifts: { t: number; v: number }[]; stripAt: number | null; before: number | null; after: number | null } }
    w.__steady = { shifts: [], stripAt: null, before: null, after: null }
    new PerformanceObserver((l) => {
      for (const e of l.getEntries() as unknown as { startTime: number; value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) w.__steady.shifts.push({ t: e.startTime, v: e.value })
    }).observe({ type: "layout-shift", buffered: true })
    const top = () => Array.from(document.querySelectorAll("p")).find((p) => p.textContent === "Staging is green.")?.getBoundingClientRect().top ?? null
    const watch = () => {
      if (document.querySelector("[data-conversation-tabs]")) {
        if (w.__steady.stripAt === null) w.__steady.stripAt = performance.now()
        else w.__steady.after = top()
      } else w.__steady.before = top()
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  })
  const posts = Array.from({ length: 30 }, (_, i) => ({ ...POSTS[0], post_uuid: `0c4a0000-0000-4000-8000-${String(400 + i).padStart(12, "0")}`, post_text: i === 29 ? POSTS[0].post_text : `<p>Line ${i}</p>`, post_created_at: at(9, i) }))
  await openLaunch(page, testInfo, ME, new TabsStub([], true, {}), new TableServer([{ id: "item", name: "Item", type: "text" }], []), { late: 300, posts })
  await expect(page.getByRole("tablist", { name: "Conversation tabs" })).toBeVisible()
  await page.waitForTimeout(1_000)
  const seen = await page.evaluate(() => (window as unknown as { __steady: { shifts: { t: number; v: number }[]; stripAt: number; before: number | null; after: number | null } }).__steady)
  expect(seen.before, "the message was on the page before the strip came").not.toBeNull()
  expect(seen.after).toBe(seen.before)
  expect(seen.shifts.filter((s) => s.t >= seen.stripAt - 50).reduce((sum, s) => sum + s.v, 0)).toBe(0)
  await context.close()
})

// A link tab had no menu (the wZ40r walk, 7 Dec): it couldn't be renamed, moved or removed in the app. It has the
// other tabs' menu beside it now (a sheet at 390), and the link itself still opens in a new window.
for (const view of views) {
  for (const scheme of ["light", "dark"] as const) {
    test(`at ${view.name}, ${scheme}: a link tab is renamed, moved and removed from its menu`, async ({ browser }, testInfo) => {
      test.setTimeout(300_000)
      const options = { baseURL: String(testInfo.project.use.baseURL), viewport: view.viewport, colorScheme: scheme, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) }
      const press = (l: Locator) => (view.phone ? l.tap() : l.click())
      const LINK = "7ab00000-0000-4000-8000-0000000000b1"
      const tabs = new TabsStub(
        [
          { id: "7ab00000-0000-4000-8000-0000000000b0", kind: "doc", item_id: PLAN, title: "Launch plan", can_change: true },
          { id: LINK, kind: "link", url: "https://example.com/rw", title: "example.com", can_change: true },
        ],
        true,
        { [PLAN]: "Launch plan" },
      )
      const context = await browser.newContext(options)
      const page = await context.newPage()
      await openLaunch(page, testInfo, ME, tabs, new TableServer([{ id: "item", name: "Item", type: "text" }], []))
      const strip = page.getByRole("tablist", { name: "Conversation tabs" })
      const link = strip.getByRole("tab", { name: /example\.com/ })
      await expect(link).toHaveAttribute("href", "https://example.com/rw")
      await expect(link).toHaveAttribute("target", "_blank")
      await expect(link).toHaveAttribute("rel", "noopener noreferrer")

      // Its menu: Open link opens it as the tab does; on a phone the menu is a sheet at the screen's foot.
      await press(page.getByRole("button", { name: "example.com tab options" }))
      const menu = page.getByRole("menu")
      await expect(menu.getByRole("menuitem", { name: "Open link" })).toHaveAttribute("target", "_blank")
      if (view.phone) {
        await expect.poll(async () => {
          const box = await menu.boundingBox()
          return Math.round((box?.y ?? 0) + (box?.height ?? 0))
        }).toBeGreaterThanOrEqual(view.viewport.height - 16)
      }
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tabs-link-menu-${view.name}-${scheme}.png` })
      await page.keyboard.press("Escape")

      // Renamed: the server keeps the name, and the strip shows it.
      await pickFromTabMenu(page, press, "example.com", "Rename")
      const rename = page.getByRole("dialog", { name: "Rename tab" })
      await expect(rename).toContainText("Leave it empty to use the link's site.")
      await rename.getByRole("textbox", { name: "Tab name" }).fill("Spec")
      await press(rename.getByRole("button", { name: "Save" }))
      await expect(strip.getByRole("tab", { name: /Spec/ })).toBeVisible()
      expect(tabs.sent.at(-1)).toEqual({ method: "PATCH", path: `/${LINK}`, body: { label: "Spec" } })

      // Moved left, before the doc.
      await pickFromTabMenu(page, press, "Spec", "Move left")
      await expect(strip.getByRole("tab")).toHaveText([/Messages/, /Spec/, /Launch plan/])
      expect(tabs.sent.at(-1)).toEqual({ method: "POST", path: "/order", body: { ids: [LINK, "7ab00000-0000-4000-8000-0000000000b0"] } })

      // Removed; the messages stayed in view all along (a link never opens here).
      await pickFromTabMenu(page, press, "Spec", "Remove tab")
      await expect(strip.getByRole("tab")).toHaveText([/Messages/, /Launch plan/])
      expect(tabs.sent.at(-1)?.method).toBe("DELETE")
      await expect(strip.getByRole("tab", { name: "Messages" })).toHaveAttribute("aria-selected", "true")
      await expect(page.getByText("Staging is green.")).toBeVisible()
      await context.close()
    })
  }
}
