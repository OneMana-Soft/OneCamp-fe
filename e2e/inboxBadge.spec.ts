import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { USERS, collabFor, fakeApp } from "../scripts/fluidity/fakeApp.mjs"
import { boardDoc, boardDocName, boardFixtures, note, ordered } from "../scripts/fluidity/fakeBoard.mjs"
import { CollabRelay } from "./docs/collabRelay"
import { SAM, SHOT_THEMES, brokerOn, docInfo, expectEveryCallAnswered, liveClockNow, mqttConfig, reviewShot, stubBackend } from "./stubbedApp"
import { toastRegion } from "./toasts"

// The Inbox badge (owner's bug, 5 Nov 2026): it stayed on, even on clicking
// Inbox, and nothing in the Inbox said which item it counted. Now the badge is
// the server's count of what the Inbox marks unread: the rows drawn with a dot
// are the number on the badge; opening the Inbox clears it once the server has
// said so, and an answer asked before that (the nav's, as it remounted on the
// click) can't put the old number back (C1); it stays cleared after a reload;
// an item read in its channel lowers it (C7); the Inbox opened in another tab
// clears it here (C6); a live item while the Inbox is open is listed, then
// seen, never left as a 1 beside it (C3); and one that came while the Inbox was
// away keeps its dot, since the Inbox reads its first page before the seen
// write (CR-B11 M2).
//
// The server here keeps the one rule (business/Activity unreadInInbox): an item
// is unread when it is newer than the last look and not read where it is.

const OWN = `user/${SAM.user_uuid}`
// services/mqttService MqttMessageType: Activity, ReadMoved.
const ACTIVITY = 17
const READ_MOVED = 46
/** services/mqttService.ts MqttMessageType.Saved_Item_Due (a Later entry's time came). */
const SAVED_ITEM_DUE = 29
// The real clock, ahead of it: a pin behind it starves the live connection (liveClockNow).
const NOW = liveClockNow()
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString()
const ENG = "c-eng"
const JONAS = { user_uuid: "u-jonas", user_full_name: "Jonas Weber", user_name: "jonas" }
const MAYA = { user_uuid: "u-maya", user_full_name: "Maya Chen", user_name: "maya" }

type Item = { id: string; at: string; by: typeof JONAS; text: string; channel: string; readThere?: boolean; notice?: boolean | Record<string, unknown> }

/** A server that marks and counts its feed by the one rule, and answers when the test lets it. */
function inboxServer() {
  const s = {
    lastLook: minutesAgo(60),
    /** The server's clock: a seen write moves the last look to it. */
    now: NOW.toISOString(),
    items: [
      { id: "p-1", at: minutesAgo(10), by: JONAS, text: "Can you check the rollback steps?", channel: ENG },
      { id: "n-1", at: minutesAgo(20), by: MAYA, text: "", channel: "", notice: true },
      { id: "p-2", at: minutesAgo(30), by: MAYA, text: "The pilot moved to Thursday", channel: "c-ops" },
      { id: "p-0", at: minutesAgo(90), by: JONAS, text: "Last week's notes are up", channel: ENG },
    ] as Item[],
    seenWrites: 0,
    /** While set, the feed answers this many ms after it's asked, with what it knows then. */
    feedDelay: 0,
    /** While set, the seen write waits for it. */
    holdSeen: null as Promise<void> | null,
    /** Set when a seen write answered: answers asked before it wait for it, then answer what they knew. */
    seenAnswered: null as Promise<void> | null,
    lateAnswers: 0,
    /** While set, rows carry the server's keys (what a snooze or a dismissal names). */
    keyed: false,
    /** Keys a snooze has out of every page till its time. */
    snoozed: new Set<string>(),
    /** Keys back from a snooze, unread again till the Inbox is next seen (N2). */
    backUnread: new Set<string>(),
    /** What each /later/save sent, and how many /later/delete came. */
    saves: [] as Record<string, unknown>[],
    deletes: 0,
  }
  const keyOf = (i: Item) => `${i.notice ? "NOTICE" : "MENTION"}|id|${i.id}`
  const listed = () => s.items.filter((i) => !s.snoozed.has(keyOf(i)))
  const unread = (i: Item) => s.backUnread.has(keyOf(i)) || (i.at > s.lastLook && !i.readThere)
  // The server counts to 100 (cheap on every sidebar load); past 99 the app shows 99+.
  const count = () => Math.min(100, listed().filter(unread).length)
  const row = (i: Item) => ({ ...(s.keyed ? { key: keyOf(i) } : {}), ...rowOf(i) })
  const rowOf = (i: Item) =>
    i.notice
      ? {
          activity_type: "NOTICE",
          time: i.at,
          priority: "normal",
          unread: unread(i),
          actor_kind: "person",
          notice: { id: i.id, kind: "doc.shared", resource_kind: "doc", resource_uuid: "d-plan", title: "Q4 launch plan", can_open: true, reason: "subject", actor: i.by, data: { level: "edit" }, created_at: i.at, ...(typeof i.notice === "object" ? i.notice : {}) },
        }
      : {
          activity_type: "MENTION",
          time: i.at,
          priority: "high",
          unread: unread(i),
          actor_kind: "person",
          mention: { mention_created_at: i.at, mention_post: { post_uuid: i.id, post_text: i.text, post_channel: { ch_uuid: i.channel, ch_name: i.channel === ENG ? "engineering" : "ops" }, post_by: i.by } },
        }
  /** An answer asked now with what the server knows now, held past a seen write on its way. */
  const asOfNow = async <T,>(answer: () => T): Promise<T> => {
    const known = answer()
    const pending = s.seenAnswered
    if (pending) {
      await pending
      s.lateAnswers++
    }
    return known
  }
  const answers = {
    "/config/mqttConfig": mqttConfig([OWN]),
    "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
    "/activity/unified": async () => {
      if (s.feedDelay) await new Promise((resolve) => setTimeout(resolve, s.feedDelay))
      return { msg: "ok", data: { has_more: false, activities: listed().map(row) } }
    },
    // A snooze (linear-45): its keys leave every page till its time; a delete is its Undo.
    "/later/save": (_url: URL, request: Request) => {
      const body = request.postDataJSON() as { keys?: string[]; remind_at?: string; link?: string; title?: string }
      s.saves.push(body)
      const keys = [...(body.keys ?? [])].sort()
      for (const k of keys) s.snoozed.add(k)
      return { msg: "ok", data: { id: `s-${s.saves.length}`, item_type: "inbox", item_id: keys[0], keys, link: body.link, title: body.title, remind_at: body.remind_at } }
    },
    "/later/delete": (_url: URL, request: Request) => {
      const { id } = request.postDataJSON() as { id: string }
      s.deletes++
      const save = s.saves[Number(id.slice(2)) - 1] as { keys?: string[] } | undefined
      for (const k of save?.keys ?? []) s.snoozed.delete(k)
      return { msg: "ok" }
    },
    "/later": { msg: "ok", data: { items: [], open: 0, due: 0 } },
    "/activity/unread": () => asOfNow(() => ({ msg: "ok", data: { count: count() } })),
    // Home's other reads, answered empty, so no stub toast lands in a shot.
    "/user/assignedTaskList": { msg: "ok", data: { user_tasks: [] } },
    "/approvals/waiting": { msg: "ok", data: { items: [] } },
    "/event/getEvents": { msg: "ok", data: [] },
    "/project/overview": { msg: "ok", data: { projects: [] } },
    "/work/changes": { msg: "ok", data: { entries: [], cursor: "" } },
    // The sidenav still carries the old number: the app never takes it (C1).
    "/user/sidebarNav": () => asOfNow(() => ({ msg: "ok", data: { user_total_unread_activity_count: count() } })),
    "/activity/seen": async () => {
      s.seenWrites++
      let answered = () => {}
      if (s.holdSeen) s.seenAnswered = new Promise<void>((resolve) => (answered = resolve))
      await s.holdSeen
      s.lastLook = s.now
      s.backUnread.clear()
      const out = { msg: "Marked your Inbox read.", data: { count: count() } }
      // The answers held behind it go once it has landed.
      setTimeout(() => {
        answered()
        s.seenAnswered = null
      }, 150)
      return out
    },
  }
  return { s, count, answers, keyOf }
}

/** Every distinct (title count / tab badge) pair the page shows, sampled every 25 ms from load (CR-538). */
const watchBadge = () => {
  const w = window as unknown as { __seen: string[] }
  w.__seen = []
  let last = ""
  setInterval(() => {
    const t = (document.title.match(/^\((\d+\+?)\)/) || [])[1] || "-"
    const b = Array.from(document.querySelectorAll("[data-tab-badge]")).map((e) => e.textContent).join("|") || "-"
    const v = `${t}/${b}`
    if (v !== last) {
      last = v
      w.__seen.push(v)
    }
  }, 25)
}
const seenOf = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen)
/** Title counts never rise once they fall (no flash of an older, higher number). */
const neverRises = (seen: string[]) => {
  const ns = seen.map((v) => v.split("/")[0]).filter((t) => t !== "-").map((t) => parseInt(t, 10))
  return ns.every((n, i) => i === 0 || n <= ns[i - 1])
}

async function open(page: Page, testInfo: TestInfo, server: ReturnType<typeof inboxServer>) {
  await page.clock.setFixedTime(new Date(NOW.getTime() + 5 * 60_000))
  // Home's orbits turn for minutes on a computer, and a review shot waits for a still page (homeGreeting).
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubBackend(page, testInfo, server.answers)
  const { broker } = await brokerOn(page)
  await page.goto("/app/home", { waitUntil: "domcontentloaded", timeout: 120_000 })
  await expect.poll(() => broker.subscriptions(), { timeout: 60_000 }).toContain(OWN)
  return broker
}

/** The nav's Inbox: the phone's tab bar (hidden where a page owns the bottom edge, as a doc does), or the sidebar's row. */
const inboxTab = (page: Page, phone: boolean, includeHidden = false) =>
  phone ? page.getByRole("navigation", { name: "Primary", includeHidden }).getByRole("link", { name: "Inbox", exact: true, includeHidden }) : page.getByRole("link", { name: /^Inbox(\s*,\s*\S+)?$/ }).first()

async function expectBadge(page: Page, phone: boolean, n: number, includeHidden = false) {
  const tab = inboxTab(page, phone, includeHidden)
  const shown = n > 99 ? "99+" : String(n)
  if (phone) {
    const mark = tab.locator("[data-tab-badge]")
    if (n > 0) await expect(mark).toHaveText(shown, { timeout: 15_000 })
    else await expect(mark).toHaveCount(0, { timeout: 15_000 })
  } else {
    // The row says its count to a screen reader: "Inbox, 3".
    await expect(tab).toHaveAccessibleName(n > 0 ? new RegExp(`^Inbox\\s*,\\s*${shown.replace("+", "\\+")}$`) : "Inbox", { timeout: 15_000 })
  }
  // The tab's title and the favicon read the same number (nothing else is unread here).
  if (n > 0) await expect(page).toHaveTitle(new RegExp(`^\\(${shown.replace("+", "\\+")}\\) `))
  else await expect(page).not.toHaveTitle(/^\(\d/)
  await expect(page.locator("link[data-favicon-dot]")).toHaveCount(n > 0 ? 1 : 0)
}

const rows = (page: Page) => page.locator("[data-feed-row]")
const dotted = (page: Page) => page.locator("[data-feed-row][data-unread]")

/** A row marked read here, as opening it does: its tools show on hover, or in the drawer its Actions opens on a phone. */
async function markRowRead(row: ReturnType<typeof rows>, phone: boolean) {
  if (phone) {
    await row.getByRole("button", { name: "Actions" }).tap()
    await row.page().getByRole("menuitem", { name: "Mark read", exact: true }).tap()
  } else {
    await row.hover()
    await row.getByRole("button", { name: "Mark read" }).click()
  }
}

/**
 * Actions' drawer code coming to a phone: where Actions shows, the rows fetch it ahead as they draw (components/ui/hubRow,
 * Drawer.warm()), so a phone offline still opens it. Its chunk is the one holding hubRowDrawer's
 * '[role="menuitem"]:not([data-disabled])'. Watched from before the page loads; the check it returns passes once that chunk
 * has come and no chunk has been on its way for a second (offlineTasks' panelCode). A test that goes offline before then
 * finds Actions opening nothing: the warm-up was still on its way as the rows came in every run, and failed offline in about
 * 1 of 12 (MAIN 07:31 9 Dec; E2ERACE-1, 9 Dec: ERR_INTERNET_DISCONNECTED each time).
 */
function drawerCode(page: Page) {
  const chunk = (r: { url(): string }) => /\/_next\/static\/.*\.js(\?|$)/.test(r.url())
  let coming = 0
  let last = Date.now()
  let came = false
  page.on("request", (r) => void (chunk(r) && (coming++, (last = Date.now()))))
  const settled = (r: { url(): string }) => void (chunk(r) && (coming--, (last = Date.now())))
  page.on("requestfinished", settled)
  page.on("requestfailed", settled)
  page.on("response", async (r) => {
    if (chunk(r) && (await r.text().catch(() => "")).includes('[role="menuitem"]:not([data-disabled])')) came = true
  })
  return () =>
    expect
      .poll(() => came && coming === 0 && Date.now() - last >= 1_000, { message: "Actions' drawer code came to the phone before it went offline", timeout: 20_000 })
      .toBe(true)
}

/** The nav's Home: the phone's tab bar, or the sidebar's row. */
const homeTab = (page: Page, phone: boolean) =>
  phone ? page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home", exact: true }) : page.getByRole("link", { name: "Home", exact: true }).first()

/** The header's Mark all read on a wide Inbox, or the options menu's (a sheet on a phone). */
async function markAllRead(page: Page, phone: boolean) {
  const press = (l: ReturnType<Page["getByRole"]>) => (phone ? l.tap() : l.click())
  // The options button is always there, shown only where the header is narrow;
  // Mark all read itself comes once the list has said what's unread. Whichever
  // this header shows is waited for: asked at once, a header still drawing read
  // as neither (390, 12:36).
  const options = page.getByRole("button", { name: "Inbox options" })
  const direct = page.getByRole("button", { name: "Mark all read" })
  await expect(options.or(direct).filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 })
  if (!(await options.isVisible())) return press(direct)
  await press(options)
  await press(page.getByRole("menuitem", { name: "Mark all read" }))
}

for (const theme of SHOT_THEMES) {
  for (const [width, phone] of [[1280, false], [390, true]] as const) {
    test.describe(`at ${width}, ${theme}`, () => {
      test.use({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })

      test("the badge is the rows the Inbox marks, clears on opening it, and an answer from before can't bring it back", async ({ page }, testInfo) => {
        const server = inboxServer()
        const broker = await open(page, testInfo, server)
        await expectBadge(page, phone, 3)
        await reviewShot(page, "inbox-badge-count", theme)

        // Opening the Inbox, with its seen write held: the nav's answers from
        // around the click wait behind it, then answer the old number (C1).
        let release = () => {}
        server.s.holdSeen = new Promise<void>((resolve) => (release = resolve))
        if (phone) await inboxTab(page, phone).tap()
        else await inboxTab(page, phone).click()
        await expect(page).toHaveURL(/\/app\/inbox/)
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        // The rows with a dot are the badge's number, and which ones: never the one from before the last look.
        await expect(dotted(page)).toHaveCount(3)
        await expect(rows(page).filter({ hasText: "Last week's notes are up" })).not.toHaveAttribute("data-unread", /.*/)
        await expect.poll(() => server.s.seenWrites).toBe(1)
        // Never a 0 the server didn't confirm.
        await expectBadge(page, phone, 3)

        // A read of the badge asked while the write is on its way (a conversation read in another tab).
        broker.publish(OWN, { type: READ_MOVED, data: { kind: "channel", id: "c-other", unread: 0 } })
        await page.waitForTimeout(300)
        release()
        await expectBadge(page, phone, 0)
        // The old number arrived after the write, and didn't set it.
        await expect.poll(() => server.s.lateAnswers, { timeout: 15_000 }).toBeGreaterThan(0)
        await page.waitForTimeout(500)
        await expectBadge(page, phone, 0)
        await reviewShot(page, "inbox-badge-opened", theme)

        // One of them read here, as opening it does: its dot goes, the others stay.
        server.s.holdSeen = null
        const opened = rows(page).filter({ hasText: "Can you check the rollback steps?" })
        await markRowRead(opened, phone)
        await expect(opened).not.toHaveAttribute("data-unread", /.*/)
        await expect(dotted(page)).toHaveCount(2)

        // The seen write moved the last look, so the server marks nothing unread
        // now. A phone's back to the Inbox and a reload read the first page
        // again: the rows the badge counted and nobody opened keep their dots
        // (CR-B10 M1), and the badge stays cleared.
        if (phone) {
          await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Home", exact: true }).tap()
          await expect(page).toHaveURL(/\/app\/home/)
          await page.goBack()
          await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
          await expect(dotted(page)).toHaveCount(2)
        }
        await page.reload({ waitUntil: "domcontentloaded" })
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await expect(dotted(page)).toHaveCount(2)
        await expect(opened).not.toHaveAttribute("data-unread", /.*/)
        await expect(rows(page).filter({ hasText: "Last week's notes are up" })).not.toHaveAttribute("data-unread", /.*/)
        await expectBadge(page, phone, 0)
        await expectEveryCallAnswered(page)
      })

      test("a folded row snoozes whole (H, or Actions' Snooze… on a phone), Undo brings it back, and at its time it's back unread by the server's count", async ({ page }, testInfo) => {
        const server = inboxServer()
        server.s.keyed = true
        // Maya shared two docs: one folded row, two server keys.
        server.s.items.splice(2, 0, { id: "n-2", at: minutesAgo(25), by: MAYA, text: "", channel: "", notice: { resource_uuid: "d-spec", title: "Pilot spec" } })
        const both = ["NOTICE|id|n-1", "NOTICE|id|n-2"]
        await page.addInitScript(watchBadge)
        const broker = await open(page, testInfo, server)
        await expectBadge(page, phone, 4)
        const press = (l: ReturnType<Page["getByRole"]>) => (phone ? l.tap() : l.click())
        await press(inboxTab(page, phone))
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await expect.poll(() => server.s.seenWrites).toBe(1)
        await expectBadge(page, phone, 0)

        const fold = rows(page).filter({ hasText: "2 docs" })
        const snooze = async () => {
          await expect(fold).toHaveCount(1, { timeout: 15_000 })
          if (phone) {
            await fold.getByRole("button", { name: "Actions" }).tap()
            await page.getByRole("menuitem", { name: "Snooze…" }).tap()
          } else {
            // H on the focused row, as J and K leave it.
            await fold.locator("[data-row-link], button").first().focus()
            await page.keyboard.press("h")
          }
          const picker = page.getByRole("dialog", { name: "Snooze until" })
          await expect(picker).toBeVisible({ timeout: 15_000 })
          return picker
        }
        const picker = await snooze()
        await reviewShot(page, "inbox-snooze-picker", theme)
        await press(picker.getByRole("button", { name: "Snooze", exact: true }))
        await expect.poll(() => server.s.saves.length).toBe(1)
        const sent = server.s.saves[0] as { keys?: string[]; item_id?: string }
        expect([...(sent.keys ?? [])].sort()).toEqual(both)
        expect(sent.item_id).toBeUndefined()
        await expect(rows(page)).toHaveCount(3)
        // ONE toast for the whole row, in words, with Undo.
        const toast = page.locator("li").filter({ hasText: /Snoozed until \S/ })
        await expect(toast).toHaveCount(1)
        await reviewShot(page, "inbox-snoozed", theme)
        await press(toast.getByRole("button", { name: "Undo" }))
        await expect.poll(() => server.s.deletes).toBe(1)
        await expect(rows(page)).toHaveCount(4, { timeout: 15_000 })

        // Snoozed again, then its time comes while Home is open.
        await press((await snooze()).getByRole("button", { name: "Snooze", exact: true }))
        await expect.poll(() => server.s.saves.length).toBe(2)
        await expect(rows(page)).toHaveCount(3)
        await press(homeTab(page, phone))
        await expect(page).toHaveURL(/\/app\/home/)
        await expectBadge(page, phone, 0)
        const before = (await seenOf(page)).length
        for (const k of both) {
          server.s.snoozed.delete(k)
          server.s.backUnread.add(k)
        }
        broker.publish(OWN, { type: SAVED_ITEM_DUE, data: { id: "s-2", item_type: "inbox", keys: both, title: "Maya Chen shared 2 docs with you", link: "/app/inbox" } })
        // The server's count, and never a local +1 on top of it.
        await expectBadge(page, phone, 2)
        await page.waitForTimeout(1000)
        const after = (await seenOf(page)).slice(before).map((v) => parseInt(v.split("/")[0], 10)).filter((n) => !Number.isNaN(n))
        expect(Math.max(...after), `the badge after the due: ${after.join(" ")}`).toBe(2)
        await reviewShot(page, "inbox-snooze-due", theme)
        await press(inboxTab(page, phone))
        await expect(page).toHaveURL(/\/app\/inbox/)
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await expect(fold).toHaveAttribute("data-unread", /.*/)
        await reviewShot(page, "inbox-snooze-back", theme)
        await expectEveryCallAnswered(page)
      })

      // The row the snoozes below act on, and the picker H (or Actions' Snooze… on a phone) opens on it.
      const twoDocs = () => {
        const server = inboxServer()
        server.s.keyed = true
        server.s.items.splice(2, 0, { id: "n-2", at: minutesAgo(25), by: MAYA, text: "", channel: "", notice: { resource_uuid: "d-spec", title: "Pilot spec" } })
        return server
      }
      const pressOn = (l: ReturnType<Page["getByRole"]>) => (phone ? l.tap() : l.click())
      const askSnooze = async (page: Page) => {
        const fold = rows(page).filter({ hasText: "2 docs" })
        await expect(fold).toHaveCount(1, { timeout: 15_000 })
        if (phone) {
          await fold.getByRole("button", { name: "Actions" }).tap()
          await page.getByRole("menuitem", { name: "Snooze…" }).tap()
        } else {
          await fold.locator("[data-row-link], button").first().focus()
          await page.keyboard.press("h")
        }
      }

      // F1 (CR-722): a snooze that came due keeps its open Later entry, so snoozing the row again
      // updates that entry: one toast, the snooze's, and its Undo clears the time, so the row comes back.
      test("snoozing again a row that came back: one toast, and its Undo brings the row back", async ({ page }, testInfo) => {
        const server = twoDocs()
        const past = minutesAgo(15)
        const entry = { id: "s-9", item_type: "inbox", item_id: "NOTICE|id|n-1", keys: ["NOTICE|id|n-1", "NOTICE|id|n-2"], link: "/app/inbox", title: "Maya Chen shared 2 docs with you", context: "Snoozed from Inbox", remind_at: past, reminded_at: past, created_at: minutesAgo(200), updated_at: past }
        const answers = server.answers as Record<string, unknown>
        answers["/later"] = (url: URL) => ({ msg: "ok", data: url.searchParams.get("state") === "done" ? { items: [], open: 1, due: 1 } : { items: [entry], open: 1, due: 1 } })
        const updates: Record<string, unknown>[] = []
        answers["/later/update"] = (_url: URL, request: Request) => {
          const body = request.postDataJSON() as Record<string, unknown>
          updates.push(body)
          for (const k of entry.keys) {
            if (body.remind_at) server.s.snoozed.add(k)
            else server.s.snoozed.delete(k)
          }
          return { msg: "ok", data: { ...entry, remind_at: body.remind_at ?? null } }
        }
        await open(page, testInfo, server)
        await pressOn(inboxTab(page, phone))
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await askSnooze(page)
        const picker = page.getByRole("dialog", { name: "Snooze until" })
        await expect(picker).toBeVisible({ timeout: 15_000 })
        await pressOn(picker.getByRole("button", { name: "Snooze", exact: true }))
        await expect.poll(() => updates.length, { timeout: 15_000 }).toBe(1)
        expect(server.s.saves).toHaveLength(0)
        expect(updates[0].remind_at).toBeTruthy()
        await expect(rows(page)).toHaveCount(3, { timeout: 15_000 })
        const snoozed = page.locator("li").filter({ hasText: /Snoozed until \S/ })
        await expect(snoozed).toHaveCount(1)
        await reviewShot(page, "inbox-resnooze", theme)
        await pressOn(snoozed.getByRole("button", { name: "Undo" }))
        await expect.poll(() => updates.length, { timeout: 15_000 }).toBe(2)
        expect(updates[1].remind_at ?? null).toBeNull()
        await expect(rows(page)).toHaveCount(4, { timeout: 15_000 })
        await expect(page.getByText("Couldn't undo that")).toHaveCount(0)
        await expect(page.getByText(/Reminder set|Reminder removed/)).toHaveCount(0)
        await reviewShot(page, "inbox-resnooze-undo", theme)
      })

      // F2 (CR-722): the first snooze with no network can't fetch the picker's code. The Inbox stays,
      // the words say what to do. Back online: LIVE's next/dynamic offline limit (MAIN 02:2x 3 Dec, V-1791).
      test("the first snooze offline keeps the Inbox and says what to do", async ({ page, context }, testInfo) => {
        // On a phone, Actions' drawer code comes ahead as the rows draw: the network goes once it is in (drawerCode).
        const drawerIn = phone ? drawerCode(page) : null
        await open(page, testInfo, twoDocs())
        await pressOn(inboxTab(page, phone))
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await drawerIn?.()
        await context.setOffline(true)
        await askSnooze(page)
        await expect(toastRegion(page).getByText("Snooze needs a connection the first time", { exact: true })).toBeVisible({ timeout: 15_000 })
        await expect(page.getByText("Something broke on this page")).toHaveCount(0)
        await expect(rows(page)).toHaveCount(4)
        await expect(page.getByRole("dialog", { name: "Snooze until" })).toHaveCount(0)
        await reviewShot(page, "inbox-snooze-offline", theme)
        // The words go first (a toast stays 6 s), so the words below are the next press's own.
        await expect(toastRegion(page).getByText("Snooze needs a connection the first time", { exact: true })).toHaveCount(0, { timeout: 15_000 })
        await context.setOffline(false)
        await askSnooze(page)
        // Back online the press still can't open the picker until reload: LIVE's next/dynamic offline limit, MAIN 02:2x.
        // It says the same words again; V-1791 (C37's retry) opens the picker here and changes these lines.
        await expect(toastRegion(page).getByText("Snooze needs a connection the first time", { exact: true })).toBeVisible({ timeout: 15_000 })
        await expect(page.getByRole("dialog", { name: "Snooze until" })).toHaveCount(0)
        await expect(rows(page)).toHaveCount(4)
      })

      // F3 (CR-722): H is a keyboard triage key. The row it snoozes hands the focus on to the next row
      // (CR-333's hand-off, as Remove from Priority does), so J goes on from there.
      test("after H snoozes the focused row the focus is on the next row, and J goes on from it", async ({ page }, testInfo) => {
        test.skip(phone, "H and J are keys: a phone snoozes from Actions")
        await open(page, testInfo, twoDocs())
        await inboxTab(page, false).click()
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        const at = () => page.evaluate(() => (document.activeElement?.closest("[data-feed-row]")?.textContent || "(no row)").replace(/\s+/g, " "))
        const texts = async () => (await rows(page).allTextContents()).map((t) => t.replace(/\s+/g, " "))
        const before = await texts()
        const i = before.findIndex((t) => t.includes("2 docs"))
        const next = before[i + 1].slice(0, 30)
        await askSnooze(page)
        const picker = page.getByRole("dialog", { name: "Snooze until" })
        await expect(picker).toBeVisible({ timeout: 15_000 })
        await picker.getByRole("button", { name: "Snooze", exact: true }).click()
        await expect(rows(page)).toHaveCount(3, { timeout: 15_000 })
        await expect.poll(at).toContain(next)
        const after = (await texts())[i + 1].slice(0, 30)
        await page.keyboard.press("j")
        await expect.poll(at).toContain(after)
      })

      test("a read elsewhere lowers it, the Inbox opened in another tab clears it, and a live item while it's open is listed, then seen", async ({ page }, testInfo) => {
        const server = inboxServer()
        const broker = await open(page, testInfo, server)
        await expectBadge(page, phone, 3)

        // Jonas's mention read in #engineering, here or on another device (C7).
        server.s.items[0].readThere = true
        broker.publish(OWN, { type: READ_MOVED, data: { kind: "channel", id: ENG, unread: 0 } })
        await expectBadge(page, phone, 2)

        // The Inbox opened in another tab (C6).
        server.s.lastLook = NOW.toISOString()
        broker.publish(OWN, { type: READ_MOVED, data: { kind: "inbox", seen: NOW.toISOString(), unread: 0 } })
        await expectBadge(page, phone, 0)

        // A mention arrives while the Inbox is open (C3): listed with its dot, then seen.
        if (phone) await inboxTab(page, phone).tap()
        else await inboxTab(page, phone).click()
        await expect(rows(page)).toHaveCount(4, { timeout: 30_000 })
        await expect.poll(() => server.s.seenWrites).toBe(1)
        server.s.items.unshift({ id: "p-3", at: new Date(NOW.getTime() + 60_000).toISOString(), by: MAYA, text: "Ship it today?", channel: "c-ops" })
        server.s.now = new Date(NOW.getTime() + 120_000).toISOString()
        broker.publish(OWN, { type: ACTIVITY, data: { user_uuid: SAM.user_uuid, activity: { activity_type: "MENTION" } } })
        const fresh = rows(page).filter({ hasText: "Ship it today?" })
        await expect(fresh).toHaveCount(1, { timeout: 15_000 })
        await expect(fresh).toHaveAttribute("data-unread", /.*/)
        await expect.poll(() => server.s.seenWrites, { timeout: 15_000 }).toBe(2)
        await expectBadge(page, phone, 0)
        await reviewShot(page, "inbox-badge-live", theme)

        // Away from the Inbox, a mention comes with no live message. Back at the
        // Inbox, its first page is read before the seen write, so the mention
        // keeps its dot (CR-B11 M2). The read answers late here: a seen write
        // sent beside it, or with no read at all, would mark the mention read.
        if (phone) await homeTab(page, phone).tap()
        else await homeTab(page, phone).click()
        await expect(page).toHaveURL(/\/app\/home/)
        server.s.items.unshift({ id: "p-4", at: new Date(NOW.getTime() + 180_000).toISOString(), by: JONAS, text: "Is the deck final?", channel: ENG })
        server.s.now = new Date(NOW.getTime() + 240_000).toISOString()
        server.s.feedDelay = 400
        if (phone) await inboxTab(page, phone).tap()
        else await inboxTab(page, phone).click()
        const away = rows(page).filter({ hasText: "Is the deck final?" })
        await expect(away).toHaveAttribute("data-unread", /.*/, { timeout: 15_000 })
        await expect.poll(() => server.s.seenWrites, { timeout: 15_000 }).toBe(3)
        await expect(away).toHaveAttribute("data-unread", /.*/)
        await expectBadge(page, phone, 0)
        await expectEveryCallAnswered(page)
      })

      test("a long Inbox reads 99+ everywhere, and Mark all read takes the dots off what it counted", async ({ page }, testInfo) => {
        const server = inboxServer()
        // 120 mentions since the last look: the server counts to 100.
        server.s.items = Array.from({ length: 120 }, (_, i) => ({
          id: `p-${100 + i}`,
          at: minutesAgo(1 + i / 4),
          by: i % 2 ? MAYA : JONAS,
          text: `Status check ${i + 1}`,
          channel: i % 3 ? ENG : "c-ops",
        }))
        await open(page, testInfo, server)
        await expectBadge(page, phone, 100)
        await reviewShot(page, "inbox-badge-99", theme)

        if (phone) await inboxTab(page, phone).tap()
        else await inboxTab(page, phone).click()
        await expect(dotted(page).first()).toBeVisible({ timeout: 30_000 })
        await expect.poll(() => server.s.seenWrites).toBe(1)
        await expectBadge(page, phone, 0)

        // Mark all read is the Inbox seen too: the dots go, a seen write goes
        // with it, and the badge stays on the server's 0. (Every newer first
        // page is seen as well, so the write is counted by its request.)
        const write = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname.endsWith("/activity/seen"))
        await markAllRead(page, phone)
        await expect(dotted(page)).toHaveCount(0)
        await write
        await expectBadge(page, phone, 0)
        // It offers Undo (UX review A20), which puts the dots back on the same rows; marked again, they go.
        await expect(toastRegion(page).getByText(/^Marked \d+ items read$/)).toBeVisible()
        await reviewShot(page, "inbox-badge-mark-all", theme)
        const undo = toastRegion(page).getByRole("button", { name: "Undo" })
        await (phone ? undo.tap() : undo.click())
        await expect(dotted(page).first()).toBeVisible()
        await markAllRead(page, phone)
        await expect(dotted(page)).toHaveCount(0)
        // And it holds when the first page is read again.
        await page.reload({ waitUntil: "domcontentloaded" })
        await expect(rows(page).first()).toBeVisible({ timeout: 30_000 })
        await expect(dotted(page)).toHaveCount(0)
        await expectBadge(page, phone, 0)
        await expectEveryCallAnswered(page)
      })

      // M6W: opening a doc and reading a thread in it clear their items on the
      // server (M6). The badge used to wait for a live Activity event or its
      // 4-minute timer; it reads the server's count once each write has
      // succeeded, with no reload and no focus change. (Another device sees
      // the drop on its next refresh or focus.)
      test("opening a doc and reading its thread lower it in place", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const DOC = "d0c6a6e0-0000-4000-8000-000000000601"
        const THREAD = "00000000-0000-4000-8000-000000000601"
        const server = inboxServer()
        // Maya's reply in the doc's thread, unread; n-1 is the doc's share.
        server.s.items.push({ id: "t-1", at: minutesAgo(5), by: MAYA, text: "", channel: "", notice: true })
        const item = (id: string) => server.s.items.find((i) => i.id === id)!
        const words = "Can we move the launch to Thursday?"
        const thread = {
          id: THREAD,
          resource_kind: "doc",
          resource_uuid: DOC,
          anchor: { kind: "none" },
          status: "open",
          created_by: MAYA.user_uuid,
          created_at: minutesAgo(5),
          updated_at: minutesAgo(5),
          comments: [{ comment_uuid: `${THREAD}-c1`, thread_id: THREAD, comment_text: `<p>${words}</p>`, comment_by: MAYA, comment_created_at: minutesAgo(5) }],
          participants: [],
          unread: true,
          can_reply: true,
          can_resolve: true,
          can_moderate: true,
        }
        // The view's record waits until the badge has been seen at 4.
        let letViewIn = () => {}
        const viewHeld = new Promise<void>((resolve) => (letViewIn = resolve))
        await stubBackend(page, testInfo, {
          ...server.answers,
          [`/doc/getDocInfo/${DOC}`]: docInfo({ doc_uuid: DOC, doc_title: "Q4 launch plan", doc_body: "<p>Launch on Friday</p>", edit: true }),
          "/auth/token": { data: { token: "e2e-sam" } },
          "/doc/recordView": async () => {
            await viewHeld
            item("n-1").readThere = true
            return { msg: "ok" }
          },
          "/threads": (url: URL, request: { method(): string }) => {
            if (url.pathname === `/threads/${THREAD}/read`) {
              item("t-1").readThere = true
              thread.unread = false
              return { msg: "ok" }
            }
            if (request.method() !== "GET") return { msg: "ok", data: {} }
            return url.pathname === "/threads" ? { msg: "ok", data: { threads: [thread] } } : { msg: "ok", data: thread }
          },
        })
        await brokerOn(page)
        await new CollabRelay().attach(page, SAM.user_full_name)
        await page.goto(`/app/doc/${DOC}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await expect(page.locator('.doc-editor .ProseMirror[contenteditable="true"]')).toBeVisible({ timeout: 60_000 })
        await expectBadge(page, phone, 4, phone)

        letViewIn()
        await expectBadge(page, phone, 3, phone)

        const press = (l: ReturnType<Page["getByRole"]>) => (phone ? l.tap() : l.click())
        if (phone) {
          await press(page.getByRole("button", { name: "Document options" }))
          await press(page.getByRole("button", { name: "Comments" }).or(page.getByRole("menuitem", { name: "Comments" })).first())
          await page.getByText(words).first().tap()
        } else {
          await press(page.getByRole("button", { name: /^Comments, / }))
        }
        await expect.poll(() => thread.unread, { timeout: 30_000 }).toBe(false)
        await expectBadge(page, phone, 2, phone)
      })

      // NOTIF M9: a call that rang Sam and ended before Sam came is in the
      // Inbox: who rang, where, why it reached Sam, and it opens that channel.
      // One in a channel Sam has since left opens nothing (its read check said
      // no: can_open false), and a notice short of its fields still draws.
      test("a missed call says who rang where and why, and opens its channel; one in a place left behind opens nothing", async ({ page }, testInfo) => {
        const server = inboxServer()
        const missed = (id: string, at: number, extra: Record<string, unknown>) =>
          server.s.items.push({
            id,
            at: minutesAgo(at),
            by: JONAS,
            text: "",
            channel: "",
            notice: { kind: "call.missed", resource_kind: "channel", data: { session: `s-${id}`, by: JONAS.user_uuid, seconds: "95" }, ...extra },
          })
        missed("call-1", 2, { resource_uuid: ENG, title: "engineering" })
        missed("call-2", 4, { resource_uuid: "c-left", title: undefined, can_open: false, data: undefined })
        await open(page, testInfo, server)
        await expectBadge(page, phone, 5)
        if (phone) await inboxTab(page, phone).tap()
        else await inboxTab(page, phone).click()
        await expect(page).toHaveURL(/\/app\/inbox/)
        await expect(rows(page)).toHaveCount(6, { timeout: 30_000 })

        const call = rows(page).filter({ hasText: "rang you in #engineering" })
        // A card names its person as everywhere else (lib/personName displayNameOf: the display name first).
        await expect(call).toContainText(`${JONAS.user_name} rang you in #engineering`)
        // Why it is in the Inbox, whole on its one line at 390 (CR-558 F1).
        if (phone) expect(await call.locator("[data-hub-second]").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
        const gone = rows(page).filter({ hasText: "rang you in a conversation you can't open" })
        await expect(gone).toHaveCount(1)
        await expect(rows(page).filter({ hasText: /\bundefined\b|\bnull\b/ })).toHaveCount(0)
        // The one left behind has no way in; the other opens its channel, at a thumb's size on a phone.
        await expect(gone.locator("[data-row-link]")).toHaveCount(0)
        const link = call.locator("[data-row-link]")
        await expect(link).toHaveAttribute("href", `/app/channel/${ENG}`)
        if (phone) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44)
        await reviewShot(page, "missed-call-inbox", theme)

        if (phone) await link.tap()
        else await link.click()
        await expect(page).toHaveURL(new RegExp(`/app/channel/${ENG}$`), { timeout: 30_000 })
      })

      // V-1401: an Inbox item read where it lives, on another device, moves no
      // last look (seen ""); the badge reads the server's count again in place.
      test("an Inbox item read on another device lowers it in place, with no reload", async ({ page }, testInfo) => {
        const server = inboxServer()
        const broker = await open(page, testInfo, server)
        await expectBadge(page, phone, 3)
        await page.evaluate(() => void ((window as unknown as { __stay?: number }).__stay = 1))

        server.s.items.find((i) => i.id === "n-1")!.readThere = true
        broker.publish(OWN, { type: READ_MOVED, data: { kind: "inbox", seen: "", unread: 0 } })
        await expectBadge(page, phone, 2)
        expect(await page.evaluate(() => (window as unknown as { __stay?: number }).__stay), "no reload").toBe(1)
        await expectEveryCallAnswered(page)
      })

      // CR-538: opening a board records the view (M6), then the badge reads the
      // server's count once, never flashing an older, higher number.
      test("opening a board lowers it in place", async ({ page }) => {
        test.setTimeout(180_000)
        const BOARD = "b0a4d000-0000-4000-8000-0000000538a1"
        const levels = { sam: "edit", vic: "view" }
        const boards = [{ uuid: BOARD, title: "Q4 launch", levels, update: boardDoc(ordered([...note("n0", 120, 160, "Q4 launch notes")])) }]
        const collab = collabFor(boards.map((b) => ({ id: boardDocName(b.uuid), update: b.update, levels })))
        let count = 2
        const log: string[] = []
        await page.addInitScript(() => {
          try {
            localStorage.setItem("oc_keys_tip_seen", "1")
          } catch {
            /* the tip shows; nothing here reads it */
          }
        })
        await page.addInitScript(watchBadge)
        await fakeApp(page.context(), {
          app: String(test.info().project.use.baseURL),
          user: USERS.sam,
          docs: [],
          collab,
          delays: { "board/recordView$": 2500 },
          fixtures: [
            [/\/activity\/unread$/, () => {
              log.push(`unread:${count}`)
              return { msg: "ok", data: { count } }
            }],
            [/\/board\/recordView$/, () => {
              log.push("record")
              count = 1
              return { msg: "ok" }
            }],
            ...boardFixtures(boards, USERS.sam, USERS.sam),
          ],
        })
        await page.goto(`/app/board/${BOARD}`)
        await expect(page.locator(".excalidraw canvas.interactive")).toBeVisible({ timeout: 60_000 })
        await expect(page).toHaveTitle(/^\(1\) /, { timeout: 20_000 })
        await page.waitForTimeout(1500)
        await reviewShot(page, "inbox-badge-board", theme)
        const seen = await seenOf(page)
        const r = log.indexOf("record")
        expect.soft(log.filter((e) => e === "record"), "one recordView per open").toHaveLength(1)
        expect.soft(log.slice(0, r).some((e) => e === "unread:2"), "the badge read 2 before the view").toBe(true)
        expect.soft(log.slice(r + 1).filter((e) => e.startsWith("unread:")), "one recount after the view").toEqual(["unread:1"])
        expect.soft(neverRises(seen), `the count never rises: ${seen.join(" ")}`).toBe(true)
      })
    })
  }
}
