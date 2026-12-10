import { describe, expect, it, vi } from "vitest"
import { CAPABILITY_GROUPS, TASK_PARTS, addsLine, changeWorkRole, cleanName, draftProblem, floorOf, makeWorkRole, removeWorkRole } from "@/lib/work/workRoles"

const qa = { id: "r-qa", name: "QA", adds: ["comment", "set_status"] }

describe("the workspace's own project roles", () => {
  it("offers every capability the server knows, once, a member's only", () => {
    const all = CAPABILITY_GROUPS.flatMap((g) => g.items.map((i) => i.value))
    // customRoles.go Capabilities, in its order.
    expect([...all].sort()).toEqual(
      ["comment", "create_tasks", "edit_tasks", "set_status", "set_dates", "set_assignee", "set_fields", "set_plan", "set_content", "delete_tasks", "log_time", "post_updates", "add_files"].sort(),
    )
    expect(new Set(all).size).toBe(all.length)
    expect(CAPABILITY_GROUPS.find((g) => g.title === "Parts of a task")?.items.map((i) => i.value)).toEqual([...TASK_PARTS])
  })

  it("says what a role adds, in the editor's order", () => {
    expect(addsLine(["log_time", "comment", "set_status"])).toBe("Comment, status, log time")
    expect(addsLine([])).toBe("Reads only")
    expect(addsLine(["something_new"])).toBe("Reads only")
  })

  it("keeps its holders' rows at its floor: Commenter when it comments, else Viewer", () => {
    expect(floorOf(["comment", "set_status"])).toBe("commenter")
    expect(floorOf(["create_tasks"])).toBe("viewer")
  })

  it("says what stops a draft before asking the server", () => {
    expect(draftProblem("  ", ["comment"], [])).toBe("Give the role a name.")
    expect(draftProblem("member", ["comment"], [])).toBe("member is a built-in role. Pick another name.")
    expect(draftProblem("qa", ["comment"], [qa])).toBe("Another role has that name.")
    // Its own name, changing it, is no clash.
    expect(draftProblem("QA", ["comment"], [qa], qa.id)).toBe("")
    expect(draftProblem("Reporter", [], [qa])).toBe("Pick at least one thing it can do. A role that only reads is a Viewer.")
    expect(cleanName("  Release   QA ")).toBe("Release QA")
  })

  it("asks the admin routes, with the name as the server keeps it", async () => {
    const http = { post: vi.fn(async () => ({ data: { data: qa } })), put: vi.fn(async () => ({ data: { data: qa } })) }
    expect(await makeWorkRole(http as never, " QA ", ["comment"])).toEqual(qa)
    expect(http.post).toHaveBeenCalledWith("/admin/workRoles", { name: "QA", adds: ["comment"] }, expect.anything())
    await changeWorkRole(http as never, "r/1", "QA", ["comment"])
    expect(http.put).toHaveBeenCalledWith("/admin/workRoles/r%2F1", { name: "QA", adds: ["comment"] }, expect.anything())
    await removeWorkRole(http as never, "r-qa")
    expect(http.post).toHaveBeenLastCalledWith("/admin/workRoles/r-qa/delete", undefined, expect.anything())
  })
})
