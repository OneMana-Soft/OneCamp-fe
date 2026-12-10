import { expect, test, type Page, type Request, type TestInfo } from "@playwright/test"

import { AI_ON, SAM, SHOT_THEMES, reviewShot, stubBackend, type Answers } from "./stubbedApp"
import { SCREENS, press, screenUse } from "./screens"
import { toast } from "./toasts"

// UX-REVIEW 7 Dec (UXA5), on the real build at 1280 and at 390 held by a finger, light and dark:
//   - A15 and MAIN 18:5x 8 Dec: a field that asks for the focus (React's autoFocus) takes it with a mouse, and on a touch
//     screen the overlay keeps it, so the phone's keyboard never comes up over a sheet before it is read
//     (components/ui/returnFocus useOpenFocusRef). New channel's name field stands for the app's autoFocus fields.
//   - A30: Later promised E and the delete key on a row, and nothing listened; and a phone hid every AI activity
//     row's time, so a record of what the AI did said nowhere when.

const ok = (data: unknown) => ({ msg: "ok", data })
const ADMIN = { ...SAM, user_is_admin: true }
const NOW = new Date()
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

/** Later's open list, as the server keeps it: E and the delete key change it, and the page reads it again. */
function laterServer() {
  const items = [
    { id: "l1", title: "Q4 launch plan", context: "Doc", link: "/app/doc/d1" },
    { id: "l2", title: "Launch sync notes", context: "#launch", link: "/app/channel/c1" },
    { id: "l3", title: "Venue contract", context: "Task", link: "/app/task/t1" },
  ].map((it, i) => ({ ...it, item_type: "doc", item_id: `i${i}`, created_at: ago(60 * (i + 1)), updated_at: ago(60 * (i + 1)) }))
  const done = new Set<string>()
  const removed = new Set<string>()
  const writes: Array<{ path: string; body: unknown }> = []
  const open = () => items.filter((it) => !done.has(it.id) && !removed.has(it.id))
  const answers: Answers = {
    "/later/update": (_url: URL, req: Request) => {
      const body = req.postDataJSON() as { id: string; done?: boolean }
      writes.push({ path: "/later/update", body })
      if (body.done) done.add(body.id)
      return ok({})
    },
    "/later/delete": (_url: URL, req: Request) => {
      const body = req.postDataJSON() as { id: string }
      writes.push({ path: "/later/delete", body })
      removed.add(body.id)
      return ok({})
    },
    "/later": (url: URL) =>
      url.searchParams.get("state") === "done"
        ? ok({ items: items.filter((it) => done.has(it.id)), open: open().length, due: 0 })
        : ok({ items: open(), open: open().length, due: 0 }),
  }
  return { answers, writes }
}

const theme = (page: Page) => page.evaluate(() => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"))

async function signIn(page: Page, testInfo: TestInfo, path: string, more: Answers = {}) {
  await stubBackend(page, testInfo, more)
  await page.addInitScript(() => localStorage.setItem("oc_keys_tip_seen", "1"))
  await page.goto(path, { waitUntil: "domcontentloaded", timeout: 180_000 })
}

for (const scheme of SHOT_THEMES) {
  for (const screen of SCREENS) {
    test.describe(`UXA5, ${screen.name}, ${scheme}`, () => {
      test.use(screenUse(screen, scheme))
      // Reduced motion, as homeGreeting.spec.ts: on a computer Home's greeting orbits for minutes, so a shot would wait on it.
      test.use({ contextOptions: { reducedMotion: "reduce" } })

      test("New channel's name field takes the focus with a mouse; on a touch screen the dialog keeps it", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        await signIn(page, testInfo, screen.hasTouch ? "/app/channel" : "/app/home", {
          // Home's own cards, answered empty (as sheetEdgeFade.spec.ts): none is left to the stub's toast in the shot.
          "/activity/unified": ok({ activities: [] }),
          "/user/assignedTaskList": ok({ user_tasks: [] }),
          "/approvals/waiting": ok({ items: [] }),
          "/event/getEvents": ok([]),
          "/project/overview": ok({ projects: [] }),
          "/ch/suggested": ok([]),
          "/drafts": ok({ drafts: [], max: 500 }),
          "/checkins": ok({ checkins: [], can_edit: false }),
        })
        await press(screen, page.getByRole("button", { name: "New channel" }).first())
        const dialog = page.getByRole("dialog", { name: "New channel" })
        await expect(dialog).toBeVisible({ timeout: 60_000 })
        const field = dialog.getByLabel("Channel name")
        if (screen.hasTouch) {
          await expect(field).not.toBeFocused()
          await expect(dialog).toBeFocused()
        } else await expect(field).toBeFocused()
        await reviewShot(page, "autofocus-new-channel", await theme(page))
      })

      test("Later: E marks the focused row done, a held Backspace removes the next and no more; the keys it promises work", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const server = laterServer()
        await signIn(page, testInfo, "/app/later", server.answers)
        const rows = page.locator("[data-later-row]")
        await expect(rows).toHaveCount(3, { timeout: 60_000 })
        await reviewShot(page, "later", await theme(page))
        test.skip(screen.hasTouch, "the keys are a keyboard's")
        await rows.first().focus()
        await page.keyboard.press("e")
        await expect.poll(() => server.writes).toContainEqual({ path: "/later/update", body: { id: "l1", done: true } })
        await expect(page.locator("[data-later-row]", { hasText: "Q4 launch plan" })).toHaveCount(0)
        await expect(rows).toHaveCount(2)
        await rows.first().focus()
        // Held: the key repeats (CR 4929: each repeat removed the row the focus had gone on to).
        await page.keyboard.down("Backspace")
        await page.keyboard.down("Backspace")
        await page.keyboard.down("Backspace")
        await page.keyboard.up("Backspace")
        await expect(toast(page, "Removed from Later")).toBeVisible()
        await expect(page.locator("[data-later-row]", { hasText: "Launch sync notes" })).toHaveCount(0)
        await expect(rows).toHaveCount(1)
        await expect(page.locator("[data-later-row]", { hasText: "Venue contract" })).toBeFocused()
      })

      test("an AI activity row says when, on a phone too", async ({ page }, testInfo) => {
        test.setTimeout(240_000)
        const activity = [
          { kind: "agent", title: "Drafted the launch notes", actor: "Ops agent", summary: "From the #launch thread", status: "succeeded", source: "chat", at: ago(5) },
          { kind: "agent", title: "Filed three bugs", actor: "Ops agent", summary: "From the support inbox", status: "succeeded", source: "mail", at: ago(90) },
        ]
        await signIn(page, testInfo, "/app/admin?tab=ai-models&sub=usage", {
          ...AI_ON,
          "/user/profile": ok(ADMIN),
          "/admin/ai/activity": ok(activity),
          // The usage tab's other cards, answered (an empty day), so the shot carries no stub's toast.
          "/admin/ai/config": ok({ enabled: true, providers: [], rate_limit_per_min: 60, workspace_daily_token_budget: 0, user_daily_token_budget: 0 }),
          "/ai/usage": ok({ day: NOW.toISOString().slice(0, 10), workspace: { used: 0, limit: 0 }, user: { used: 0, limit: 0 } }),
          "/admin/ai/usage/users": ok({ day: NOW.toISOString().slice(0, 10), users: [] }),
          "/admin/ai/usage/channels": ok({ day: NOW.toISOString().slice(0, 10), channels: [] }),
        })
        const time = page.locator("[data-ai-row] .ai-row-time").first()
        await expect(time).toBeVisible({ timeout: 60_000 })
        const box = await time.boundingBox()
        expect(box && box.width > 0 && box.x + box.width <= screen.width, `the time sits on the screen: ${JSON.stringify(box)}`).toBe(true)
        await time.scrollIntoViewIfNeeded()
        await reviewShot(page, "ai-activity-row", await theme(page))
      })
    })
  }
}
