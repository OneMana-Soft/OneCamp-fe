import type { Page, Request, Route } from "@playwright/test"
import { SAM } from "../stubbedApp"

// The threads routes for one table's rows (business/TableComments over business/Thread), answered as the API does:
// shared by the row comment specs (rowComments, rowCollab).

/** The CORS headers a stubbed API answer carries for the page's origin. */
export function corsHeaders(req: Request, methods: string) {
  const origin = req.headers()["origin"] || "*"
  return { "access-control-allow-origin": origin, "access-control-allow-credentials": "true", "access-control-allow-headers": "*", "access-control-allow-methods": methods }
}

export type Thread = Record<string, unknown> & { id: string; resource_uuid: string; comments: Record<string, unknown>[] }

export class ThreadsFake {
  threads: Thread[] = []
  made: { anchor: unknown; body: string }[] = []
  private n = 0

  thread(row: string, by: typeof SAM, html: string, extra: Record<string, unknown> = {}): Thread {
    this.n++
    const id = `7a1d1c2e-0000-4000-8000-${String(this.n).padStart(12, "0")}`
    const at = new Date(Date.UTC(2026, 9, 17, 9, this.n)).toISOString()
    const t: Thread = {
      id,
      resource_kind: "table_row",
      resource_uuid: row,
      anchor: { kind: "none" },
      status: "open",
      created_by: by.user_uuid,
      created_at: at,
      updated_at: at,
      comments: [this.comment(id, by, html, at)],
      participants: [],
      unread: false,
      can_reply: true,
      can_resolve: true,
      can_moderate: true,
      ...extra,
    }
    this.threads.push(t)
    return t
  }

  comment(thread: string, by: typeof SAM, html: string, at: string) {
    this.n++
    return {
      comment_uuid: `c0mment0-0000-4000-8000-${String(this.n).padStart(12, "0")}`,
      thread_id: thread,
      comment_text: html,
      comment_by: { user_uuid: by.user_uuid, user_name: by.user_full_name },
      comment_created_at: at,
    }
  }

  async attach(page: Page) {
    await page.route(
      (url) => url.pathname.includes("/threads"),
      (route: Route) => {
        const req = route.request()
        const headers = corsHeaders(req, "GET,POST,OPTIONS")
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers })
        const url = new URL(req.url())
        if (req.method() === "GET" && url.pathname.endsWith("/threads")) {
          const row = url.searchParams.get("resource_uuid")
          return route.fulfill({ status: 200, headers, json: { data: { threads: this.threads.filter((t) => t.resource_uuid === row) } } })
        }
        if (req.method() === "POST" && url.pathname.endsWith("/threads")) {
          const body = req.postDataJSON() as { resource_uuid: string; anchor: Record<string, unknown>; body: string }
          this.made.push({ anchor: body.anchor, body: body.body })
          const t = this.thread(body.resource_uuid, SAM, body.body, { anchor: body.anchor })
          return route.fulfill({ status: 200, headers, json: { data: t } })
        }
        return route.fulfill({ status: 200, headers, json: { msg: "ok" } })
      },
    )
  }
}
