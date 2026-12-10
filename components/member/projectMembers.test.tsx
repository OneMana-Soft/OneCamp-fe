import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"

const h = vi.hoisted(() => ({ members: [] as unknown[], access: undefined as unknown, asked: [] as string[] }))
const person = (i: number) => ({ user_uuid: `u${i}`, user_name: `person${i}`, user_full_name: `Person ${i}`, user_is_admin: i === 0 })

vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => {
    h.asked.push(key)
    return key.startsWith("/project/membersInfo") || key.includes("member")
      ? { data: { data: { project_is_admin: !h.access, project_access: h.access, project_members: h.members, project_team: { team_is_admin: false }, project_created_by: { user_uuid: "u0" } }, users: [] }, mutate: vi.fn() }
      : { data: undefined, mutate: vi.fn() }
  },
  useFetchOnlyOnce: () => ({ data: undefined }),
}))
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest: vi.fn(() => Promise.resolve({})), isSubmitting: false }) }))
vi.mock("react-redux", () => ({ useDispatch: () => vi.fn(), useSelector: () => undefined }))
vi.mock("@/hooks/useUserAvatar", () => ({ useUserAvatar: () => ({ src: undefined }) }))
vi.mock("@/context/MediaQueryContext", () => ({ useMedia: () => ({ isMobile: false, isDesktop: true }) }))
const roles = vi.hoisted(() => ({ set: [] as Array<[string, string, string]>, refuse: false }))
vi.mock("@/lib/work/workRoles", async (orig) => ({
  ...(await orig<typeof import("@/lib/work/workRoles")>()),
  setMemberRole: vi.fn(async (_http: unknown, project: string, user: string, role: string) => {
    roles.set.push([project, user, role])
    if (roles.refuse) throw new Error("refused")
  }),
}))

const { ProjectMemberContent } = await import("./projectMemberContent")

afterEach(() => {
  cleanup()
  h.members = []
  h.access = undefined
  h.asked.length = 0
  roles.set.length = 0
  roles.refuse = false
})

// PTC-18: two fields both read "Search members…", one adding and one
// filtering, over a list of three people.
describe("a project's members", () => {
  it("has one field to add someone, which says it adds, and no find for a short list", () => {
    h.members = [0, 1, 2].map(person)
    render(<ProjectMemberContent projectId="p1" />)
    expect(screen.getByRole("combobox").textContent).toContain("Add a person…")
    expect(screen.queryByText("Search members…")).toBeNull()
    expect(screen.queryByRole("textbox", { name: "Find a member" })).toBeNull()
  })

  it("offers a find once the list is long", () => {
    h.members = Array.from({ length: 9 }, (_, i) => person(i))
    render(<ProjectMemberContent projectId="p1" />)
    expect(screen.getByRole("searchbox", { name: "Find a member" })).toBeTruthy()
  })

  // Each person's role is chosen on their row (Work Access); the creator's
  // stays Admin.
  it("changes someone's role from their row, and keeps the creator an admin", async () => {
    h.members = [0, 1].map(person)
    render(<ProjectMemberContent projectId="p1" />)
    expect(screen.getByText("Admin")).toBeTruthy()
    const trigger = screen.getByRole("button", { name: "person1's role: Member" })
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
    fireEvent.keyDown(trigger, { key: "Enter" })
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Viewer/ }))
    await waitFor(() => expect(roles.set).toEqual([["p1", "u1", "viewer"]]))
  })

  // Only whoever manages the project's people changes a role: anyone else reads each as a word, gets no menu, and
  // never reads the workspace's own roles (CR-871 F3, its mutant 2b).
  it("words each role for a reader who doesn't manage its people, with no menu and no read of the roles", () => {
    h.members = [0, 1].map(person)
    h.access = { role: "member", view: true, comment: true, manage_people: false }
    render(<ProjectMemberContent projectId="p1" />)
    expect(screen.getByText("Admin")).toBeTruthy()
    expect(screen.getByText("Member")).toBeTruthy()
    expect(screen.queryByRole("button", { name: /'s role:/ })).toBeNull()
    expect(screen.queryByRole("combobox")).toBeNull()
    expect(h.asked.filter((k) => k.includes("workRoles"))).toEqual([])
  })
})
