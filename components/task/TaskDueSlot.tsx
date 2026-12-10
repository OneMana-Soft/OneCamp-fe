"use client"

// A task row's due date. The shared rows (GroupedTaskList, TaskListTask, the
// board's card) draw it through TaskDue; a view whose read carries more of the
// task hands down its own label here. Only the project's list, board and
// Timeline reads carry due_while_away (calendar basecamp-37), so the project's
// views hand down DueAwayLabel and My Tasks ships none of the away code.

import { createContext, useContext, type ReactNode } from "react"
import { DueLabel } from "@/components/task/DueLabel"
import type { dueWhileAwayWords } from "@/components/task/dueWhileAwayWords"

export type TaskDueProps = Parameters<typeof DueLabel>[0] & { task: Parameters<typeof dueWhileAwayWords>[0] }

/** The due-date label the rows below draw: the plain DueLabel unless a view hands down another. */
export const TaskDueSlot = createContext<(p: TaskDueProps) => ReactNode>(({ task: _, ...p }) => DueLabel(p))

export function TaskDue(p: TaskDueProps) {
  const Due = useContext(TaskDueSlot)
  return <Due {...p} />
}
