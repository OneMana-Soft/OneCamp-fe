import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"
import type { StatusRule, StatusRulesPayload } from "@/lib/rules/approvals"
import type { StatusOption } from "@/lib/taskStatus"

let payload: StatusRulesPayload
const save = vi.fn(async () => null)
vi.mock("@/hooks/useTaskApprovals", () => ({
  useStatusRules: () => ({ payload, error: false, isLoading: false, save, remove: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }))
// The workspace's own roles (GET /workRoles), and each key the panel asks for.
const asked: string[] = []
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) => {
    asked.push(url)
    return url ? { data: { data: { roles: [{ id: "r-qa", name: "QA", adds: ["comment", "set_status"] }], capabilities: [], most: 30 } } } : { data: undefined }
  },
}))
const { StatusRulesPanel } = await import("@/components/work/approvals/StatusRulesPanel")

const statuses: StatusOption[] = [
  { value: "review", label: "In review", category: "inReview", custom: false, color: "" },
  { value: "done", label: "Done", category: "done", custom: false, color: "" },
]
const people = [{ id: "ana", name: "Ana Ruiz" }, { id: "ben", name: "Ben Ito" }]
const rule = (over: Partial<StatusRule> = {}): StatusRule => ({
  project_id: "p", status: "done", who: "anyone", people: [], required: [], approvers: [], approvals_needed: 1, client: true,
  updated_by: "ana", updated_at: "", ...over,
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  asked.length = 0
})

describe("a project's status rules and its client", () => {
  it("saves a move that only the client approves, and says so on its row", async () => {
    payload = { rules: [rule()], can_manage: true, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    const done = document.querySelector('[data-status-rule="done"]')!
    expect(done.textContent).toContain("The client's approval")

    fireEvent.click(screen.getAllByRole("button", { name: /Add a rule/ })[0])
    const client = screen.getByRole("button", { name: /The client approves too/ })
    expect(client.getAttribute("aria-pressed")).toBe("false")
    fireEvent.click(client)
    expect(client.getAttribute("aria-pressed")).toBe("true")
    // Nobody named, only the client: still a rule worth saving.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "review", approvers: [], client: true }))
  })

  it("opens a rule with its client as it was saved", () => {
    payload = { rules: [rule({ approvers: ["ana"] })], can_manage: true, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    fireEvent.click(screen.getByRole("button", { name: /Change/ }))
    expect(screen.getByRole("button", { name: /The client approves too/ }).getAttribute("aria-pressed")).toBe("true")
  })
})

describe("a status rule by role (jira-14)", () => {
  it("names the roles that may move tasks there, the workspace's own among them, and saves them", async () => {
    payload = { rules: [], can_manage: true, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    // Nothing names a role yet: the workspace's roles aren't read.
    expect(asked.filter(Boolean)).toEqual([])
    fireEvent.click(screen.getAllByRole("button", { name: /Add a rule/ })[1])
    fireEvent.click(screen.getByRole("radio", { name: "Roles" }))
    expect(asked.filter(Boolean)).toContain("/workRoles")
    const roles = screen.getByRole("group", { name: "Roles" })
    expect([...roles.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Members", "Commenters", "Viewers", "QA"])
    // None picked: nothing to save yet.
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("button", { name: "QA" }))
    fireEvent.click(screen.getByRole("button", { name: "Members" }))
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "done", who: "roles", roles: ["r-qa", "member"] }))
  })

  it("words a saved rule by its roles' names", () => {
    payload = { rules: [rule({ who: "roles", roles: ["r-qa", "member"], client: false })], can_manage: true, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    expect(document.querySelector('[data-status-rule="done"]')!.textContent).toContain("Admins and QA, Members")
    fireEvent.click(screen.getByRole("button", { name: /Change/ }))
    expect(screen.getByRole("button", { name: "QA" }).getAttribute("aria-pressed")).toBe("true")
    expect(screen.getByRole("button", { name: "Viewers" }).getAttribute("aria-pressed")).toBe("false")
  })

  // The server takes a removed role out of every rule; a read from before it did still names it. The rule reads, shows
  // and saves only the roles still there, and one left with none is its admins' alone (CR-871 F2).
  it("drops a role that isn't there any more from the rule's words, its picks and what it saves", async () => {
    payload = { rules: [rule({ who: "roles", roles: ["r-gone", "member"], client: false }), rule({ status: "review", who: "roles", roles: ["r-gone"], client: false })], can_manage: true, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    expect(document.querySelector('[data-status-rule="done"]')!.textContent).toContain("Admins and Members")
    expect(document.querySelector('[data-status-rule="review"]')!.textContent).toContain("Admins only")
    fireEvent.click(screen.getAllByRole("button", { name: /Change/ })[1])
    expect(screen.getByRole("button", { name: "Members" }).getAttribute("aria-pressed")).toBe("true")
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })))
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ status: "done", who: "roles", roles: ["member"] }))
    fireEvent.click(screen.getAllByRole("button", { name: /Change/ })[0])
    // In review named only the removed role: nothing to save until a role is picked or Admins chosen.
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole("radio", { name: "Admins" }))
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(false)
  })

  it("reads no roles for a rule that names only the built-in ones", () => {
    payload = { rules: [rule({ who: "roles", roles: ["viewer"], client: false })], can_manage: false, max: 50 }
    render(<StatusRulesPanel projectId="p" statuses={statuses} people={people} />)
    expect(document.querySelector('[data-status-rule="done"]')!.textContent).toContain("Admins and Viewers")
    expect(asked.filter(Boolean)).toEqual([])
  })
})
