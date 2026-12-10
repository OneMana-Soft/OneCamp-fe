import type { Cell } from "@/lib/board/lanes"
import { canEditTask, canSetAssignee, canSetPlan, canSetStatus } from "@/lib/work/access"
import type { ProjectLike, TaskLike, WorkAccess } from "@/lib/work/types"
import type { TaskInfoInterface } from "@/types/task"

/**
 * Whether the project's rules let the reader move a task into status s, and so
 * make one there (project_access.move_into, from a board's read): s's own rule,
 * else its category's, as the server's gate reads them. Yes where neither has
 * one; the server still refuses in words what a rule doesn't allow.
 */
export function mayMoveInto(a: WorkAccess, s: { value: string; category: string }): boolean {
  return a.move_into?.[s.value] ?? a.move_into?.[s.category] ?? true
}

/** Whether the reader may pick task t up on a board of statuses: to change it, or only its status. */
export const mayLift = (t: TaskLike, me?: string, p?: ProjectLike | null) => canEditTask(t, me, p) || canSetStatus(t, me, p)

/**
 * Whether a drop of task t keeps its place in the project's order: the reader may not change the task, only its
 * status (and, by mayDrop, its lane), and a place is a change of the task, so the server sets the status and leaves
 * the card's rank (controllers/Task MoveTask). The board shows such a drop where the server puts it (placeByRank).
 */
export const keepsPlace = (t: TaskLike, me?: string, p?: ProjectLike | null) => !canEditTask(t, me, p)

type Ranked = Pick<TaskInfoInterface, "task_uuid" | "task_rank" | "task_created_at">
// business/TaskRank's order: by rank, or minus its creation in ms where it has none; then the newer first; then by id.
const createdMs = (t: Ranked) => Date.parse(t.task_created_at ?? "") || 0
const sortsBefore = (a: Ranked, b: Ranked) => {
  const ra = a.task_rank ?? -createdMs(a)
  const rb = b.task_rank ?? -createdMs(b)
  if (ra !== rb) return ra < rb
  if (createdMs(a) !== createdMs(b)) return createdMs(a) > createdMs(b)
  return a.task_uuid < b.task_uuid
}

/** Where task t lands among cards (a column without it, in the board's order) when its drop keeps its place: before the first it sorts ahead of. */
export function placeByRank(cards: Ranked[], t: Ranked): number {
  const i = cards.findIndex((c) => sortsBefore(t, c))
  return i < 0 ? cards.length : i
}

/**
 * Whether the reader may drop task t from one list of a board of statuses into another, by what the drop changes
 * (task_access): into another column its status, into another lane its assignee or its priority (laneBy), to a new
 * place in its own column the task itself (its place in the project's order). A role of parts, such as QA's comment
 * and status, carries cards from column to column and changes nothing else. A drop it may not make goes back.
 */
export function mayDrop(t: TaskLike, from: Cell, to: Cell, laneBy: string, me?: string, p?: ProjectLike | null): boolean {
  const lane = laneBy === "priority" ? canSetPlan : canSetAssignee
  return (from.column === to.column ? canEditTask(t, me, p) : canSetStatus(t, me, p)) && (from.lane === to.lane || lane(t, me, p))
}
