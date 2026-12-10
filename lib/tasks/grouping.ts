/**
 * The grouped task list's groups (design v3, work.md W14, W18). Pure, for its
 * test: tasks in, groups out, in the order a person reads them.
 *
 *   status    Backlog, To do, In progress, In review, Done: the board's
 *             columns, left to right, so a list and its board read in one
 *             order (PTC-30: the list put In progress first and To do after
 *             it). Each built-in is followed by the project's own statuses
 *             that count as it, as on the board. Cancelled is left out.
 *   when      Overdue (only when there is one), Today, This week, Later, No
 *             date, Done (finished in the last 7 days). My Tasks' default.
 *   priority  Urgent, High, Medium, Low, No priority.
 *   project   by project, in the order they first appear.
 *   assignee  by person, then Unassigned.
 *   type      by the task's type (linear-03): a built-in one (Bug) is one
 *             group across projects; plain work is Task's; built-ins first.
 *   sla       Breached, At risk, On track, Met, No SLA (linear-24); by
 *             status when no row carries an SLA (a guest, SLAs off).
 *   none      one group.
 *
 * Grouping by a value (labels, milestone, a custom field: linear-30) and a
 * second grouping (`then`) are lib/tasks/groupingMore's, loaded when a list
 * asks for them (hooks/useGroupingMore) and handed in as `more`: a list's
 * first load knows only the groupings above. Until it comes, such a list is
 * one group.
 */
import { isClosedStatus, statusOptionOf, statusOptions, type StatusOption } from "@/lib/taskStatus"
import type { TaskInfoInterface, TaskWorkType } from "@/types/task"
import { displayNameOf } from "@/lib/personName"
import { dueDateOf } from "@/components/task/DueLabel"
import { PLAIN_TASK, compareTypes, typeKey, typeOf } from "@/lib/work/workTypes"
import { NO_SLA, SLA_CHOICES } from "@/lib/work/slaFilter"
import { splitTags } from "@/lib/tags"
import type { TaskField } from "@/lib/tasks/fields"
import type * as GroupingMore from "@/lib/tasks/groupingMore"

export type Grouping = "status" | "when" | "priority" | "project" | "assignee" | "type" | "sla" | "labels" | "milestone" | `field:${string}` | "none"

export const GROUPINGS: { value: Grouping; label: string }[] = [
  { value: "status", label: "Status" },
  { value: "when", label: "Due" },
  { value: "priority", label: "Priority" },
  { value: "assignee", label: "Assignee" },
  { value: "type", label: "Type" },
  { value: "sla", label: "SLA" },
  { value: "project", label: "Project" },
  { value: "none", label: "None" },
]

export interface TaskGroup {
  key: string
  label: string
  tasks: TaskInfoInterface[]
  /** A status group's status, for its glyph and for tasks added in it. */
  status?: StatusOption
  /** A when group: the due date a task added in it takes ("today", "week"); a project group: its uuid. */
  when?: "overdue" | "today" | "week" | "later" | "none" | "done"
  projectId?: string
  /** A type group's type, for its header's glyph. */
  workType?: TaskWorkType
  /** Finished work: shown capped, and collapsible to its header. */
  closed?: boolean
  /** Shown in danger ink (Overdue). */
  danger?: boolean
  /** A sub-group's group, by its key (linear-30): drawn as their head just before its sub-groups. */
  parent?: string
  /**
   * A group split into sub-groups, drawn as their head (linear-30): its header
   * alone, with how many tasks it holds (its tasks are drawn in its sub-groups).
   */
  count?: number
}

/** What a grouping by a field or a person's name reads: the list's fields, and a person's name by id. */
export interface GroupContext {
  now?: Date
  pinned?: Map<string, string>
  fields?: readonly TaskField[]
  nameOf?: (id: string) => string | undefined
  /** A second grouping, splitting each group (linear-30). */
  then?: Grouping
  /** lib/tasks/groupingMore, once loaded: grouping by a value, and sub-grouping. */
  more?: typeof GroupingMore
}

const STATUS_ORDER = ["backlog", "todo", "inProgress", "inReview", "done"] as const

const DAY = 86_400_000
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

/** Which "when" a task falls in, today being `now`. The week runs to Sunday. */
export function whenOf(t: TaskInfoInterface, now: Date = new Date()): NonNullable<TaskGroup["when"]> {
  if (isClosedStatus(t.task_status)) return "done"
  const d = dueDateOf(t.task_due_date)
  if (!d) return "none"
  const days = Math.round((dayStart(d) - dayStart(now)) / DAY)
  if (days < 0) return "overdue"
  if (days === 0) return "today"
  const toSunday = (7 - now.getDay()) % 7
  return days <= toSunday ? "week" : "later"
}

const WHEN_LABEL: Record<NonNullable<TaskGroup["when"]>, string> = {
  overdue: "Overdue",
  today: "Today",
  week: "This week",
  later: "Later",
  none: "No date",
  done: "Done",
}

const PRIORITY_GROUPS = [
  { key: "urgent", label: "Urgent" },
  { key: "high", label: "High" },
  { key: "medium", label: "Medium" },
  { key: "low", label: "Low" },
  { key: "", label: "No priority" },
]

/**
 * The groupings by a key of the task's own: its group's id ("" for none, which goes last), its label, and the
 * label of none. A built-in type is keyed by its built-in name, so a Bug is one group across projects.
 */
const KEYED: Record<"project" | "assignee" | "type", { id: (t: TaskInfoInterface) => string; label: (t: TaskInfoInterface) => string; none: string }> = {
  project: { id: (t) => t.task_project?.project_uuid ?? "", label: (t) => t.task_project?.project_name || "No project", none: "No project" },
  assignee: { id: (t) => t.task_assignee?.user_uuid ?? "", label: (t) => displayNameOf(t.task_assignee) || "Unassigned", none: "Unassigned" },
  type: { id: (t) => typeKey(t.task_work_type), label: (t) => typeOf(t.task_work_type).name, none: PLAIN_TASK.name },
}

/** Groups in a fixed order, keyed by `keyOf`: a key none of them has goes last, and groups with nothing step aside. */
function fixedGroups(tasks: TaskInfoInterface[], prefix: string, fixed: Pick<TaskGroup, "key" | "label" | "danger" | "closed">[], keyOf: (t: TaskInfoInterface) => string): TaskGroup[] {
  const groups = fixed.map((g) => ({ ...g, key: `${prefix}:${g.key}`, tasks: [] as TaskInfoInterface[] }))
  for (const t of tasks) {
    if (t.task_status === "canceled") continue
    const i = fixed.findIndex((g) => g.key === keyOf(t))
    groups[i < 0 ? groups.length - 1 : i].tasks.push(t)
  }
  return groups.filter((g) => g.tasks.length > 0)
}

/**
 * The groups for tasks. `pinned` holds tasks in the group they were in for a
 * moment (a finished row waits in its group for the undo window before it
 * settles into Done).
 */
export function groupTasks(tasks: TaskInfoInterface[], by: Grouping, options: StatusOption[] = statusOptions(), ctx: GroupContext = {}): TaskGroup[] {
  // lib/tasks/groupingMore, once loaded, groups by a value and sub-groups; it
  // is lent the core's own grouping (and how tags are read): a lazy module
  // never imports the shared core.
  if (ctx.more) return ctx.more.groupMore(tasks, by, ctx, { once: (ts, b) => groupTasks(ts, b, options, { ...ctx, more: undefined }), splitTags })
  const { now = new Date(), pinned } = ctx
  const pin = (t: TaskInfoInterface) => pinned?.get(t.task_uuid)
  if (by === "status" || (by === "sla" && !tasks.some((t) => t.task_sla))) {
    const groups: TaskGroup[] = []
    for (const category of STATUS_ORDER) {
      for (const o of options.filter((x) => x.category === category)) {
        groups.push({ key: o.value, label: o.label, status: o, tasks: [], closed: category === "done" })
      }
    }
    const byKey = new Map(groups.map((g) => [g.key, g]))
    for (const t of tasks) {
      const key = pin(t) ?? statusOptionOf(t, options)?.value ?? t.task_status
      const g = byKey.get(key) ?? (t.task_status === "canceled" ? undefined : byKey.get(t.task_status))
      g?.tasks.push(t)
    }
    // Groups with nothing in them step aside; a list with nothing at all
    // keeps To do, so there is somewhere to add the first task.
    const some = groups.filter((g) => g.tasks.length > 0)
    return some.length > 0 ? some : groups.filter((g) => g.key === "todo")
  }
  if (by === "when") {
    const order: NonNullable<TaskGroup["when"]>[] = ["overdue", "today", "week", "later", "none", "done"]
    const groups = new Map(order.map((w) => [w, { key: w, label: WHEN_LABEL[w], when: w, tasks: [] as TaskInfoInterface[], closed: w === "done", danger: w === "overdue" } as TaskGroup]))
    for (const t of tasks) {
      if (t.task_status === "canceled" && !pin(t)) continue
      const w = (pin(t) as TaskGroup["when"]) ?? whenOf(t, now)
      groups.get(w)?.tasks.push(t)
    }
    // Overdue only when there is one; Today always (its empty state is the
    // all-clear); the rest when they hold something.
    return order.map((w) => groups.get(w)!).filter((g) => g.tasks.length > 0 || g.when === "today")
  }
  if (by === "priority") return fixedGroups(tasks, "priority", PRIORITY_GROUPS, (t) => t.task_priority || "")
  if (by === "sla") return fixedGroups(tasks, "sla", SLA_CHOICES.map((c) => ({ ...c, danger: c.tone === "danger" })), (t) => t.task_sla?.state ?? NO_SLA)
  if (by === "project" || by === "assignee" || by === "type") {
    const keyed = KEYED[by]
    const groups = new Map<string, TaskGroup>()
    for (const t of tasks) {
      if (t.task_status === "canceled") continue
      const id = keyed.id(t)
      if (!groups.has(id))
        groups.set(id, {
          key: `${by}:${id}`,
          label: id ? keyed.label(t) : keyed.none,
          tasks: [],
          projectId: by === "project" ? id : undefined,
          workType: by === "type" ? typeOf(t.task_work_type) : undefined,
        })
      groups.get(id)!.tasks.push(t)
    }
    const out = [...groups.values()]
    // Types in their own order: the built-in ones, then the project's.
    if (by === "type") return out.sort((a, b) => compareTypes(a.workType!, b.workType!))
    // Nobody's tasks last.
    return [...out.filter((g) => !g.key.endsWith(":")), ...out.filter((g) => g.key.endsWith(":"))]
  }
  return [{ key: "all", label: "Tasks", tasks: tasks.filter((t) => t.task_status !== "canceled") }]
}

/** How many of a finished group a list shows before "Show N more". */
export const CLOSED_SHOWN = 5
/** How many rows of an open group show before "Show N more", so no group draws hundreds of rows at once. */
export const OPEN_SHOWN = 60

/**
 * A group's count, honest about a list that has loaded only part of its tasks
 * (PROJ-BUG-2). The groups are made from what has arrived, and the server
 * gives no count per group yet, so while more pages remain a group says what
 * it holds so far with a "+" ("Urgent 100+" with 400 urgent tasks in the
 * project); it read "Urgent 100", and on a phone the counts grew as the list
 * scrolled. Once every page is in, the count is exact.
 */
export function groupCount(loaded: number, more: boolean): string {
  return more ? `${loaded}+` : String(loaded)
}

/**
 * The tasks a phone's list asks for a page at a time. It asked for 10, so on
 * the demo a project of 17 tasks read "1+", "2+" and "5+" in its group
 * headers until a scroll brought the rest (PROJ-BUG-2). Fifty holds most
 * projects in one page, so their counts are exact at once; past it a header
 * still says "N+" until the rest arrives. Exact counts at any size are the
 * server's to give (the projects programme's A2).
 */
export const PHONE_PAGE_SIZE = 50

/** A group's header as a row of its own, in a list that draws one row at a time (the phone's). */
export interface GroupHeaderRow {
  kind: "group"
  key: string
  label: string
  /** groupCount: exact, or "N+" while more pages are to load. */
  count: string
  status?: StatusOption
}

/** The tasks grouped, each group led by its header row; empty groups left out. `more`: pages are still to load. */
export function headedRows(tasks: TaskInfoInterface[], grouping: Grouping, options: StatusOption[], more: boolean): (TaskInfoInterface | GroupHeaderRow)[] {
  return groupTasks(tasks, grouping, options)
    .filter((g) => g.tasks.length > 0)
    .flatMap((g) => [{ kind: "group" as const, key: `group:${g.key}`, label: g.label, count: groupCount(g.tasks.length, more), status: g.status }, ...g.tasks])
}
