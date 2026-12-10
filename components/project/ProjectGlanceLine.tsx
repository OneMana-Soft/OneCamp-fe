"use client"

import { useCallback, useEffect, useRef } from "react"

import { CountTick } from "@/components/ui/CountTick"
import { useFetch } from "@/hooks/useFetch"
import type { ProjectGlance } from "@/lib/utils/projectGlance"
import { cn } from "@/lib/utils/helpers/cn"
import { browserTZ } from "@/lib/utils/timeZone"
import { glancePath, rereadGlance, type GlanceAnswer } from "@/lib/work/glance"

// What the realtime engine tells when a project's tasks were heard changing
// (hooks/useWorkChanges PROJECT_TASKS_EVENT): its detail is the project's id,
// or none for every project. A name, not an import: the line brings nothing
// of the engine, and fetches nothing of its own (app/firstLoad.test).
const PROJECT_TASKS_EVENT = "onecamp:project-tasks"

/**
 * Where a project stands, in one meta row (design v3, work.md W16): "6 open ·
 * 1 overdue · 4 due this week · 11 done", each number at 510 in ink and
 * ticking when it changes, the words in ink-2, "overdue" in danger ink only
 * above zero, with 3 px dots between. The four numbers are the server's
 * (lib/work/glance): counted over what the board list shows the reader, in
 * their day, and read again once for a burst of the project's task changes,
 * theirs included, which the realtime engine tells it of on every view.
 */
export type GlanceKind = "open" | "overdue" | "week" | "done"

const LINK = "-mx-1 rounded-sm px-1 underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-ring"

export function ProjectGlanceLine({ projectId, className, onGlance, onPick, triage }: { projectId: string; className?: string; onGlance?: (g: ProjectGlance) => void; /** Each count filters the list to what it counts (work.md W16). */ onPick?: (kind: GlanceKind) => void; triage?: { count: number; onOpen: () => void } }) {
  // Four numbers, where the whole board list was read for them (V-1242 C).
  const glance = useFetch<GlanceAnswer>(projectId ? glancePath(projectId, browserTZ()) : "")
  const counts = glance.data?.data
  // Live as the board and the list are: a change to the project's tasks
  // (anyone's, the reader's own once the server has it, heard on its topic or
  // caught up after the connection was away) reads the counts once for the
  // burst (lib/work/glance). The engine hears the topic on every view: the
  // member's settings name it, so the connection holds it from the start.
  const { mutate } = glance
  const again = useCallback(() => rereadGlance(projectId, () => void mutate()), [projectId, mutate])
  useEffect(() => {
    if (!projectId) return
    const heard = (e: Event) => {
      const project = (e as CustomEvent<string | undefined>).detail
      if (!project || project === projectId) again()
    }
    window.addEventListener(PROJECT_TASKS_EVENT, heard)
    return () => window.removeEventListener(PROJECT_TASKS_EVENT, heard)
  }, [projectId, again])
  const g: ProjectGlance | null = counts ? { open: counts.open, done: counts.done, overdue: counts.overdue, dueSoon: counts.due_this_week } : null
  const told = useRef("")
  useEffect(() => {
    if (!g || !onGlance) return
    const key = `${g.open}:${g.done}:${g.overdue}:${g.dueSoon}`
    if (key === told.current) return
    told.current = key
    onGlance(g)
  })
  // Its line held while it loads, so what's under it doesn't move when it arrives.
  if (!g) return <p aria-hidden className={cn("h-[18px] text-ui-sm", className)} />
  // No tasks, but requests wait in Triage (where its tab is drawn): the way there (V-1156).
  if (g.open === 0 && g.done === 0)
    return (
      <p className={cn("text-ui-sm text-ink-2", className)}>
        {triage?.count ? <button type="button" data-touch-target="" onClick={triage.onOpen} className={LINK}>{triage.count} waiting in Triage</button> : "No tasks yet"}
      </p>
    )
  const parts: { n: number; word: string; kind: GlanceKind; late?: boolean }[] = [{ n: g.open, word: "open", kind: "open" }]
  if (g.overdue > 0) parts.push({ n: g.overdue, word: "overdue", kind: "overdue", late: true })
  if (g.dueSoon > 0) parts.push({ n: g.dueSoon, word: "due this week", kind: "week" })
  if (g.done > 0) parts.push({ n: g.done, word: "done", kind: "done" })
  // Where the width runs out (a phone's header beside its "..." button), the
  // counts wrap to a second row, each whole, rather than the last running
  // under the button (V-1335). Given its own width (the desktop header's
  // shrink-0), the line is one row. On a phone the dots go: the numbers in
  // ink part the counts, four short ones fit one row at 390, and a second
  // row never starts with a dot.
  return (
    <p data-glance="" className={cn("flex min-w-0 flex-wrap items-center gap-x-[14px] gap-y-1 whitespace-nowrap text-ui-sm text-ink-2", className)}>
      {parts.map((part, i) => (
        <span key={part.word} className="inline-flex items-center gap-[14px]">
          {i > 0 && <span aria-hidden="true" className="text-ink-4 max-sm:hidden">·</span>}
          {onPick ? (
            <button
              type="button"
              data-touch-target=""
              data-glance-count={part.kind}
              onClick={() => onPick(part.kind)}
              title={`Show the ${part.word} tasks`}
              className={cn(LINK, part.late && "text-danger-ink")}
            >
              <CountTick value={part.n} className={cn("font-[510]", part.late ? "text-danger-ink" : "text-foreground")} /> {part.word}
            </button>
          ) : (
            <span className={cn(part.late && "text-danger-ink")}>
              <CountTick value={part.n} className={cn("font-[510]", part.late ? "text-danger-ink" : "text-foreground")} /> {part.word}
            </span>
          )}
        </span>
      ))}
    </p>
  )
}
