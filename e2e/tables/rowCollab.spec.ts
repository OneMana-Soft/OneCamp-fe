import { expect, test, type BrowserContextOptions, type Page, type Route } from "@playwright/test"
import { SAM } from "../stubbedApp"
import { PRIYA, TableServer } from "./tableServer"
import { ThreadsFake, corsHeaders } from "./threadsFake"

// Working together on a table (gsheets-collab-02), at 1280 by mouse and at 390 by touch: a
// mark on each commented cell; one list of the table's comments (Open and Resolved, pages
// with Show more) whose thread opens its row's record at the thread; the record's bell,
// following the row (every change and comment to the inbox), pressed again forgetting the
// choice; and Make a task on a row's thread. With TABLE_SHOTS set to a folder, it also saves
// the list and the record at both widths for the design look.
const fields = [
  { id: "item", name: "Item", type: "text" },
  { id: "owner", name: "Owner", type: "text" },
  { id: "cost", name: "Cost", type: "number" },
]
const rows = [
  { item: "Booth for the launch", owner: "Priya", cost: 1200 },
  { item: "Printed banners", owner: "Sam", cost: 340 },
]

/** The follows routes for rows, as business/Follow answers them: a row's default is none; choosing the default forgets. */
class FollowsFake {
  modes = new Map<string, string>()
  sent: { method: string; mode: string | null }[] = []
  async attach(page: Page) {
    await page.route(
      (url) => url.pathname.endsWith("/follows"),
      (route: Route) => {
        const req = route.request()
        const headers = corsHeaders(req, "GET,PUT,DELETE,OPTIONS")
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
        let id = new URL(req.url()).searchParams.get("resource_uuid") || ""
        if (req.method() === "PUT") {
          const body = req.postDataJSON() as { resource_uuid: string; mode: string }
          id = body.resource_uuid
          this.modes.set(id, body.mode)
          this.sent.push({ method: "PUT", mode: body.mode })
        }
        if (req.method() === "DELETE") {
          this.modes.delete(id)
          this.sent.push({ method: "DELETE", mode: null })
        }
        const mode = this.modes.get(id)
        return route.fulfill({ status: 200, headers, json: { msg: "ok", data: { resource_kind: "table_row", resource_uuid: id, mode: mode ?? "none", chosen: !!mode, default: "none" } } })
      },
    )
  }
}

/** GET /tables/{id}/comments, as business/TableComments ListTable answers it: newest first, pages of 50, `next` while more. */
async function answerComments(page: Page, server: TableServer, threads: ThreadsFake) {
  await page.route(
    (url) => url.pathname.endsWith(`/tables/${server.id}/comments`),
    (route: Route) => {
      const req = route.request()
      const headers = corsHeaders(req, "GET,OPTIONS")
      if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
      const url = new URL(req.url())
      const status = url.searchParams.get("status") || "open"
      const all = threads.threads.filter((t) => t.status === status).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      const from = url.searchParams.get("before") ? all.findIndex((t) => t.id === url.searchParams.get("before")) + 1 : 0
      const items = all.slice(from, from + 50).map((t) => {
        const row = server.rows.find((r) => r.id === t.resource_uuid)
        const anchor = t.anchor as { kind: string; meta?: { field?: string } }
        const first = t.comments[0] as { comment_text: string; comment_by: { user_uuid: string; user_name: string } }
        return {
          thread_id: t.id, row_id: t.resource_uuid, row: String(row?.values.item ?? ""), field: anchor.kind === "cell" ? anchor.meta?.field : undefined,
          status: t.status, text: first.comment_text.replace(/<[^>]+>/g, ""), author_uuid: first.comment_by.user_uuid, author_name: first.comment_by.user_name,
          comments: t.comments.length, at: t.created_at,
        }
      })
      const next = from + 50 < all.length ? items[items.length - 1].thread_id : undefined
      return route.fulfill({ status: 200, headers, json: { msg: "ok", data: { items, ...(next ? { next } : {}) } } })
    },
  )
}

function seed(server: TableServer) {
  const threads = new ThreadsFake()
  const [booth, banners] = server.rows.map((r) => r.id)
  threads.thread(booth, PRIYA, "<p>Can we get the booth two days early?</p>")
  threads.thread(booth, SAM, "<p>Is this the final quote, or the estimate?</p>", { anchor: { kind: "cell", meta: { field: "cost" } } })
  // 51 resolved threads on the banners, so Resolved has a second page.
  for (let i = 0; i < 51; i++) threads.thread(banners, PRIYA, `<p>Banner proof ${i + 1} approved.</p>`, { status: "resolved", resolved_at: new Date(Date.UTC(2026, 9, 18)).toISOString() })
  // The grid's marks, as the rows read says them (business/DataTable cell counts): the booth's row has 2 open threads, 1 on Cost.
  server.marks.set(booth, { comments: 2, cell_comments: { cost: 1 } })
  return threads
}

const widths: { name: string; options: BrowserContextOptions; touch: boolean }[] = [
  { name: "at 1280", options: { viewport: { width: 1280, height: 900 } }, touch: false },
  { name: "at 390, by touch", options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, touch: true },
]
const shots = process.env.TABLE_SHOTS

for (const w of widths) {
  test(`${w.name}: the cell's mark, the table's comments opening a record at its thread, Make a task, and following the row`, async ({ browser }, testInfo) => {
    const server = new TableServer(fields, rows)
    const threads = seed(server)
    const follows = new FollowsFake()
    const sam = await server.open(browser, testInfo, SAM, w.options)
    await threads.attach(sam.page)
    await follows.attach(sam.page)
    await answerComments(sam.page, server, threads)
    const page = sam.page
    const press = (l: ReturnType<Page["locator"]>) => (w.touch ? l.tap() : l.click())
    await page.goto(`/app/tables/${server.id}`, { waitUntil: "domcontentloaded", timeout: 120_000 })

    if (!w.touch) {
      // The commented cell's title says its count, and its mark is only drawn (CR-690 L1: no title,
      // hidden from screen readers); none on a cell with no thread.
      const cost = page.locator(`[data-row="${server.rows[0].id}"] td[data-field="cost"]`)
      await expect(cost).toHaveAttribute("data-comments", "1", { timeout: 60_000 })
      await expect(cost).toHaveAttribute("title", "1 comment")
      await expect(cost.locator("[data-cell-comments]")).toHaveAttribute("aria-hidden", "true")
      await expect(cost.locator("[data-cell-comments]")).not.toHaveAttribute("title")
      await expect(page.locator(`[data-row="${server.rows[0].id}"] td[data-field="owner"] [data-cell-comments]`)).toHaveCount(0)
    }

    // One list of the table's comments: Open first, then Resolved with Show more.
    await press(page.getByRole("button", { name: "Comments", exact: true }))
    const list = page.getByRole("dialog", { name: "Comments" })
    await expect(list.locator("[data-table-comment]")).toHaveCount(2, { timeout: 30_000 })
    await expect(list.getByText("On Cost")).toBeVisible()
    await expect(list.getByText("On this row")).toBeVisible()
    if (shots) await page.screenshot({ path: `${shots}/table-comments-${w.options.viewport?.width}.png`, animations: "disabled" })
    await press(list.getByRole("radio", { name: "Resolved" }))
    await expect(list.locator("[data-table-comment]")).toHaveCount(50)
    await press(list.getByRole("button", { name: "Show more" }))
    await expect(list.locator("[data-table-comment]")).toHaveCount(51)
    await expect(list.getByRole("button", { name: "Show more" })).toHaveCount(0)
    // The footer stays in reach on a phone: Done is inside the viewport.
    const done = await list.getByRole("button", { name: "Done" }).boundingBox()
    expect(done && done.y + done.height <= (w.options.viewport?.height ?? 0)).toBe(true)
    await press(list.getByRole("radio", { name: "Open" }))

    // A thread opens its row's record at it.
    await press(list.locator("[data-table-comment]").filter({ hasText: "final quote" }))
    await expect(list).toHaveCount(0)
    await expect(page).toHaveURL(/[?&]thread=/)
    const record = page.locator("[data-row-comments]")
    await expect(record.getByText("Is this the final quote, or the estimate?")).toBeVisible({ timeout: 30_000 })
    // Item 1: a row's thread offers Make a task (the task links back to this thread).
    await expect(page.getByRole("button", { name: "Make a task" }).first()).toBeVisible()

    // Following the row: the bell, pressed, hears of everything; pressed again forgets the choice.
    const bell = page.getByRole("button", { name: "Follow this row" })
    await expect(bell).toHaveAttribute("aria-pressed", "false")
    await press(bell)
    const following = page.getByRole("button", { name: /^Following this row/ })
    await expect(following).toHaveAttribute("aria-pressed", "true")
    expect(follows.sent).toEqual([{ method: "PUT", mode: "all" }])
    if (shots) await page.screenshot({ path: `${shots}/row-follow-${w.options.viewport?.width}.png`, animations: "disabled" })
    await press(following)
    await expect(page.getByRole("button", { name: "Follow this row" })).toHaveAttribute("aria-pressed", "false")
    expect(follows.sent[1]).toEqual({ method: "DELETE", mode: null })
    await sam.close()
  })
}
