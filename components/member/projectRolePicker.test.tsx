import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

// The workspace's roles, as GET /workRoles answers; each key the picker asks for.
const qa = { id: "r-qa", name: "QA", adds: ["comment", "set_status"] }
const reporter = { id: "r-rep", name: "Reporter", adds: ["create_tasks"] }
const asked: string[] = []
let answered = true
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    asked.push(url)
    return url && answered ? { data: { data: { roles: [qa, reporter], capabilities: [], most: 30 } } } : { data: undefined }
  },
}))
const { ProjectRolePicker, roleOf } = await import("@/components/member/ProjectRolePicker")

afterEach(() => {
  cleanup()
  asked.length = 0
  answered = true
})

const ben = { user_uuid: "u-ben", user_name: "ben", user_full_name: "Ben", user_profile_object_key: "" }

function openMenu(name: RegExp) {
  const trigger = screen.getByRole("button", { name })
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false, pointerType: "mouse" })
  fireEvent.keyDown(trigger, { key: "Enter" })
}

describe("a project member's role", () => {
  it("is the list's role, or the admin flag's for an older server", () => {
    expect(roleOf({ user_project_role: "viewer", user_is_admin: false })).toBe("viewer")
    expect(roleOf({ user_is_admin: true })).toBe("admin")
    expect(roleOf({})).toBe("member")
  })

  it("is a word for someone who doesn't manage the project's people", () => {
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "commenter" }} canChange={false} onChoose={() => {}} />)
    expect(screen.getByText("Commenter")).toBeTruthy()
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("stays Admin for the project's creator", () => {
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "admin" }} canChange isCreator onChoose={() => {}} />)
    expect(screen.getByText("Admin").getAttribute("title")).toBe("The project's creator stays one of its admins.")
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("is picked from the four, each saying what it does", () => {
    const onChoose = vi.fn()
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "member" }} canChange onChoose={onChoose} />)
    openMenu(/ben's role: Member/)
    // The four first; the workspace's own follow them (below).
    const items = screen.getAllByRole("menuitemradio").slice(0, 4)
    expect(items.map((i) => i.textContent)).toEqual([
      "AdminRuns the project: its settings and its people.",
      "MemberMakes tasks and works on them.",
      "CommenterReads and comments.",
      "ViewerReads only.",
    ])
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Member/ }))
    expect(onChoose).not.toHaveBeenCalled()
    openMenu(/ben's role: Member/)
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Viewer/ }))
    expect(onChoose).toHaveBeenCalledWith("viewer")
  })
})

describe("the workspace's own roles in the picker (jira-14)", () => {
  it("are read when the menu first opens, never with the members dialog", () => {
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "member" }} canChange onChoose={() => {}} />)
    expect(asked.filter(Boolean)).toEqual([])
    openMenu(/ben's role: Member/)
    expect(asked.filter(Boolean)).toContain("/workRoles")
  })

  it("are listed below the four, each with what it adds, and give the role with its floor", () => {
    const onChoose = vi.fn()
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "member" }} canChange onChoose={onChoose} />)
    openMenu(/ben's role: Member/)
    const items = screen.getAllByRole("menuitemradio").map((i) => i.textContent)
    expect(items.slice(4)).toEqual(["QAReads, and: comment, status", "ReporterReads, and: add tasks"])
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^QA/ }))
    expect(onChoose).toHaveBeenCalledWith("commenter", qa)
    openMenu(/ben's role: Member/)
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Reporter/ }))
    expect(onChoose).toHaveBeenLastCalledWith("viewer", reporter)
  })

  it("shows a holder's role by its name, checked in the menu, not its floor", () => {
    const onChoose = vi.fn()
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "commenter", user_project_custom_role: { id: qa.id, name: "QA" } }} canChange onChoose={onChoose} />)
    openMenu(/ben's role: QA/)
    expect(screen.getByRole("menuitemradio", { name: /^QA/ }).getAttribute("aria-checked")).toBe("true")
    expect(screen.getByRole("menuitemradio", { name: /^Commenter/ }).getAttribute("aria-checked")).toBe("false")
    // The built-in floor is a change: a holder of QA made a plain Commenter.
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^Commenter/ }))
    expect(onChoose).toHaveBeenCalledWith("commenter")
  })

  it("is a word for anyone who can't change roles, and reads no roles for them", () => {
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "commenter", user_project_custom_role: { id: qa.id, name: "QA" } }} canChange={false} onChoose={() => {}} />)
    expect(screen.getByText("QA").getAttribute("title")).toBe("One of the workspace's own roles.")
    expect(screen.queryByRole("button")).toBeNull()
    expect(asked.filter(Boolean)).toEqual([])
  })

  it("says so while the roles load", () => {
    answered = false
    render(<ProjectRolePicker member={{ ...ben, user_project_role: "viewer" }} canChange onChoose={() => {}} />)
    openMenu(/ben's role: Viewer/)
    expect(screen.getByText("Loading the workspace's roles…")).toBeTruthy()
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(4)
  })
})
