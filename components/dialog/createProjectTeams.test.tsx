import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

// New project picks a team from the ones the person may start a project in,
// by the workspace's "Who can make projects" (GET /team/forNewProject, read by
// hooks/useProjectTeams), V-1270. It listed the teams they admin
// (/team/teamListByAdminUID), so where the rule lets members make projects, a
// member saw no team and could make none. With no team to pick, a failed read
// or no network, it says so in words, never as an empty picker.

const STUDIO = { team_uuid: "team-1", team_name: "Studio" }
const MEMBER = { data: { user_uuid: "u-1", user_is_admin: false } }
type Answer = { data?: unknown; isLoading?: boolean; isError?: unknown }
let answers: Record<string, Answer> = {}
const reads = new Set<string>()
const retried: string[] = []
let offline = false
const read = (url: string) => {
  if (url) reads.add(url)
  return { isLoading: false, ...answers[url], mutate: async () => { retried.push(url) } }
}
vi.mock("@/hooks/useFetch", () => ({ useFetch: read, useFetchOnlyOnce: read }))
vi.mock("@/lib/connectivity", async (original) => ({
  ...(await original<typeof import("@/lib/connectivity")>()),
  isAppOffline: () => offline,
  subscribeConnectivity: () => () => {},
}))

const sent: Record<string, unknown>[] = []
vi.mock("@/hooks/usePost", () => ({
  usePost: () => ({
    isSubmitting: false,
    makeRequest: async ({ payload }: { payload: Record<string, unknown> }) => {
      sent.push(payload)
      return { project_uuid: "p-1", project_name: "Acme site" }
    },
  }),
}))
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }))
const dispatched: unknown[] = []
vi.mock("react-redux", () => ({ useDispatch: () => (a: unknown) => dispatched.push(a) }))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }))
// The template picker has its own tests (createProjectDialog.test.tsx).
vi.mock("@/components/projectTemplates/TemplatePicker", () => ({ TemplatePicker: () => null }))

const { default: CreateProjectDialog } = await import("./createProjectDialog")

const open = () => render(<CreateProjectDialog dialogOpenState setOpenState={() => {}} />)
const theTeams = (teams: Answer) => {
  // A member who admins no team: the list of the teams they admin is empty.
  answers = { "/team/forNewProject": teams, "/team/teamListByAdminUID": { data: { data: [] } }, "/user/profile": { data: MEMBER } }
}
const NONE = /There's no team you may make a project in/

afterEach(() => {
  cleanup()
  answers = {}
  reads.clear()
  sent.length = retried.length = dispatched.length = 0
  offline = false
})

describe("New project's teams", () => {
  it("are the ones the person may start a project in, not only the ones they admin", async () => {
    theTeams({ data: { data: [STUDIO] } })
    open()
    await screen.findByText("Studio")
    expect([...reads]).toContain("/team/forNewProject")
    expect([...reads]).not.toContain("/team/teamListByAdminUID")
  })

  it("let a member the rule allows make a project in their team", async () => {
    theTeams({ data: { data: [STUDIO] } })
    open()
    await screen.findByText("Studio")
    await act(async () => {})
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Acme site" } })
    const create = screen.getByRole("button", { name: "Create project" })
    await waitFor(() => expect(create).toBeEnabled())
    fireEvent.click(create)
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ project_name: "Acme site", project_team_uuid: STUDIO.team_uuid })
  })

  it("with none to pick, say so in words, with no picker, and ask a team's admin", async () => {
    theTeams({ data: { data: [] } })
    open()
    expect(await screen.findByText(NONE)).toBeInTheDocument()
    expect(screen.getByText(/Ask a team's admin/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Select team" })).toBeNull()
    // Only a workspace admin may make a team (CreateTeam).
    expect(screen.queryByRole("button", { name: "Create a team first" })).toBeNull()
    expect(screen.getByRole("button", { name: "Create project" })).toBeDisabled()
  })

  it("with none to pick, offer a workspace admin to make a team first", async () => {
    theTeams({ data: { data: [] } })
    answers["/user/profile"] = { data: { data: { ...MEMBER.data, user_is_admin: true } } }
    open()
    expect(await screen.findByText(NONE)).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Create a team first" }))
    expect(dispatched).toContainEqual(expect.objectContaining({ payload: expect.objectContaining({ key: "createTeam" }) }))
  })

  it("when they didn't load, say so and try again, never that there are none", async () => {
    theTeams({ isError: new Error("500") })
    open()
    const retry = await screen.findByRole("button", { name: /Couldn't load your teams/ })
    expect(screen.queryByText(NONE)).toBeNull()
    expect(screen.queryByText(/don't have one yet/)).toBeNull()
    fireEvent.click(retry)
    expect(retried).toEqual(["/team/forNewProject"])
  })

  it("offline, say they come when the network does", async () => {
    offline = true
    theTeams({ isLoading: true })
    open()
    expect(await screen.findByText(/Your teams load when you're back online/)).toBeInTheDocument()
    expect(screen.queryByText(NONE)).toBeNull()
    expect(screen.queryByText(/don't have one yet/)).toBeNull()
  })

  it("while they load, say so in the Team row, with no picker yet and Create off", async () => {
    theTeams({ isLoading: true })
    open()
    expect(await screen.findByText("Loading your teams…")).toBeInTheDocument()
    expect(screen.getByText("Team")).toBeInTheDocument()
    expect(screen.queryByText(NONE)).toBeNull()
    expect(screen.queryByRole("button", { name: "Select team" })).toBeNull()
    expect(screen.getByRole("button", { name: "Create project" })).toBeDisabled()
  })
})
