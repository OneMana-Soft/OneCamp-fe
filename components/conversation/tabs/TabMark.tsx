"use client"

import { FileText, FolderKanban, Link2, Lock, Presentation, Table2 } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import type { ConversationTab, TabKind } from "@/lib/conversation/tabs"

/** Each kind's mark, in its camp hue. */
const MARK: Record<TabKind, { Icon: typeof FileText; hue: string }> = {
  doc: { Icon: FileText, hue: "text-camp-sky" },
  board: { Icon: Presentation, hue: "text-camp-berry" },
  table: { Icon: Table2, hue: "text-camp-moss" },
  project: { Icon: FolderKanban, hue: "text-camp-dusk" },
  link: { Icon: Link2, hue: "text-camp-lake" },
}

/** A tab's mark: its kind's, or a lock when the reader can't open it. */
export function TabMark({ tab, className }: { tab: Pick<ConversationTab, "kind" | "locked" | "gone">; className?: string }) {
  if (tab.locked) return <Lock className={cn("size-3.5 shrink-0 text-ink-3", className)} aria-hidden="true" />
  const { Icon, hue } = MARK[tab.kind]
  return <Icon className={cn("size-3.5 shrink-0", tab.gone ? "text-ink-3" : hue, className)} aria-hidden="true" />
}
