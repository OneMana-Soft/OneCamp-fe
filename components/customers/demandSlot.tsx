"use client"

// How many customers asked for each task (linear-25), on a project's list rows
// and board cards: the list asks once per page of its tasks (never per row)
// and hands the answer down by context, as a board's card fields come
// (components/task/cardFields). Only this is on the lists' first loads; the
// reads, the chip, a row's blank and the Customers sort come in a chunk of
// their own (components/customers/demandChip) once the list has tasks, handed
// down with the counts, so that chunk imports nothing the lists load. The
// project's views ask through components/customers/demandRead, a loader of its
// own, so a list that never shows the counts (My tasks) carries none of the
// asking, and a project's first load only the loader.
// A guest or a bot is never asked for (the server refuses them too:
// business/Customer DemandFor).

import { createContext, useContext, type ReactNode } from "react"
import type { Demand } from "@/lib/customers/requests"

export interface DemandView {
  /** Each asked-for task's demand, by its uuid; a task nobody asked for is left out. */
  of: Record<string, Demand>
  /**
   * A row's or a card's count: the chip, or for a task nobody asked for a row's blank of the column's width (a card
   * draws nothing). A list's row (components/task/GroupedTaskList) calls it itself: a row is drawn by at most 15
   * components (listWindowRenders), and a component of its own here was one more.
   */
  cell(task: string, card?: boolean): ReactNode
  /** The Customers sort over what has come (byDemand). */
  sort<T extends { task_uuid: string }>(tasks: T[], desc?: boolean): T[]
  /** The table's foot under it while more are to come. */
  more: string
}

export const DemandContext = createContext<DemandView | null>(null)

/** A card's (or a row's) count: nothing until the counts come or for anyone not asked for. */
export function DemandSlot({ task, card }: { task: string; card?: boolean }) {
  return useContext(DemandContext)?.cell(task, card) ?? null
}
