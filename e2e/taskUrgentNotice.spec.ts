import { expect, test } from "@playwright/test"

import { SHOT_THEMES, reviewShot, stubBackend, tidy } from "./stubbedApp"

// V-961: when someone sets Urgent on a task, its assignee's Inbox says so
// (business/Task urgent.go, kind "task.urgent"), wearing the due clock, and
// opens the task. A reader who can't open the task now is told nothing of it:
// no name, no link. The email switch that carries it says it does. At both
// widths, in both themes.

const LEE = { user_uuid: "5c2e8a1f-3b7d-4e6a-9f0c-1d2e3f4a5b6c", user_name: "lee", user_full_name: "Lee Park", user_profile_object_key: "" }
const TASK = "9e4d2c1b-7a6f-4b3e-8d2c-0f1e2d3c4b5a"
const PREFS = {
  email_supported: true, email_enabled: true, email_mentions: true, email_dms: true, email_task_assigned: true, email_task_status: true,
  email_comments: true, email_calls: true, email_calendar_invites: true, email_calendar_changes: true, email_calendar_answers: true, email_calendar_recaps: true,
  email_channel_invites: true, email_only_when_offline: true, email_digest_frequency: "off", quiet_hours_enabled: false,
  quiet_hours_start: null, quiet_hours_end: null, quiet_hours_tz: null, read_receipts: true, read_receipts_allowed: true,
}

for (const theme of SHOT_THEMES) {
  for (const [width, phone] of [[1280, false], [390, true]] as const) {
    test.describe(`at ${width}, ${theme}`, () => {
      test.use({ viewport: { width, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })

      test("the Inbox says who set Urgent on a task of yours, and opens it", async ({ page }, testInfo) => {
        const now = new Date()
        const at = (s: number) => new Date(now.getTime() - s * 1000).toISOString()
        const urgent = (id: string, s: number, can_open: boolean) => ({
          activity_type: "NOTICE",
          time: at(s),
          priority: "normal",
          actor_kind: "person",
          notice: {
            id,
            kind: "task.urgent",
            resource_kind: "task",
            resource_uuid: TASK,
            reason: "assignee",
            created_at: at(s),
            can_open,
            actor: LEE,
            ...(can_open ? { title: "Launch plan" } : {}),
          },
        })
        await stubBackend(page, testInfo, {
          "/chat-threads/unread": { msg: "ok", data: { unread: 0 } },
          "/activity/seen": { msg: "ok" },
          "/activity/unified": {
            msg: "ok",
            data: {
              has_more: false,
              activities: [
                urgent("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", 10, true),
                // Taken off the task since: the row names and opens nothing.
                urgent("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e", 30, false),
              ],
            },
          },
        })
        await page.goto("/app/inbox", { waitUntil: "domcontentloaded", timeout: 120_000 })

        const link = page.getByRole("link", { name: /lee set Urgent on Launch plan/ })
        await expect(link).toBeVisible({ timeout: 30_000 })
        await expect(link).toHaveAttribute("href", `/app/task/${TASK}`)
        const row = page.locator("[data-feed-row]").filter({ has: link })
        await expect(row.locator("[data-kind-badge]")).toHaveAttribute("data-kind-badge", "due")
        await expect(row).not.toContainText("changed")

        const hidden = page.locator("[data-feed-row]").filter({ hasText: "set Urgent on a task you can't open" })
        await expect(hidden).toHaveCount(1)
        await expect(hidden).not.toContainText("Launch plan")
        await expect(page.getByRole("link", { name: /a task you can't open/ })).toHaveCount(0)
        // Nothing runs past a phone's width.
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await reviewShot(page, "v961-inbox-task-urgent", theme)
      })

      test("the task email switch says it carries Urgent", async ({ page }, testInfo) => {
        await stubBackend(page, testInfo, {
          "/user/notificationPreferences": { msg: "ok", data: PREFS },
          "/me/vips": { msg: "ok", data: [] },
        })
        await page.goto("/app/settings/notifications#notifications-email", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const sw = page.getByRole("switch", { name: "Task assignments" })
        await expect(sw).toBeVisible({ timeout: 60_000 })
        await tidy(page)
        const help = page.getByText("A task is assigned to you, or one of yours is set Urgent or its SLA is at risk or missed.")
        await expect(help).toBeVisible()
        await help.evaluate((h) => h.scrollIntoView({ block: "center" }))
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
        await reviewShot(page, "v961-settings-task-email", theme)
      })
    })
  }
}
