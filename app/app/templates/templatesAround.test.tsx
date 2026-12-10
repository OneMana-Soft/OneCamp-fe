import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react"

import { BUILTIN_TABLE_TEMPLATES } from "../../../e2e/tables/tableTemplates"

// A table template that also makes the project and the channel around its
// tables (gsheets-structure-05, item 2): the gallery's preview offers it for
// table templates only, off by default; ticked, Use template sends the team
// the project goes in (one of the teams the member may make projects in,
// GET /team/forNewProject, read only while a table template's preview is
// open); a member who may make none sees it disabled with the reason.
// Unticked, the install is today's, with no options.

const h = vi.hoisted(() => ({
  pushed: [] as string[],
  installed: [] as unknown[][],
  toasts: [] as { title?: string; description?: string }[],
  reads: [] as string[],
  teams: [] as { team_uuid: string; team_name: string }[] | undefined,
  teamsFailed: false,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: (to: string) => h.pushed.push(to) }),
  useSearchParams: () => new URLSearchParams("kind="),
}))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn() }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: (t: { title?: string; description?: string }) => h.toasts.push(t) }) }))
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn() }))
vi.mock("@/hooks/useProjectTemplates", () => ({
  useProjectTemplates: () => ({ templates: [], isLoading: false, isError: false, retry: vi.fn() }),
  deleteTemplate: vi.fn(),
}))
const NOTES = {
  id: "b5d0c000-0000-4000-8000-0000000000d0",
  kind: "doc",
  name: "Meeting notes",
  payload: JSON.stringify({ html: "<p>Notes</p>" }),
  created_by: "",
  created_at: "",
  updated_at: "",
}
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    if (url) h.reads.push(url)
    return url === "/team/forNewProject"
      ? { data: h.teams && { data: h.teams }, isLoading: false, isError: h.teamsFailed, mutate: vi.fn() }
      : url
        ? { data: { data: [...BUILTIN_TABLE_TEMPLATES, NOTES] }, isLoading: false, isError: false, mutate: vi.fn() }
        : { data: undefined, isLoading: false, isError: false, mutate: vi.fn() }
  },
}))
const DEALS = "0d7a1c2e-0000-4000-8000-0000000000d1"
vi.mock("@/services/marketplaceService", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/marketplaceService")>()),
  installTemplate: async (...args: unknown[]) => {
    h.installed.push(args)
    const around = args[1] as { project_team_uuid?: string } | undefined
    return around
      ? { kind: "table", entity_id: DEALS, name: "CRM", project_id: "p1", project_name: "CRM 2", channel_id: "c1", channel_name: "CRM 2" }
      : { kind: "table", entity_id: DEALS, name: "CRM" }
  },
}))

const { default: TemplatesPage } = await import("./page")

const SALES = { team_uuid: "7e000000-0000-4000-8000-0000000000a1", team_name: "Sales" }
const OPS = { team_uuid: "7e000000-0000-4000-8000-0000000000a2", team_name: "Ops" }
const CRM = BUILTIN_TABLE_TEMPLATES[0]
const ALSO = /Also make a project and a channel/

function openCRM() {
  render(<TemplatesPage />)
  fireEvent.click(screen.getByText("CRM"))
  return screen.getByRole("dialog")
}
// Loaded when the preview opens.
const around = async (dialog: HTMLElement) => (await within(dialog).findByRole("checkbox", { name: ALSO })) as HTMLInputElement
const sent = () => h.installed.map(([id, opts]) => [id, opts])

afterEach(() => {
  cleanup()
  h.pushed.length = 0
  h.installed.length = 0
  h.toasts.length = 0
  h.reads.length = 0
  h.teams = []
  h.teamsFailed = false
})

describe("a table template that also makes its project and channel", () => {
  it("is offered off by default, and Use template without it installs as today, with no options", async () => {
    h.teams = [SALES]
    const dialog = openCRM()
    const box = await around(dialog)
    expect(box.checked).toBe(false)
    expect(box.disabled).toBe(false)
    fireEvent.click(within(dialog).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(h.pushed).toEqual([`/app/tables/${DEALS}`]))
    expect(sent()).toEqual([[CRM.id, undefined]])
  })

  it("ticked, sends the team chosen, says the project and channel are made too, and opens the first table", async () => {
    h.teams = [SALES, OPS]
    const dialog = openCRM()
    fireEvent.click(await around(dialog))
    const team = within(dialog).getByRole("combobox", { name: /Team/ }) as HTMLSelectElement
    expect(team.value).toBe(SALES.team_uuid)
    fireEvent.change(team, { target: { value: OPS.team_uuid } })
    fireEvent.click(within(dialog).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(h.pushed).toEqual([`/app/tables/${DEALS}`]))
    expect(sent()).toEqual([[CRM.id, { project_team_uuid: OPS.team_uuid }]])
    expect(h.toasts.at(-1)?.description).toContain("project CRM 2 and channel #CRM 2 are made too")
  })

  it("with one team, asks no team and makes them there", async () => {
    h.teams = [SALES]
    const dialog = openCRM()
    fireEvent.click(await around(dialog))
    expect(within(dialog).queryByRole("combobox", { name: /Team/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(sent()).toEqual([[CRM.id, { project_team_uuid: SALES.team_uuid }]]))
  })

  it("a member who may make no project sees it disabled with the reason, and Use template still makes the tables", async () => {
    h.teams = []
    const dialog = openCRM()
    expect((await around(dialog)).disabled).toBe(true)
    // New project's words for the same answer (V-1271).
    expect(within(dialog).getByText("There's no team you may make a project in.")).toBeTruthy()
    fireEvent.click(within(dialog).getByRole("button", { name: /Use template/ }))
    await vi.waitFor(() => expect(sent()).toEqual([[CRM.id, undefined]]))
  })

  it("teams that didn't load leave it disabled and say so", async () => {
    h.teams = undefined
    h.teamsFailed = true
    const dialog = openCRM()
    expect((await around(dialog)).disabled).toBe(true)
    expect(within(dialog).getByText(/Your teams didn't load/)).toBeTruthy()
  })

  it("is offered for table templates only, and only their preview reads the teams", async () => {
    h.teams = [SALES]
    render(<TemplatesPage />)
    expect(h.reads).not.toContain("/team/forNewProject")
    fireEvent.click(screen.getByText("Meeting notes"))
    const dialog = screen.getByRole("dialog")
    expect(h.reads).not.toContain("/team/forNewProject")
    expect(within(dialog).queryByRole("checkbox", { name: ALSO })).toBeNull()
  })
})
