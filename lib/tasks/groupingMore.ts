/**
 * Grouping a task list by any value (linear-30), sub-grouping, and the groups
 * a person hid in a view (kept in this browser while a view is open): loaded
 * when a list asks for any of them (useGroupingMore), so a list grouped as it
 * opens (by status, by date) never fetches it. lib/tasks/grouping hands it
 * what it needs of the core (its own grouping, splitTags): a lazy module
 * never imports the shared core (it would be copied into this chunk).
 *
 *   labels     by tag, A to Z: a task is in each of its tags' groups.
 *   milestone  by milestone, A to Z (a project list's rows carry theirs).
 *   field:<id> by a custom field with discrete values (select, multi-select,
 *              person, checkbox), in its options' order; a multi-select task
 *              is in each of its options' groups.
 *
 * The tasks with no value go last ("No labels"). A second grouping (`then`)
 * splits each group into sub-groups, flattened in order: the group first, as
 * their head (its header alone, with its count), then its sub-groups, each
 * naming its `parent`. GroupedTaskList draws a head as any group, with its
 * rows shut (arrange).
 */
import type { GroupContext, Grouping, TaskGroup } from "@/lib/tasks/grouping"
import { GROUPABLE_FIELDS } from "@/lib/tasks/groupingChoices"
import type { TaskInfoInterface } from "@/types/task"

/** What the core lends: its own one-level grouping, and how a task's tags are read. */
interface Core {
  once: (tasks: TaskInfoInterface[], by: Grouping) => TaskGroup[]
  splitTags: (label: string | null | undefined) => string[]
}

type Values = { of: (t: TaskInfoInterface) => { id: string; label: string }[]; none: string; order?: string[] }

/** What a grouping by a value reads of a task, or null when `by` isn't one (or names a field it can't group by). */
function valuesOf(by: Grouping, ctx: GroupContext, core: Core): Values | null {
  if (by === "labels") return { of: (t) => core.splitTags(t.task_label).map((l) => ({ id: l.toLowerCase(), label: l })), none: "No labels" }
  if (by === "milestone") return { of: (t) => (t.task_milestone ? [{ id: t.task_milestone.id, label: t.task_milestone.name }] : []), none: "No milestone" }
  const field = by.startsWith("field:") ? ctx.fields?.find((f) => f.id === by.slice(6) && GROUPABLE_FIELDS.includes(f.type)) : undefined
  if (!field) return null
  const none = `No ${field.name}`
  if (field.type === "checkbox") return { of: (t) => (t.task_fields?.[field.id] === true ? [{ id: "true", label: field.name }] : []), none }
  if (field.type === "person") {
    return {
      of: (t) => {
        const v = t.task_fields?.[field.id]
        return typeof v === "string" && v ? [{ id: v, label: ctx.nameOf?.(v) ?? "Someone" }] : []
      },
      none,
    }
  }
  const label = new Map(field.options.map((o) => [o.id, o.label]))
  return {
    of: (t) => {
      const v = t.task_fields?.[field.id]
      return (Array.isArray(v) ? v : typeof v === "string" ? [v] : []).filter((id) => label.has(id)).map((id) => ({ id, label: label.get(id)! }))
    },
    none,
    order: field.options.map((o) => o.id),
  }
}

/** Groups by a value: in the value's order, else A to Z; the tasks with none last; cancelled work left out. */
function valueGroups(tasks: TaskInfoInterface[], by: Grouping, read: Values): TaskGroup[] {
  const groups = new Map<string, TaskGroup>()
  const add = (id: string, label: string, t: TaskInfoInterface) => {
    if (!groups.has(id)) groups.set(id, { key: `${by}:${id}`, label, tasks: [] })
    groups.get(id)!.tasks.push(t)
  }
  for (const t of tasks) {
    if (t.task_status === "canceled") continue
    const values = read.of(t)
    if (values.length === 0) add("", read.none, t)
    for (const v of values) add(v.id, v.label, t)
  }
  const rank = (g: TaskGroup) => (read.order ? read.order.indexOf(g.key.slice(by.length + 1)) : 0)
  const some = [...groups.values()].filter((g) => g.key !== `${by}:`)
  some.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
  const none = groups.get("")
  return none ? [...some, none] : some
}

/** One level of groups: by a value when `by` is one, else the core's own. */
function level(tasks: TaskInfoInterface[], by: Grouping, ctx: GroupContext, core: Core): TaskGroup[] {
  const values = valuesOf(by, ctx, core)
  return values ? valueGroups(tasks, by, values) : core.once(tasks, by)
}

/** The list's groups by `by`, each split by ctx.then when there is one. A list grouped by none
 *  is never split: Display hides Sub-grouping then, so one left from before couldn't be cleared. */
export function groupMore(tasks: TaskInfoInterface[], by: Grouping, ctx: GroupContext, core: Core): TaskGroup[] {
  const groups = level(tasks, by, ctx, core)
  const then = ctx.then
  if (!then || then === "none" || then === by || by === "none") return groups
  return groups.flatMap((g) => {
    // A sub-group keeps what its group says of a task added in it (its status, its date).
    const subs = level(g.tasks, then, ctx, core)
      .filter((s) => s.tasks.length > 0)
      .map((s) => ({
        ...s,
        key: `${g.key}/${s.key}`,
        status: g.status ?? s.status,
        when: g.when ?? s.when,
        projectId: g.projectId ?? s.projectId,
        closed: g.closed || s.closed,
        parent: g.key,
      }))
    // The group heads its sub-groups (a group with none is left out).
    return subs.length ? [{ ...g, tasks: [], count: g.tasks.length }, ...subs] : []
  })
}

/**
 * The groups a list draws, and those whose rows are shut: a hidden group's
 * sub-groups aren't drawn at all, and a head draws its header alone (its
 * tasks are drawn in its sub-groups), so its rows are always shut.
 */
export function arrange(groups: TaskGroup[], collapsed: Set<string>): { drawn: TaskGroup[]; shut: Set<string> } {
  if (!groups.some((g) => g.parent)) return { drawn: groups, shut: collapsed }
  const drawn = groups.filter((g) => !g.parent || !collapsed.has(g.parent))
  return { drawn, shut: new Set([...collapsed, ...drawn.filter((g) => g.count !== undefined).map((g) => g.key)]) }
}

/** The groups a person hid in a list (and view), in this browser (linear-30): kept only while a view is open. */
const COLLAPSED_KEY = (key: string) => `oc_list_collapsed:${key}`

function readCollapsed(key: string): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_KEY(key))
    return raw ? new Set(JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}

/** A list's hidden groups for its view (`key`), when it is on one and they were kept. */
export function restore(key: string | undefined, set: (keys: Set<string>) => void) {
  const kept = key && readCollapsed(key)
  if (kept) set(kept)
}

/** Keeps a list's hidden groups for its view (`key`); a list on no view keeps none. */
export function keep(key: string | undefined, keys: Set<string>) {
  if (!key) return
  try {
    window.localStorage.setItem(COLLAPSED_KEY(key), JSON.stringify([...keys]))
  } catch {
    /* private mode */
  }
}
