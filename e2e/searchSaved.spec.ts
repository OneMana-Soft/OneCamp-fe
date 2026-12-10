import { expect, test, type Page, type TestInfo } from "@playwright/test"

import { AI_ON, SHOT_THEMES, reviewShot, stubBackend } from "./stubbedApp"

// Saved searches, a task's fields and OR groups on the search page (asana-13,
// linear-31), in a real browser with every request answered here: Save names
// what is typed (a popover on a computer, a sheet with its actions pinned at
// the foot on a phone), the blank page lists the saved searches, one opened
// runs as the saved search with its text in the field, Task writes a task's
// field into the text, and an OR group is one chip that takes one more choice.

const id = (n: number) => `${n.toString(16).padStart(8, "0")}-6b7c-4d8e-9f0a-1b2c3d4e5f60`
const taskHit = { type: "task", task: { task_id: id(50), task_name: "Close the budget", task_status: "done", task_project_id: id(60), task_project_name: "Q4 launch", created_date: 1791614952 } }
const SAVED = { id: id(9), scope: "search", name: "Done budget", state: {}, owner_id: id(1), visibility: "workspace", rights: { read: true, change: true, delete: true, make_default: false } }

type Sent = { q: string; view?: string }

/** The search page's backend: searches answered with their text read back (a saved one with its own), saved searches kept here. */
async function open(page: Page, testInfo: TestInfo, address: string, state: { sent: Sent[]; saves: unknown[]; views: unknown[] }, more: Record<string, unknown> = {}) {
  await stubBackend(page, testInfo, {
    ...more,
    "/query/search": (_url: URL, request: { postDataJSON(): unknown }) => {
      const body = request.postDataJSON() as Sent
      state.sent.push(body)
      return { data: { page: [taskHit], totals: { task: 1 }, total: 1, has_more: false, notes: [], query: { runs: true, issues: [], text: body.view ? "budget status:done" : body.q } } }
    },
    "/task/views": (url: URL, request: { method(): string; postDataJSON(): unknown }) => {
      if (request.method() === "POST") {
        state.saves.push(request.postDataJSON())
        state.views = [SAVED]
        return { msg: "ok", data: SAVED }
      }
      expect(url.searchParams.get("scope")).toBe("search")
      return { msg: "ok", data: state.views, save: { personal: true, workspace: true } }
    },
    "/people/who-knows/me": { data: { listed: true } },
    "/people/who-knows": { data: { query: "budget", considered: 0, you_hidden: false, people: [] } },
  })
  await page.goto(address, { waitUntil: "domcontentloaded", timeout: 120_000 })
}

const field = (page: Page) => page.getByRole("searchbox", { name: "Search" }).or(page.getByRole("textbox", { name: "Search" }))

for (const theme of SHOT_THEMES) {
  for (const s of [
    { name: "a computer", viewport: { width: 1280, height: 860 }, touch: false },
    { name: "a phone", viewport: { width: 390, height: 844 }, touch: true },
  ]) {
    test.describe(`saved searches and task filters on ${s.name}, ${theme}`, () => {
      test.use({ viewport: s.viewport, isMobile: s.touch, hasTouch: s.touch, colorScheme: theme, contextOptions: { reducedMotion: "reduce" } })
      const press = async (target: ReturnType<Page["locator"]>) => (s.touch ? target.tap() : target.click())

      test("Filter with AI writes filters into the field, and the page searches only what the field holds", async ({ page }, testInfo) => {
        const state = { sent: [] as Sent[], saves: [] as unknown[], views: [] as unknown[] }
        const asked: string[] = []
        await open(page, testInfo, `/app/search?query=${encodeURIComponent("my done budget tasks")}`, state, {
          ...AI_ON,
          "/ai/query/from-words": (_url: URL, request: { postDataJSON(): unknown }) => {
            asked.push((request.postDataJSON() as { words: string }).words)
            return { msg: "ok", data: { text: "budget status:done", used: true } }
          },
        })
        await expect(page.locator("[data-search-count]")).toBeVisible({ timeout: 30_000 })
        const before = state.sent.length
        await press(page.getByRole("button", { name: "Filter with AI" }))
        await expect(field(page)).toHaveValue("budget status:done")
        expect(asked).toEqual(["my done budget tasks"])
        await expect(page.locator("[data-query-filters] [data-chip]").filter({ hasText: "Status done" })).toBeVisible()
        await expect.poll(() => state.sent.slice(before).map((b) => b.q)).toContain("budget status:done")
        expect(state.sent.slice(before).every((b) => b.q === "budget status:done")).toBe(true)
        // On a phone the row is still one line: the sparkle alone.
        const row = page.locator("[data-filter-chips]")
        const box = await row.boundingBox()
        expect(box && box.height).toBeLessThan(40)
        await reviewShot(page, "search-ai-filter", theme)
      })

      test("without AI there is no Filter with AI", async ({ page }, testInfo) => {
        const state = { sent: [] as Sent[], saves: [] as unknown[], views: [] as unknown[] }
        await open(page, testInfo, `/app/search?query=${encodeURIComponent("my done budget tasks")}`, state)
        await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible({ timeout: 30_000 })
        await expect(page.getByRole("button", { name: "Filter with AI" })).toHaveCount(0)
      })

      test("saves what is typed, lists it on the blank page, and opens it as the saved search", async ({ page }, testInfo) => {
        const state = { sent: [] as Sent[], saves: [] as unknown[], views: [] as unknown[] }
        await open(page, testInfo, `/app/search?query=${encodeURIComponent("budget status:done")}`, state)
        await expect(page.locator("[data-search-count]")).toBeVisible({ timeout: 30_000 })
        await press(page.getByRole("button", { name: "Save", exact: true }))
        const form = page.locator("[data-saved-search-form]")
        await expect(form).toBeVisible()
        await expect(page.getByLabel("Name")).toHaveValue("budget status:done")
        if (s.touch) {
          // A sheet on a phone, its actions pinned at its foot, inside the screen.
          const save = (await page.getByRole("button", { name: "Save search" }).boundingBox())!
          expect(save.y + save.height).toBeLessThanOrEqual(844)
          expect(save.y).toBeGreaterThan(844 / 2)
        }
        await reviewShot(page, "search-save", theme)
        await page.getByLabel("Name").fill("Done budget")
        await press(page.getByRole("button", { name: "Everyone in the workspace can use it" }))
        await press(page.getByRole("button", { name: "Save search" }))
        await expect.poll(() => state.saves.length).toBe(1)
        expect(state.saves[0]).toEqual({ scope: "search", name: "Done budget", state: { q: "budget status:done" }, visibility: "workspace" })
        await expect(form).toHaveCount(0)

        // The blank page lists it; opened, the server runs it and its text is in the field.
        await page.goto("/app/search", { waitUntil: "domcontentloaded", timeout: 120_000 })
        const row = page.locator(`[data-saved-search="${SAVED.id}"]`)
        await expect(row).toContainText("Done budget", { timeout: 30_000 })
        await expect(row).toContainText("Everyone")
        await reviewShot(page, "search-saved-list", theme)
        const before = state.sent.length
        await press(row.getByRole("link", { name: "Done budget" }))
        await expect(page).toHaveURL(new RegExp(`view=${SAVED.id}`))
        await expect(field(page)).toHaveValue("budget status:done", { timeout: 30_000 })
        await expect(page.locator("[data-search-count]")).toBeVisible()
        const opened = state.sent.slice(before)
        expect(opened.filter((b) => b.view === SAVED.id).length).toBeGreaterThanOrEqual(1)
        // Its first page came with its text: no search of the bare words was sent for it.
        expect(opened.filter((b) => !b.view).length).toBe(0)
      })

      test("Task writes a task's status, and an OR group is one chip that takes one more choice", async ({ page }, testInfo) => {
        const state = { sent: [] as Sent[], saves: [] as unknown[], views: [] as unknown[] }
        await open(page, testInfo, `/app/search?query=${encodeURIComponent("budget (status:done OR status:canceled)")}`, state)
        await expect(page.locator("[data-search-count]")).toBeVisible({ timeout: 30_000 })
        const group = page.locator("[data-query-group]")
        await expect(group).toHaveText("Any of: Status done, Status cancelled")
        await press(page.locator("[data-query-filter=or]"))
        await press(page.getByRole("option", { name: "In review" }))
        await expect(field(page)).toHaveValue("budget (status:done OR status:canceled OR status:in_review)")
        await expect.poll(() => state.sent.at(-1)?.q).toBe("budget (status:done OR status:canceled OR status:in_review)")
        await reviewShot(page, "search-or-group", theme)

        await press(page.locator("[data-query-filter=task]"))
        await press(page.getByRole("option", { name: "Priority" }))
        await reviewShot(page, "search-task-priority", theme)
        await press(page.getByRole("option", { name: "High or higher" }))
        await expect(field(page)).toHaveValue("budget (status:done OR status:canceled OR status:in_review) priority:>=high")
        await expect(page.locator("[data-query-filters]")).toContainText("Priority high or higher")
        // The address keeps the text, groups and all.
        await expect(page).toHaveURL(/priority/)
      })
    })
  }
}
