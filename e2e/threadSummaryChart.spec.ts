import { expect, test, type Browser, type BrowserContext, type Locator, type Page, type TestInfo } from "@playwright/test"
import { AI_ON, AI_READS, reviewShot, SAM, stubBackend, tidy } from "./stubbedApp"

// A CHART IN A THREAD'S SUMMARY (V-1303), in a real browser with no backend,
// at 1280 by mouse and at 390 by touch. A thread's page shows AI text (its
// "Summarise thread"), so it once carried the chart's spec reader with its
// first screen; now the chart's own chunk reads the spec and draws it, when an
// answer has one (app/firstLoad.test.ts, "an AI answer's chart"). A spec that
// isn't a chart draws as its plain code block. A chart whose code can't come
// says so in its own place, and Try again draws it once the connection is back.
const MAYA = { user_uuid: "5b1d7c2e-8f3a-4d6b-9e0c-1a2b3c4d5e6f", user_name: "maya", user_full_name: "Maya Chen", user_email_id: "maya@example.com" }
const LAUNCH = "0c4a0000-0000-4000-8000-0000000000f1"
const at = (h: number, m: number) => new Date(Date.UTC(2026, 9, 23, h, m)).toISOString()
const uuid = (n: number) => `0c4a0000-0000-4000-8000-${String(n).padStart(12, "0")}`
const reply = (i: number, by: typeof SAM | typeof MAYA, text: string) => ({
  comment_uuid: uuid(100 + i), comment_created_at: at(11, i), comment_by: by,
  comment_text: `<p>${text}</p>`, comment_reactions: [], comment_attachments: [],
})
// Four replies: a thread that long offers its summary (components/mobilePost).
const REPLIES = [
  reply(0, MAYA, "Banner copy is ready."),
  reply(1, SAM, "Rollout window confirmed."),
  reply(2, MAYA, "Status page drafted."),
  reply(3, SAM, "Support is briefed."),
]
const ROOT = {
  post_uuid: uuid(99), post_text: "<p>Launch moved to 10:30.</p>", post_by: SAM, post_created_at: at(10, 59),
  post_attachments: [], post_reactions: [], post_comment_count: REPLIES.length, post_comments: REPLIES,
}
const channel = {
  ch_uuid: LAUNCH, ch_name: "launch", ch_icon: "", ch_private: false, ch_is_user_fav: false, ch_about: "", ch_call_active: false,
  unread_post_count: 0, ch_created_at: at(8, 0), ch_is_member: true, ch_is_admin: 0, ch_posts: [], ch_created_by: MAYA, ch_member_count: 3, ch_recording: [],
}
const CHART = JSON.stringify({ type: "bar", title: "Replies by person", labels: ["Maya", "Sam"], series: [{ name: "Replies", values: [2, 2] }] })
const SUMMARY = ["The launch moved to 10:30, and everything is ready.", "```chart", CHART, "```", "```chart", "not a chart", "```", "Support is briefed."].join("\n")

const DEVICES = [
  { name: "at 390 by touch", tag: "390", options: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { name: "at 1280 by mouse", tag: "1280", options: { viewport: { width: 1280, height: 800 } } },
] as const

/** The thread's page, signed in as Sam, with the AI on and its summary answered. */
async function openThread(browser: Browser, testInfo: TestInfo, device: (typeof DEVICES)[number], scheme: "light" | "dark", before?: (context: BrowserContext) => Promise<unknown>) {
  const context = await browser.newContext({ baseURL: String(testInfo.project.use.baseURL), ...device.options, colorScheme: scheme })
  if (before) await before(context)
  const page = await context.newPage()
  await stubBackend(page, testInfo, {
    ...AI_ON,
    ...AI_READS,
    "/ai/doc/complete": { msg: "ok", data: { result: SUMMARY, action: "summarize", provider: "test" } },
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
    "/user/allUsers": { msg: "ok", users: [SAM, MAYA] },
    [`/ch/${LAUNCH}/mention-agents`]: { users: [] },
    [`/ch/channelBasicInfo/${LAUNCH}`]: { msg: "ok", channel_info: channel },
    [`/po/latestPosts/${LAUNCH}`]: { msg: "ok", data: { posts: [ROOT], has_more: false } },
    // The phone's thread page reads its post and the ones after it here; until that answers, its replies stay on the skeleton.
    [`/po/newPostsIncludingCurrent/${LAUNCH}/${ROOT.post_uuid}`]: { msg: "ok", data: { posts: [ROOT], has_more: false } },
    // ...and the agents at work on the thread (AgentWorkStrip): none here.
    "/ai/agent-work/for/": { msg: "ok", data: [] },
    [`/po/allComments/${ROOT.post_uuid}`]: { msg: "ok", data: { ...ROOT, post_channel: { ch_uuid: LAUNCH, ch_name: "launch" } } },
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/chat-threads": { msg: "ok", data: { threads: [], unread: 0 } },
    "/activity/unified": { msg: "ok", data: { activities: [], has_more: false } },
    "/me/keywords": { msg: "ok", data: [] },
    "/conversations/": { msg: "ok", data: { pins: [], can_pin: true, max: 100 } },
    "/later": { msg: "ok", data: [] },
    [`/user/profile/${MAYA.user_uuid}`]: { msg: "ok", data: MAYA },
    "/dm/": { msg: "ok", data: [] },
  })
  await page.goto(`/app/channel/${LAUNCH}/${ROOT.post_uuid}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect(page.getByText("Support is briefed.").first()).toBeVisible({ timeout: 60_000 })
  await tidy(page)
  return { context, page }
}

const press = (device: (typeof DEVICES)[number], target: Locator) => (device.tag === "390" ? target.tap() : target.click())
// The summary's card: the deepest box holding its heading and its last line (the heading's own row holds only the heading).
const summaryOf = (page: Page) =>
  page.locator("div").filter({ has: page.getByText("Thread summary", { exact: true }) }).filter({ has: page.getByText("Support is briefed.", { exact: true }) }).last()

for (const device of DEVICES) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${device.name} (${scheme}), a thread's summary draws its chart, and a spec that isn't a chart as its code`, async ({ browser }, testInfo) => {
      test.setTimeout(180_000)
      // The chart's code is a chunk of its own: no chunk the page loads carries it before the summary has a chart.
      const chartChunks: string[] = []
      let summarised = false
      const { context, page } = await openThread(browser, testInfo, device, scheme, (context) =>
        context.route("**/_next/static/chunks/*.js", async (route) => {
          const response = await route.fetch()
          const body = await response.text()
          if (body.includes("data-chart-tip")) chartChunks.push(`${summarised ? "after" : "before"} ${route.request().url()}`)
          return route.fulfill({ response, body })
        }),
      )
      expect(chartChunks).toEqual([])
      summarised = true
      await press(device, page.getByRole("button", { name: "Summarise thread" }))
      const chart = page.getByRole("img", { name: "Replies by person" })
      await expect(chart).toBeVisible({ timeout: 30_000 })
      expect(chartChunks.every((c) => c.startsWith("after "))).toBe(true)
      expect(chartChunks.length).toBeGreaterThan(0)
      // The fence that isn't a chart is its plain code block, and the rest of the summary stays.
      const summary = summaryOf(page)
      await expect(summary.getByText("not a chart")).toBeVisible()
      await expect(summary.getByText("The launch moved to 10:30, and everything is ready.")).toBeVisible()
      await expect(page.locator("[data-block-room]")).toHaveCount(0)
      await expect(page.locator("[data-block-failed]")).toHaveCount(0)
      await chart.scrollIntoViewIfNeeded()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
      await reviewShot(page, `thread-summary-chart-${device.tag}`, scheme)
      // A chunk still in flight would read its response after the context is gone.
      await context.unrouteAll({ behavior: "ignoreErrors" })
      await context.close()
    })
  }

  test(`${device.name}, a summary's chart whose code can't come says so in its place, and Try again draws it`, async ({ browser }, testInfo) => {
    test.setTimeout(180_000)
    // The chunk that carries the chart fails on every request, its recovery probe too, while held.
    let lost: string | undefined
    let holding = true
    const { context, page } = await openThread(browser, testInfo, device, "light", (context) =>
      context.route("**/_next/static/chunks/*.js", async (route) => {
        // Then the connection is back: no response is read here that could outlive the page.
        if (!holding) return route.fallback()
        if (route.request().url() === lost) return route.abort("internetdisconnected")
        const response = await route.fetch()
        const body = await response.text()
        if (body.includes("data-chart-tip")) {
          lost = route.request().url()
          return route.abort("internetdisconnected")
        }
        return route.fulfill({ response, body })
      }),
    )
    await press(device, page.getByRole("button", { name: "Summarise thread" }))
    // Both fences wait for the chart's code, which reads them: each says so in its own place, and the rest stays.
    const failed = page.locator("[data-block-failed]")
    await expect(failed).toHaveCount(2, { timeout: 30_000 })
    await expect(failed.first()).toContainText("Couldn't load this chart. Check your connection, then try again.")
    expect(lost).toBeTruthy()
    await expect(summaryOf(page).getByText("Support is briefed.")).toBeVisible()
    await expect(page.getByRole("img", { name: "Replies by person" })).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
    // Each failed row wraps its words inside the summary's card, Try again with them: a row as wide as its words ran past the
    // card's edge (a pane that clips it keeps the page's width), and with no "online" event Try again is the only way back.
    const card = await summaryOf(page).boundingBox()
    const width = page.viewportSize()?.width ?? 0
    for (const row of await failed.all()) {
      const again = await row.getByRole("button", { name: "Try again" }).boundingBox()
      const right = again ? again.x + again.width : Infinity
      expect(card && again ? [again.x >= card.x - 1, right <= card.x + card.width + 1, right <= width] : "no box").toEqual([true, true, true])
    }
    await reviewShot(page, `thread-summary-chart-failed-${device.tag}`, "light")
    holding = false
    await press(device, failed.first().getByRole("button", { name: "Try again" }))
    await expect(page.getByRole("img", { name: "Replies by person" })).toBeVisible({ timeout: 30_000 })
    await expect(failed).toHaveCount(0)
    await expect(summaryOf(page).getByText("not a chart")).toBeVisible()
    await context.close()
  })
}
