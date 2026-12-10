"use client"

import { PartLater, PartRetry } from "@/components/ui/part-retry"
import { NO_PROJECT_FOR_TASKS } from "@/hooks/useProjectsForNewTask"
import type { OwnListStatus } from "@/hooks/useOwnList"
import { cn } from "@/lib/utils/helpers/cn"

/**
 * What a picker of the projects for new tasks says in place of its list when
 * it has none to show: none (why, and whom to ask), offline (they come when
 * the network does) or a failed read (Try again). Nothing while it loads or
 * once it has projects: the picker says those itself. Visible words that wrap,
 * so a phone shows the reason whole.
 */
export function ProjectsForNewTaskNote({ status, none, retry, className }: { status: OwnListStatus; none: boolean; retry: () => void; className?: string }) {
  if (status === "failed") return <PartRetry what="your projects" retry={retry} className={className} />
  if (status === "offline") return <PartLater className={className}>Your projects load when you&apos;re back online</PartLater>
  if (status === "ready" && none) return <p className={cn("text-meta text-ink-2", className)}>{NO_PROJECT_FOR_TASKS}</p>
  return null
}
