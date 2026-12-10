import { describe, expect, it } from "vitest"
import type { TaskInfoInterface } from "@/types/task"
import type { TaskField } from "@/lib/tasks/fields"
import { groupTasks, type TaskGroup } from "./grouping"
import * as more from "./groupingMore"

// Group and sub-group by any field (linear-30): tags, milestones and every
// custom field with discrete values; the tasks with none last; each group
// heads its sub-groups with its count, and a hidden group's aren't drawn.

const task = (id: string, more: Partial<TaskInfoInterface> = {}) =>
  ({ task_uuid: id, task_name: id, task_status: "todo", ...more }) as unknown as TaskInfoInterface

const field = (id: string, type: TaskField["type"], options: string[] = []): TaskField =>
  ({ id, name: id === "stage" ? "Stage" : id === "owner" ? "Owner" : id === "signed" ? "Signed" : "Areas", type, options: options.map((o) => ({ id: o, label: o.toUpperCase() })) }) as unknown as TaskField

const fields = [field("stage", "select", ["idea", "build", "ship"]), field("areas", "multi_select", ["web", "api"]), field("owner", "person"), field("signed", "checkbox")]
const people: Record<string, string> = { u1: "Ada", u2: "Ben" }
const ctx = { fields, nameOf: (id: string) => people[id], more }

const shape = (groups: TaskGroup[]) => groups.map((g) => `${g.label}: ${g.tasks.map((t) => t.task_uuid).join(",")}`)

describe("grouping by any field", () => {
  const tasks = [
    task("a", { task_label: "web, urgent", task_fields: { stage: "ship", areas: ["web", "api"], owner: "u2", signed: true }, task_milestone: { id: "m2", name: "Launch" } }),
    task("b", { task_label: "", task_fields: { stage: "idea", owner: "u1" }, task_assignee: { user_uuid: "u1", user_name: "Ada" } as never }),
    task("c", { task_label: "Urgent", task_fields: { stage: "gone-option" }, task_milestone: { id: "m1", name: "Beta" } }),
    task("x", { task_status: "canceled", task_label: "web" }),
  ]

  it("groups by a select field in its options' order, a task with none (or a removed option) last", () => {
    expect(shape(groupTasks(tasks, "field:stage", undefined, ctx))).toEqual(["IDEA: b", "SHIP: a", "No Stage: c"])
  })
  it("puts a multi-select task in each of its options' groups", () => {
    expect(shape(groupTasks(tasks, "field:areas", undefined, ctx))).toEqual(["WEB: a", "API: a", "No Areas: b,c"])
  })
  it("groups by a person field by name, and a checkbox ticked first", () => {
    expect(shape(groupTasks(tasks, "field:owner", undefined, ctx))).toEqual(["Ada: b", "Ben: a", "No Owner: c"])
    expect(shape(groupTasks(tasks, "field:signed", undefined, ctx))).toEqual(["Signed: a", "No Signed: b,c"])
  })
  it("groups by tags (a task in each, one group whatever the case) and by milestone, cancelled work left out", () => {
    expect(shape(groupTasks(tasks, "labels", undefined, ctx))).toEqual(["urgent: a,c", "web: a", "No labels: b"])
    expect(shape(groupTasks(tasks, "milestone", undefined, ctx))).toEqual(["Beta: c", "Launch: a", "No milestone: b"])
  })
  it("never groups by a field that has no discrete values", () => {
    const text = [...fields, { id: "notes", name: "Notes", type: "text", options: [] } as unknown as TaskField]
    expect(groupTasks(tasks, "field:notes", undefined, { fields: text, more }).map((g) => g.key)).toEqual(["all"])
  })
  it("sub-groups each group by a second field, the group heading its sub-groups with its count", () => {
    const groups = groupTasks(tasks, "field:stage", undefined, { ...ctx, then: "assignee" })
    expect(groups.map((g) => [g.parent, g.count, g.label, g.tasks.length])).toEqual([
      [undefined, 1, "IDEA", 0],
      ["field:stage:idea", undefined, "Ada", 1],
      [undefined, 1, "SHIP", 0],
      ["field:stage:ship", undefined, "Unassigned", 1],
      [undefined, 1, "No Stage", 0],
      ["field:stage:", undefined, "Unassigned", 1],
    ])
    expect(new Set(groups.map((g) => g.key)).size).toBe(groups.length)
  })
  it("draws one group when grouping is none, whatever sub-grouping is left from before", () => {
    // Display hides Sub-grouping while Grouping is None, so a sub-grouping kept there can't be cleared.
    const groups = groupTasks(tasks, "none", undefined, { ...ctx, then: "assignee" })
    expect(groups).toHaveLength(1)
    expect(groups[0].parent).toBeUndefined()
  })
  it("draws no sub-group of a hidden group, and a head's rows always shut", () => {
    const groups = groupTasks(tasks, "field:stage", undefined, { ...ctx, then: "assignee" })
    const { drawn, shut } = more.arrange(groups, new Set(["field:stage:ship"]))
    expect(drawn.map((g) => g.label)).toEqual(["IDEA", "Ada", "SHIP", "No Stage", "Unassigned"])
    expect([...shut].sort()).toEqual(["field:stage:", "field:stage:idea", "field:stage:ship"])
    // Not sub-grouped: the groups as they are, and only the hidden shut.
    const flat = groupTasks(tasks, "field:stage", undefined, ctx)
    const hidden = new Set(["field:stage:idea"])
    expect(more.arrange(flat, hidden)).toEqual({ drawn: flat, shut: hidden })
  })
  it("keeps a status group's status on its sub-groups, so a task added there takes it", () => {
    const groups = groupTasks([task("a", { task_label: "web" }), task("b", { task_status: "inProgress" })], "status", undefined, { then: "labels", more })
    expect(groups.filter((g) => g.parent).map((g) => [g.parent, g.status?.value, g.label])).toEqual([
      ["todo", "todo", "web"],
      ["inProgress", "inProgress", "No labels"],
    ])
  })
})
