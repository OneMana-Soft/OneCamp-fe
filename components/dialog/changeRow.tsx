"use client"

// One change from a resource's record, as a "Viewed by" dialog's Recent changes
// (components/dialog/viewInsights) and a board's Link history in its share
// dialog (components/dialog/boardGuestInvite) list them: one copy, in a file of
// its own, so the share dialog draws it without the insights' strip and reads.

import { useRelativeTime } from "@/hooks/useRelativeTime"

/** A change as the record answers it: what, in words, by whom, and when. */
export type InsightEvent = { action: string; summary: string; actor_kind?: string; actor?: string; at: string }

export function ChangeRow({ event }: { event: InsightEvent }) {
  const when = useRelativeTime(event.at)
  const who = event.actor_kind === "system" ? "OneCamp" : event.actor_kind === "agent" ? `An agent for ${event.actor || "someone"}` : event.actor || "Someone"
  return (
    <li className="flex flex-col gap-0.5 rounded-md px-2 py-1.5">
      <span className="text-sm text-foreground">{event.summary}</span>
      <span className="text-xs text-ink-3">
        {who} · {when || "just now"}
      </span>
    </li>
  )
}
