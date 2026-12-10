import { DueLabel } from "@/components/task/DueLabel"
import { AwayMark } from "@/components/ui/AwayMark"
import { dueWhileAwayWords } from "@/components/task/dueWhileAwayWords"
import type { TaskDueProps } from "@/components/task/TaskDueSlot"

/**
 * DueLabel, and the away mark labelled "Due while Maya is away" for a task the server marked due_while_away (members
 * alone). The project's list, board and Timeline hand it down through TaskDueSlot; My Tasks (whose reads never carry
 * the mark) and a guest's row (F2) never import it.
 */
export function DueAwayLabel({ task, ...p }: TaskDueProps) {
  const away = dueWhileAwayWords(task)
  const words = DueLabel(p)
  return away && words ? <span className="inline-flex shrink-0 items-center gap-1">{words}<AwayMark label={away} data-due-away="" className="size-3 shrink-0 text-camp-sky-ink" /></span> : words
}
