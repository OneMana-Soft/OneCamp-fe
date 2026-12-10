"use client"

// The lists' customer counts (linear-25), in a chunk of their own: the reads,
// one per page of a list's tasks, and the chip a row or a card draws. Loaded
// by components/customers/demandSlot once a list has tasks; it imports nothing
// the lists load (the slot hands the chip down). The view it hands down
// (demandView) draws each row's and card's count and sorts the loaded tasks
// by it, so the lists' first loads carry neither.

import { DEMAND_CHANGED, customersWords, readDemand, revenueWords, type Demand } from "@/lib/customers/requests"
import { useEffect } from "react"
import type { DemandView } from "@/components/customers/demandSlot"
import { useIsMember } from "@/hooks/useIsMember"
import { Building2 } from "@/lib/icons"
import { madeOffline } from "@/lib/offline/offlineId"

/** A list's page, as the list reads its tasks (TASK_PAGE) and the most the server counts at once. */
const PAGE = 500
/** How long a page's counts stand for another list (a board after its list): after this it is read again. */
const FRESH_MS = 60_000

const asked = new Map<string, { at: number; demand: Promise<Record<string, Demand>> }>()

function pageOf(tasks: string[]): Promise<Record<string, Demand>> {
  const key = tasks.join(",")
  const had = asked.get(key)
  if (had && Date.now() - had.at < FRESH_MS) return had.demand
  const demand = readDemand(tasks).catch(() => {
    // A failed read draws no counts and is asked again next time.
    asked.delete(key)
    return {}
  })
  asked.set(key, { at: Date.now(), demand })
  return demand
}

/** Reads tasks' demand a page at a time (a page read before is not read again), again whenever a request is added or taken off; answers all of it each time. */
export function watchDemand(tasks: string[], onDemand: (of: Record<string, Demand>) => void): () => void {
  let live = true
  const read = () => {
    const pages: Promise<Record<string, Demand>>[] = []
    for (let i = 0; i < tasks.length; i += PAGE) pages.push(pageOf(tasks.slice(i, i + PAGE)))
    void Promise.all(pages).then((all) => live && onDemand(Object.assign({}, ...all)))
  }
  const changed = () => {
    asked.clear()
    read()
  }
  read()
  window.addEventListener(DEMAND_CHANGED, changed)
  return () => {
    live = false
    window.removeEventListener(DEMAND_CHANGED, changed)
  }
}

export interface DemandReadProps {
  /** The view's tasks, by uuid, in its order. */
  tasks: readonly string[]
  /** The counts as a view (demandView), each time they come; null for anyone not a member, with no tasks, or when nobody asked. */
  onView: (view: DemandView | null) => void
}

/**
 * A project's view's reader of its tasks' counts (loaded by components/customers/demandRead): a member's alone, never
 * asked for a guest or a bot (the server refuses them too: business/Customer DemandFor), a page at a time and again
 * after a request is added or taken off. It draws nothing.
 */
export function DemandRead({ tasks, onView }: DemandReadProps) {
  const member = useIsMember()
  // A task made on this device that the server hasn't got yet is never asked about: nobody can have asked for it, and
  // a device's id never leaves the device (lib/offline/http; offlineTasks' cold start saw this read carry one). Once
  // made, it comes under the server's id and is asked about with the rest.
  const ids = member ? tasks.filter((t) => !madeOffline(t)).join(",") : ""
  useEffect(() => {
    if (!ids) {
      onView(null)
      return
    }
    // Nobody asked for any of them: no view, so no column, no blank and no second draw of the rows and cards.
    return watchDemand(ids.split(","), (of) => onView(Object.keys(of).length ? demandView(of) : null))
  }, [ids, onView])
  return null
}

/** "3" customers with their revenue beside it for the people money is for (the server sends it to them alone), the rest in words for a screen reader and the tip. */
export function DemandChip({ demand, card }: { demand: Demand; card?: boolean }) {
  const money = demand.revenue ? revenueWords(demand.revenue) : ""
  const words = `${customersWords(demand.customers)} asked, in ${demand.requests} ${demand.requests === 1 ? "request" : "requests"}${money ? `, ${money} in revenue` : ""}`
  return (
    <span
      data-demand={demand.customers}
      title={words}
      className={
        card
          ? "inline-flex items-center gap-1 tabular-nums text-ink-2"
          : "inline-flex w-10 shrink-0 items-center justify-end gap-1 text-meta tabular-nums text-ink-2 sm:w-20"
      }
    >
      <Building2 className="size-3 shrink-0 text-brand-text" aria-hidden />
      <span aria-hidden>{demand.customers}</span>
      {money && (
        <span aria-hidden className={card ? "text-ink-3" : "hidden text-ink-3 sm:inline"}>
          · {money}
        </span>
      )}
      <span className="sr-only">{words}</span>
    </span>
  )
}

/** The view a project's views hand their rows and cards (components/customers/demandSlot): each count drawn, the Customers sort and the table's foot under it. */
export function demandView(of: Record<string, Demand>): DemandView {
  return {
    of,
    cell: (task, card) => {
      const demand = of[task]
      if (demand) return <DemandChip demand={demand} card={card} />
      return card ? null : <span className="w-10 shrink-0 sm:w-20" aria-hidden />
    },
    sort: (tasks, desc = true) => byDemand(tasks, of, desc),
    // The sort orders only the tasks loaded so far: the table's foot says so while more are to come. Its words
    // come here, with the counts, rather than on the project's first load.
    more: "Sorted by customers among the tasks shown. Show more",
  }
}

/** The loaded tasks with the most customers (then revenue, then requests) first: the list's Customers sort, over what has come. */
export function byDemand<T extends { task_uuid: string }>(tasks: T[], of: Record<string, Demand>, desc = true): T[] {
  const score = (t: T) => of[t.task_uuid]
  const sign = desc ? -1 : 1
  return [...tasks].sort((a, b) => {
    const x = score(a)
    const y = score(b)
    return sign * ((x?.customers ?? 0) - (y?.customers ?? 0) || (x?.revenue ?? 0) - (y?.revenue ?? 0) || (x?.requests ?? 0) - (y?.requests ?? 0))
  })
}
