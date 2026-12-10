import type { Page, TestInfo } from "@playwright/test"

import { BUILTIN_TABLE_TEMPLATES } from "./tableTemplates"

type Team = { team_uuid: string; team_name: string }

/**
 * The marketplace, as the gallery reads it from the API: the five table
 * templates listed; the teams the member may make projects in (GET
 * /team/forNewProject, read when a table template's preview opens: `teams`,
 * none unless a test sends some); an install answered with the first table
 * (and, asked with a team, the project and channel made around it, named as
 * the template), or refused with `refuse`. Each install's template id lands in
 * the list returned, its body (none, or the options sent) in `bodies`.
 * Register it after the table's stub, so it answers first for these calls.
 */
export async function stubMarketplace(
  page: Page,
  testInfo: TestInfo,
  firstTable: string,
  { refuse = "", bodies = [], teams = [] }: { refuse?: string; bodies?: unknown[]; teams?: Team[] } = {},
) {
  const app = new URL(String(testInfo.project.use.baseURL || "http://localhost:3001"))
  const installed: string[] = []
  await page.route(
    (url) => url.origin !== app.origin && url.pathname.endsWith("/team/forNewProject"),
    (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ msg: "ok", data: teams }) }),
  )
  await page.route(
    (url) => url.origin !== app.origin && url.pathname.includes("/marketplace/templates"),
    async (route) => {
      const req = route.request()
      const m = /\/marketplace\/templates\/([^/]+)\/install$/.exec(new URL(req.url()).pathname)
      if (req.method() === "POST" && m) {
        installed.push(m[1])
        const body = req.postData() ? (req.postDataJSON() as { project_team_uuid?: string }) : undefined
        bodies.push(body)
        const t = BUILTIN_TABLE_TEMPLATES.find((x) => x.id === m[1])
        if (refuse) return route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ msg: refuse }) })
        const name = t?.name ?? ""
        const around = body?.project_team_uuid ? { project_id: "p-1", project_name: name, channel_id: "c-1", channel_name: name } : {}
        return route.fulfill({ contentType: "application/json", body: JSON.stringify({ msg: "ok", data: { kind: "table", entity_id: firstTable, name, ...around } }) })
      }
      const kind = new URL(req.url()).searchParams.get("kind")
      return route.fulfill({ contentType: "application/json", body: JSON.stringify({ msg: "ok", data: kind === "table" || !kind ? BUILTIN_TABLE_TEMPLATES : [] }) })
    },
  )
  return installed
}
