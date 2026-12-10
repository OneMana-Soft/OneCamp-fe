import { expect, test, type Locator, type Page, type Request } from "@playwright/test"

import { LAUNCH, POST, VIEWS, channel, openChannel, type View } from "./channelPage"
import { SAM, reviewShot, withStatus } from "./stubbedApp"

// Quiet channels (slack-02 B2), in a real browser against a stubbed server: a
// workspace admin keeps #launch active from its details, turns on the rule in
// Admin > General and sets its days, told before each save what the next
// daily run would archive at them (the stub previews exactly what its pass
// would choose); the day's pass (the server's job, played
// here by `pass()` over the stub's channels exactly as the job chooses them)
// archives #old-launch, which nobody has written in, with its line, and
// leaves the kept #launch as it was. A channel admin who isn't a workspace
// admin sees no Keep active. At 1280 with a mouse and 390 by touch, light and
// dark.

const QUIET = "0c4a0000-0000-4000-8000-0000000000f6"
const ADMIN = { ...SAM, uid: "0x99", user_profile_object_key: "", user_is_admin: true }
const BOT = { user_uuid: "0c4a0000-0000-4000-8000-0000000000b0", user_name: "OneCamp", user_full_name: "OneCamp", uid: "0xb0", user_profile_object_key: "", is_bot: true }
const LIVE = "0001-01-01T00:00:00Z"
// The day the pass runs: both channels have been quiet for longer than the days chosen.
const PASS_AT = Date.UTC(2027, 2, 1)
const OLD_POST = { ...POST, post_uuid: "0c4a0000-0000-4000-8000-000000000601", post_text: "<p>Dates are locked.</p>", post_created_at: "2026-07-02T10:00:00Z" }
const LINE = (days: number) => `Archived automatically: no messages for ${days} days. Its admins or a workspace admin can restore it.`
const BANNER = "This channel is archived. You can read it, but not post in it."

/** The stubbed server: the rule, which channels are kept, and the pass that archives the quiet ones. */
function server() {
  const state = { days: 0, kept: new Set<string>(), archived: new Map<string, number>(), sent: [] as string[], previews: [] as number[] }
  const chans: Record<string, { info: typeof channel; posts: (typeof POST)[] }> = {
    [LAUNCH]: { info: channel, posts: [POST] },
    [QUIET]: { info: { ...channel, ch_uuid: QUIET, ch_name: "old-launch", ch_about: "The summer launch" }, posts: [OLD_POST] },
  }
  const infoOf = (id: string) => ({
    ...chans[id].info,
    ch_idle_exempt: state.kept.has(id),
    ch_deleted_at: state.archived.has(id) ? new Date(PASS_AT).toISOString() : LIVE,
  })
  const postsOf = (id: string) => {
    const days = state.archived.get(id)
    if (days === undefined) return chans[id].posts
    const line = { ...POST, post_uuid: `${id.slice(0, -3)}701`, post_text: `<p>${LINE(days)}</p>`, post_by: BOT, post_created_at: new Date(PASS_AT).toISOString(),
      post_kind: "system", post_system: JSON.stringify({ kind: "channel.archived", actor: BOT.user_uuid, idle_days: String(days) }) }
    return [...chans[id].posts, line]
  }
  const rule = () => ({ msg: "ok", data: { days: state.days, min_days: 30, max_days: 3650, exempt: [...state.kept].map((id) => ({ ch_uuid: id, ch_name: chans[id].info.ch_name, ch_private: false })), hidden: 0 } })
  const keep = (id: string) => (url: URL, request: Request) => {
    state.sent.push(`${request.method()} ${url.pathname} ${request.postData()}`)
    const exempt = (request.postDataJSON() as { exempt: boolean }).exempt
    if (exempt) state.kept.add(id)
    else state.kept.delete(id)
    return { msg: "ok", data: { exempt } }
  }
  /** The channels a pass at `days` would archive: live, not kept, no message within the days. */
  const due = (days: number) =>
    Object.keys(chans).filter((id) => {
      const last = Math.max(...chans[id].posts.map((p) => Date.parse(p.post_created_at)))
      return !state.kept.has(id) && !state.archived.has(id) && PASS_AT - last >= days * 86_400_000
    })
  /** The day's pass, as business/Channel ArchiveIdleChannels chooses: on, live, not kept, no message within the days. */
  const pass = () => {
    if (state.days === 0) return []
    const done = due(state.days)
    for (const id of done) state.archived.set(id, state.days)
    return done.map((id) => chans[id].info.ch_name)
  }
  /** The preview at `days`, as business/Channel PreviewIdleArchive answers it: what the pass would archive, the public ones named. */
  const preview = (days: number) => {
    state.previews.push(days)
    const ids = due(days)
    return { msg: "ok", data: { days, count: ids.length, more: false, named: ids.map((id) => chans[id].info.ch_name).sort() } }
  }
  const answers = (who: object) => ({
    "/user/profile": { msg: "ok", data: who },
    "/user/sidebarNav": { msg: "ok", data: { ...who, user_channels: [infoOf(LAUNCH), infoOf(QUIET)] } },
    "/admin/channel-idle-archive": (url: URL, request: Request) => {
      if (request.method() !== "POST") {
        const asked = url.searchParams.get("preview_days")
        return asked === null ? rule() : preview(Number(asked))
      }
      state.sent.push(`POST ${url.pathname} ${request.postData()}`)
      const days = (request.postDataJSON() as { days: number }).days
      if (days !== 0 && (days < 30 || days > 3650)) return withStatus(400, { code: "idle_days_range", msg: "Choose between 30 and 3,650 days." })
      state.days = days
      return rule()
    },
    "/admin/settings": { msg: "ok", data: { read_receipts_enabled: true } },
    "/admin/default-channels": { msg: "ok", data: { channels: [{ ch_uuid: LAUNCH, ch_name: "launch" }], chosen: false, available: [{ ch_uuid: LAUNCH, ch_name: "launch" }] } },
    "/admin/policies": { msg: "ok", data: [] },
    ...Object.fromEntries(Object.keys(chans).flatMap((id) => [
      [`/ch/channelBasicInfo/${id}`, () => ({ msg: "ok", channel_info: infoOf(id) })],
      [`/po/latestPosts/${id}`, () => ({ msg: "ok", data: { posts: [...postsOf(id)].reverse(), has_more: false } })],
      [`/ch/channelInfoWithMemberAdminFlag/${id}`, () => ({ msg: "ok", channel_info: { ...infoOf(id), ch_members: [ADMIN] } })],
      [`/ch/${id}/idle-exempt`, keep(id)],
      [`/ch/${id}/mention-agents`, { users: [] }],
      [`/ch/${id}/ai-teammates`, { msg: "ok", data: [] }],
      [`/ch/${id}/ai-budget`, { msg: "ok", data: { max_daily_tokens: 0, tokens_today: 0 } }],
      [`/conversations/channel/${id}/broadcasts`, { msg: "ok", data: { members_may: true, own: false, manages: true } }],
    ])),
    "/ai/models": { msg: "ok", data: { models: [] } },
    "/user/usersListNotBelongToChannelId": { msg: "ok", users: [] },
    "/guest/links": { msg: "ok", data: [] },
    "/user/preferences": { msg: "ok", data: {} },
  })
  return { state, pass, answers }
}

const press = (view: View, target: Locator) => (view.phone ? target.tap() : target.click())

async function openDetails(tab: Page, view: View) {
  if (view.phone) {
    await tab.getByRole("button", { name: "Channel options" }).click()
    await tab.getByRole("button", { name: "Details and members" }).click()
  } else {
    await tab.getByRole("button", { name: "Channel details" }).click()
  }
  // Both people here manage #launch, so its details open with Settings.
  await expect(tab.getByRole("region", { name: "Settings" })).toBeVisible({ timeout: 30_000 })
}

async function noSideScroll(tab: Page, view: View) {
  expect(await tab.evaluate(() => document.documentElement.scrollWidth), "nothing runs off the side").toBeLessThanOrEqual(view.viewport.width)
}

for (const view of VIEWS) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`quiet channels at ${view.name}, ${scheme}`, () => {
      test("an admin keeps one channel, turns the rule on, and the day's pass archives only the quiet one, with its line", async ({ browser }, testInfo) => {
        test.setTimeout(420_000)
        const srv = server()
        const tab = await openChannel(browser, testInfo, view, scheme, () => srv.answers(ADMIN))

        // Keep #launch active from its details.
        await openDetails(tab, view)
        const keepSwitch = tab.getByRole("region", { name: "Settings" }).getByRole("switch", { name: "Keep active" })
        await keepSwitch.scrollIntoViewIfNeeded()
        await expect(keepSwitch).toHaveAttribute("aria-checked", "false")
        await press(view, keepSwitch)
        await expect(keepSwitch).toHaveAttribute("aria-checked", "true")
        await expect(tab.getByText("Never archived for being quiet, whatever the workspace's rule.")).toBeVisible()
        expect(srv.state.sent).toEqual([`POST /ch/${LAUNCH}/idle-exempt {"exempt":true}`])
        await noSideScroll(tab, view)
        await reviewShot(tab, "b2-keep-active", scheme)

        // Admin > General: the rule is off, and the card says what turning it
        // on would archive; on, at 90 days; 300 typed is counted, not saved;
        // then 60.
        await tab.goto("/app/admin?tab=settings", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const card = tab.locator("#general-quiet-channels")
        const sw = card.getByRole("switch", { name: "Archive quiet channels" })
        await expect(sw).toHaveAttribute("aria-checked", "false", { timeout: 120_000 })
        // At 1280 the "On this page" rail names it, right after where new members start.
        if (!view.phone) await expect(tab.getByRole("navigation", { name: "On this page" }).locator('li:has([data-jump="general-channels"]) + li [data-jump="general-quiet-channels"]')).toHaveText("Quiet channels")
        await sw.scrollIntoViewIfNeeded()
        await expect(card.getByRole("list", { name: "Channels kept active" }).getByRole("listitem")).toHaveText(["launchStop keeping"])
        const forecast = card.getByRole("status", { name: "What the next daily run would archive" })
        await expect(forecast).toHaveText("At 90 days, 1 channel would be archived on the next daily run.#old-launch.")
        expect(srv.state.sent.slice(1), "a preview saves nothing").toEqual([])
        await noSideScroll(tab, view)
        await reviewShot(tab, "b2-quiet-preview", scheme)
        await press(view, sw)
        await expect(sw).toHaveAttribute("aria-checked", "true")
        const days = card.getByRole("spinbutton", { name: "Days without a message" })
        await expect(days).toHaveValue("90")
        await days.fill("300")
        await expect(forecast).toHaveText("At 300 days, no channel would be archived on the next daily run.")
        await days.fill("10")
        await days.press("Enter")
        await expect(card.getByText("Choose between 30 and 3,650 days.")).toBeVisible()
        await expect(forecast, "no preview for days it can't save").toHaveCount(0)
        await days.fill("60")
        await days.press("Enter")
        await expect(card.getByText("After 60 days without a message, checked once a day.")).toBeVisible()
        await expect(forecast).toHaveText("At 60 days, 1 channel would be archived on the next daily run.#old-launch.")
        expect(srv.state.previews).toEqual(expect.arrayContaining([90, 300, 60]))
        expect(srv.state.previews, "days out of range are never asked").not.toContain(10)
        expect(srv.state.sent.slice(1)).toEqual(["POST /admin/channel-idle-archive {\"days\":90}", "POST /admin/channel-idle-archive {\"days\":60}"])
        await noSideScroll(tab, view)
        await reviewShot(tab, "b2-quiet-channels-card", scheme)

        // The day's pass: #old-launch goes, the kept #launch stays.
        expect(srv.pass()).toEqual(["old-launch"])
        await tab.goto(`/app/channel/${QUIET}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await expect(tab.getByText("Dates are locked.")).toBeVisible({ timeout: 150_000 })
        await expect(tab.getByText(LINE(60))).toBeVisible()
        await expect(tab.getByText(BANNER)).toBeVisible()
        await noSideScroll(tab, view)
        await reviewShot(tab, "b2-archived-line", scheme)

        await tab.goto(`/app/channel/${LAUNCH}`, { waitUntil: "domcontentloaded", timeout: 120_000 })
        await expect(tab.getByText("Staging is green.")).toBeVisible({ timeout: 150_000 })
        await expect(tab.getByText(BANNER)).toHaveCount(0)
        await expect(tab.getByText(/Archived automatically/)).toHaveCount(0)
        expect(srv.pass(), "a second pass archives nothing").toEqual([])
        await tab.context().close()
      })

      test("a channel admin who isn't a workspace admin sees no Keep active", async ({ browser }, testInfo) => {
        test.setTimeout(300_000)
        const srv = server()
        const tab = await openChannel(browser, testInfo, view, scheme, () => srv.answers({ ...SAM, uid: "0x99", user_profile_object_key: "" }))
        await openDetails(tab, view)
        // They manage the channel, so its Settings are theirs; keeping it out of the workspace's rule isn't.
        await expect(tab.getByRole("region", { name: "Settings" }).getByRole("switch", { name: "Announcement channel" })).toBeVisible()
        await expect(tab.getByRole("switch", { name: "Keep active" })).toHaveCount(0)
        await expect(tab.getByText("Keep active", { exact: true })).toHaveCount(0)
        await reviewShot(tab, "b2-no-keep-active", scheme)
        expect(srv.state.sent).toEqual([])
        await tab.context().close()
      })
    })
  }
}
