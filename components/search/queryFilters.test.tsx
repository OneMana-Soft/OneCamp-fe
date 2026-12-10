import { afterEach, describe, expect, it, vi } from "vitest"
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react"

// The search page's filters write text, and only text (docs C2-1): each
// modifier in the field is a chip with its ×, From, In and Date write the
// token the server reads, and a date replaces the one there.

const makeRequest = vi.fn()
vi.mock("@/hooks/usePost", () => ({ usePost: () => ({ makeRequest, isSubmitting: false }) }))
vi.mock("@/hooks/useDebounce", () => ({ useDebounce: <T,>(v: T) => v }))
vi.mock("@/hooks/useFetch", () => ({
  useFetch: (url: string) =>
    url === "/user/userProjectList"
      ? { data: { data: { user_projects: [{ project_uuid: "p1", project_name: "Q4 launch" }] } } }
      : url === "/team/teamListByUserUID"
        ? { data: { data: [{ team_uuid: "t1", team_name: "Ops" }] } }
        : { data: undefined },
}))

const { QueryFilters } = await import("@/components/search/queryFilters")

afterEach(() => {
  cleanup()
  makeRequest.mockReset()
})

function renderWith(text: string) {
  const onChange = vi.fn()
  render(<QueryFilters text={text} onChange={onChange} />)
  return onChange
}

describe("the search page's filters", () => {
  it("shows each modifier as a chip, and its × takes it out of the text", () => {
    const onChange = renderWith("launch from:@sam -in:#secret")
    const chips = [...document.querySelectorAll("[data-chip]")].map((c) => c.textContent)
    expect(chips).toEqual(["From @sam", "Not in #secret"])
    fireEvent.click(screen.getByRole("button", { name: "Remove Not in #secret" }))
    expect(onChange).toHaveBeenCalledWith("launch from:@sam")
    // A filter that's there isn't offered again.
    expect(document.querySelector('[data-query-filter="from"]')).toBeNull()
    expect(document.querySelector('[data-query-filter="in"]')).toBeNull()
    expect(document.querySelector('[data-query-filter="date"]')).toBeTruthy()
  })

  it("writes a date, in place of the one there", () => {
    const onChange = renderWith("launch")
    fireEvent.click(document.querySelector('[data-query-filter="date"]')!)
    fireEvent.click(screen.getByRole("option", { name: "Past 7 days" }))
    expect(onChange).toHaveBeenCalledWith("launch during:past_7_days")
  })

  it("finds people as they may be seen and writes their handle, or me", async () => {
    makeRequest.mockResolvedValue([
      { type: "user", user_uuid: "u1", user_name: "Sam Rivera", user_handle: "sam" },
      { type: "user", user_uuid: "u2", user_name: "No Handle" },
      { type: "channel", channel_uuid: "c1", channel_name: "launch" },
    ])
    const onChange = renderWith("launch")
    fireEvent.click(document.querySelector('[data-query-filter="from"]')!)
    fireEvent.click(screen.getByRole("option", { name: "Me" }))
    expect(onChange).toHaveBeenLastCalledWith("launch from:me")

    fireEvent.click(document.querySelector('[data-query-filter="from"]')!)
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText("Search people…"), { target: { value: "sam" } })
    })
    expect(makeRequest).toHaveBeenCalledWith(expect.objectContaining({ payload: { search_text: "sam" } }))
    // People only, and only those with a handle to write.
    expect(screen.queryByRole("option", { name: /launch/ })).toBeNull()
    expect(screen.queryByRole("option", { name: /No Handle/ })).toBeNull()
    fireEvent.click(screen.getByRole("option", { name: /Sam Rivera/ }))
    expect(onChange).toHaveBeenLastCalledWith("launch from:@sam")
  })

  it("writes a channel, a DM, a project or a team for In", async () => {
    makeRequest.mockResolvedValue([
      { type: "user", user_uuid: "u1", user_name: "Sam Rivera", user_handle: "sam" },
      { type: "channel", channel_uuid: "c1", channel_name: "launch" },
    ])
    const onChange = renderWith("budget")
    fireEvent.click(document.querySelector('[data-query-filter="in"]')!)
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText("Search channels, people, projects…"), { target: { value: "l" } })
    })
    fireEvent.click(screen.getByRole("option", { name: "#launch" }))
    expect(onChange).toHaveBeenLastCalledWith("budget in:#launch")

    fireEvent.click(document.querySelector('[data-query-filter="in"]')!)
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText("Search channels, people, projects…"), { target: { value: "launch" } })
    })
    fireEvent.click(screen.getByRole("option", { name: "Q4 launch" }))
    expect(onChange).toHaveBeenLastCalledWith(`budget in:"Q4 launch"`)
  })

  it("offers no In inside one conversation", () => {
    render(<QueryFilters text="launch" onChange={vi.fn()} inConversation />)
    expect(document.querySelector('[data-query-filter="in"]')).toBeNull()
    // A conversation holds messages: no task fields either.
    expect(document.querySelector('[data-query-filter="task"]')).toBeNull()
  })

  // asana-13: a task's fields, each in two steps of one menu, written as the server reads them.
  it("writes a task's status, priority, assignee and project, and open tasks", async () => {
    makeRequest.mockResolvedValue([{ type: "user", user_uuid: "u1", user_name: "Sam Rivera", user_handle: "sam" }])
    const onChange = renderWith("launch")
    const step = (field: string) => {
      fireEvent.click(document.querySelector('[data-query-filter="task"]')!)
      fireEvent.click(screen.getByRole("option", { name: field }))
    }
    step("Status")
    fireEvent.click(screen.getByRole("option", { name: "In progress" }))
    expect(onChange).toHaveBeenLastCalledWith("launch status:in_progress")

    step("Priority")
    fireEvent.click(screen.getByRole("option", { name: "High or higher" }))
    expect(onChange).toHaveBeenLastCalledWith("launch priority:>=high")

    step("Assignee")
    await act(async () => {
      fireEvent.change(screen.getByPlaceholderText("Search people…"), { target: { value: "sam" } })
    })
    fireEvent.click(screen.getByRole("option", { name: /Sam Rivera/ }))
    expect(onChange).toHaveBeenLastCalledWith("launch assignee:@sam")

    // Projects are the reader's own; nothing is asked of the server for them.
    makeRequest.mockClear()
    step("Project")
    fireEvent.click(screen.getByRole("option", { name: "Q4 launch" }))
    expect(onChange).toHaveBeenLastCalledWith(`launch project:"Q4 launch"`)
    expect(makeRequest).not.toHaveBeenCalled()

    fireEvent.click(document.querySelector('[data-query-filter="task"]')!)
    fireEvent.click(screen.getByRole("option", { name: "Open tasks" }))
    expect(onChange).toHaveBeenLastCalledWith("launch is:open")
  })

  it("says a task's fields as words on their chips", () => {
    renderWith("status:in_progress priority:>=high assignee:me is:unassigned")
    const chips = [...document.querySelectorAll("[data-chip]")].map((c) => c.textContent)
    expect(chips).toEqual(["Status in progress", "Priority high or higher", "Assigned to me", "Unassigned tasks"])
  })

  // linear-31: an OR group is one chip, removed whole, and "or" adds one more choice of its field.
  it("shows an OR group as one chip, removed whole, and adds a choice inside its brackets", () => {
    const onChange = renderWith("bug (status:done OR status:canceled) from:me")
    const group = document.querySelector("[data-query-group] [data-chip]")!
    expect(group.textContent).toBe("Any of: Status done, Status cancelled")
    fireEvent.click(screen.getByRole("button", { name: "Remove Any of: Status done, Status cancelled" }))
    expect(onChange).toHaveBeenLastCalledWith("bug from:me")

    fireEvent.click(document.querySelector('[data-query-filter="or"]')!)
    fireEvent.click(screen.getByRole("option", { name: "In review" }))
    expect(onChange).toHaveBeenLastCalledWith("bug (status:done OR status:canceled OR status:in_review) from:me")
  })

  it("offers no or for a group across fields, and says its words as typed", () => {
    renderWith("(bug OR from:@sam)")
    expect(document.querySelector("[data-query-group] [data-chip]")!.textContent).toBe("Any of: bug, From @sam")
    expect(document.querySelector('[data-query-filter="or"]')).toBeNull()
  })
})
