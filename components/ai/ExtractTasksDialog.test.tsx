import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import type * as React from "react"

// The shared approve list (claude-boards-02 1-2). Opted in (owners, a board's themes), the drafts are grouped by
// person, and each draft's owner (only someone who can see the chosen project) and date are set before Make tasks;
// its requests are quiet, so a refusal reads as one line in the list, an older server's 404 as a calm one, and no
// toast says it again. Every other caller (channel, chat, a recording) keeps the list as it was.

const extract = vi.fn()
const create = vi.fn()
vi.mock("@/services/taskExtractService", () => ({
  extractTasks: (...a: unknown[]) => extract(...a),
  createTasksFromExtraction: (...a: unknown[]) => create(...a),
}))
const toast = vi.fn()
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast }) }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (key: string) => ({ data: key ? { data: [{ project_uuid: "p-launch", project_name: "Launch" }, { project_uuid: "p-ops", project_name: "Ops" }] } : undefined }),
}))
type Person = { user_uuid: string; user_name: string }
const PEOPLE: Record<string, Person[]> = {
  "p-launch": [
    { user_uuid: "u-maya", user_name: "Maya Lin" },
    { user_uuid: "u-kim", user_name: "Kim Park" },
  ],
  "p-ops": [{ user_uuid: "u-kim", user_name: "Kim Park" }],
}
const membersOf = vi.fn()
vi.mock("@/hooks/useProjectMembers", () => ({
  useProjectMembers: (id?: string) => (membersOf(id), { members: id ? PEOPLE[id] : undefined, failed: false, retry: vi.fn() }),
}))
vi.mock("@/components/common/withFeature", () => ({ withAI: (C: unknown) => C }))
// The task page's own owner and date pickers, as plain controls: what they are handed and hand back is the case here.
vi.mock("@/components/task/taskAssigneePicker", () => ({
  TaskAssigneePicker: ({ label, members, assignee, onChange, isAdmin }: { label: string; members: Person[]; assignee?: Person; onChange: (p?: Person) => void; isAdmin: boolean }) => (
    <select aria-label={label} disabled={!isAdmin} value={assignee?.user_uuid ?? ""} onChange={(e) => onChange(members.find((m) => m.user_uuid === e.target.value))}>
      <option value="">No one</option>
      {members.map((m) => (
        <option key={m.user_uuid} value={m.user_uuid}>
          {m.user_name}
        </option>
      ))}
    </select>
  ),
}))
vi.mock("@/components/task/taskDateField", () => ({
  DateProperty: ({ label, value, onSelect, isAdmin }: { label: string; value?: Date; onSelect: (d?: Date) => void; isAdmin: boolean }) => (
    <input aria-label={label} disabled={!isAdmin} value={value ? value.toISOString().slice(0, 10) : ""} onChange={(e) => onSelect(e.target.value ? new Date(`${e.target.value}T12:00:00Z`) : undefined)} />
  ),
}))
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (v: string) => void; children: React.ReactNode }) => (
    <select aria-label="Create in project" value={value} onChange={(e) => onValueChange(e.target.value)}>
      <option value="">Pick one</option>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => <option value={value}>{children}</option>,
}))

import { pinTestClock } from "@/lib/testing/testClock"
import ExtractTasksDialog from "./ExtractTasksDialog"

pinTestClock()

const DRAFTS = () => [
  { title: "Rewrite the signup copy", assignee_name: "Maya Lin", assignee_uuid: "u-maya", due: "2026-12-03T17:00:00Z" },
  { title: "Fix the pay button", assignee_name: "Kim Park", assignee_uuid: "u-kim" },
  { title: "Write the release note" },
  { title: "Test the bounce emails", assignee_name: "Maya Lin", assignee_uuid: "u-maya" },
]
const TEXT = "## Signup\n- Maya: rewrite the signup copy\n## Payments\n- Pay button hides on phones"

function board() {
  return render(<ExtractTasksDialog open onOpenChange={vi.fn()} sourceType="board" sourceId="b-1" text={TEXT} owners />)
}
const groups = () => [...document.querySelectorAll("[data-owner-group]")].map((g) => `${g.getAttribute("data-owner-group")}: ${within(g as HTMLElement).getAllByRole("listitem").length}`)
const draft = (title: string) => screen.getByText(title).closest("li") as HTMLElement

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe("a board's drafts, owners and dates set in one list", () => {
  it("drafts from the board's text at once, quietly, and groups the drafts by owner, nobody's last", async () => {
    extract.mockResolvedValue({ enabled: true, tasks: DRAFTS() })
    board()
    await waitFor(() => expect(groups()).toEqual(["Maya Lin: 2", "Kim Park: 1", "No owner yet: 1"]))
    expect(extract).toHaveBeenCalledWith({ source_type: "board", source_id: "b-1", text: TEXT }, { quiet: true })
    expect(create).not.toHaveBeenCalled()
  })

  it("offers as owners only the people who can see the chosen project, and says so of one who can't", async () => {
    extract.mockResolvedValue({ enabled: true, tasks: DRAFTS() })
    board()
    await waitFor(() => expect(groups()).toHaveLength(3))
    // No project yet: nobody to offer, and the owners wait for one.
    expect(within(draft("Write the release note")).getByRole("combobox", { name: "Owner" })).toBeDisabled()
    fireEvent.change(screen.getByRole("combobox", { name: "Create in project" }), { target: { value: "p-ops" } })
    expect(membersOf).toHaveBeenLastCalledWith("p-ops")
    const owner = within(draft("Write the release note")).getByRole("combobox", { name: "Owner" })
    await waitFor(() => expect(owner).toBeEnabled())
    expect(within(owner).getAllByRole("option").map((o) => o.textContent)).toEqual(["No one", "Kim Park"])
    expect(within(draft("Rewrite the signup copy")).getByRole("alert").textContent).toMatch(/Maya Lin can't see this project/)
  })

  it("sends each draft with the owner and date set on it, and regroups it under its new owner", async () => {
    extract.mockResolvedValue({ enabled: true, tasks: DRAFTS() })
    create.mockResolvedValue({ created: 4, failed: 0 })
    board()
    await waitFor(() => expect(groups()).toHaveLength(3))
    fireEvent.change(screen.getByRole("combobox", { name: "Create in project" }), { target: { value: "p-launch" } })
    await waitFor(() => expect(within(draft("Write the release note")).getByRole("combobox", { name: "Owner" })).toBeEnabled())
    fireEvent.change(within(draft("Write the release note")).getByRole("combobox", { name: "Owner" }), { target: { value: "u-kim" } })
    fireEvent.change(within(draft("Write the release note")).getByRole("textbox", { name: "Due" }), { target: { value: "2026-12-04" } })
    fireEvent.change(within(draft("Rewrite the signup copy")).getByRole("combobox", { name: "Owner" }), { target: { value: "" } })
    // People in the order the drafts first name them; nobody's last.
    expect(groups()).toEqual(["Kim Park: 2", "Maya Lin: 1", "No owner yet: 1"])
    fireEvent.click(screen.getByRole("button", { name: "Make 4 tasks" }))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const [project, tasks] = create.mock.calls[0] as [string, { title: string; assignee_uuid?: string; assignee_name?: string; due?: string }[]]
    expect(project).toBe("p-launch")
    const byTitle = Object.fromEntries(tasks.map((t) => [t.title, t]))
    expect(byTitle["Write the release note"]).toMatchObject({ assignee_uuid: "u-kim", assignee_name: "Kim Park" })
    expect(byTitle["Write the release note"].due?.slice(0, 10)).toBe("2026-12-04")
    expect(byTitle["Rewrite the signup copy"].assignee_uuid).toBeUndefined()
    expect(byTitle["Rewrite the signup copy"].due).toBe("2026-12-03T17:00:00Z")
  })

  it("reads a refusal in the server's words as one line, and no toast says it again", async () => {
    extract.mockRejectedValue({ response: { status: 403, data: { msg: "Only people who can edit this board can draft tasks from it." } } })
    board()
    expect((await screen.findByRole("alert")).textContent).toBe("Only people who can edit this board can draft tasks from it.")
    expect(toast).not.toHaveBeenCalled()
  })

  it("says calmly, once, that an older server can't draft yet: no toast", async () => {
    extract.mockRejectedValue({ response: { status: 404, data: "404 page not found" } })
    board()
    expect((await screen.findByRole("status")).textContent).toBe("Drafting tasks isn't available on this server yet.")
    expect(screen.queryByRole("alert")).toBeNull()
    expect(toast).not.toHaveBeenCalled()
  })

  it("says so in the list when nothing answered", async () => {
    extract.mockRejectedValue(new Error("Network Error"))
    board()
    expect((await screen.findByRole("alert")).textContent).toMatch(/Couldn't reach the server|offline/)
    expect(toast).not.toHaveBeenCalled()
  })
})

describe("every other caller's list, as it was", () => {
  it("drafts a channel's conversation with the interceptor's toasts, owners read only, Create in one list", async () => {
    extract.mockResolvedValue({ enabled: true, tasks: DRAFTS() })
    render(<ExtractTasksDialog open onOpenChange={vi.fn()} sourceType="channel" sourceId="c-1" />)
    expect(await screen.findByText("Fix the pay button")).toBeTruthy()
    expect(extract).toHaveBeenCalledWith({ source_type: "channel", source_id: "c-1", text: undefined }, undefined)
    expect(document.querySelectorAll("[data-owner-group]")).toHaveLength(0)
    expect(screen.queryByRole("combobox", { name: "Owner" })).toBeNull()
    expect(within(draft("Fix the pay button")).getByText("Kim Park")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Create 4 tasks" })).toBeTruthy()
  })
})
