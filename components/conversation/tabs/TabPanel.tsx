"use client"

import Link from "next/link"
import { Suspense } from "react"
import { ArrowUpRight, Lock, Trash2 } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { lazyPiece } from "@/lib/lazy/lazyPiece"
import { WhiteboardEmbed } from "@/components/minimal-tiptap/extensions/whiteboard-embed/WhiteboardEmbed"
import { PieceUnavailable } from "@/lib/lazy/pieceUnavailable"
import { cn } from "@/lib/utils/helpers/cn"
import { DocView, ProjectView } from "@/components/split/lazy"
import { PanelErrorBoundary } from "@/components/error/PanelErrorBoundary"
import { TAB_NOUN, tabCalls, tabHref, tabName, type ConversationTab, type TabbedRef, type TabKind } from "@/lib/conversation/tabs"
import { TabMark } from "./TabMark"
import { useTabs } from "./useTabs"

// Each item's own view, the one its page or its embed draws (never a second
// renderer), fetched when a tab of its kind first opens. The table's and the
// whiteboard's embeds come with this panel (itself loaded lazily): a doc's
// blocks import them too, and a module loaded lazily is never imported
// statically as well (lib/lazy/lazyStaticGuard); each loads its own grid or
// canvas lazily inside.
const unavailable = (what: string) => ({ failed: ({ retry }: { retry: () => void }) => <PieceUnavailable what={what} retry={retry} /> })
// A table comes through the doc's own blocks, TableEmbed's one way in (blocks/docOnly, chat B16-6).
const TableEmbed = lazyPiece(() => import("@/components/minimal-tiptap/blocks/docOnly").then((m) => ({ default: m.TableEmbedCard })), unavailable("this table"))

/** The kinds whose view draws no head of its own: the panel draws theirs. */
const HEADLESS = new Set<TabKind>(["doc", "project"])

/**
 * The open tab (chat B16), in the messages' place: the item live, by its own
 * view (a doc's editor, a project's list or board, a table's grid, a
 * whiteboard's canvas), so editing it follows the item's own rule. A doc's
 * and a project's view have no head of their own, so the panel draws one (the
 * tab's name, "Open in full" to its page); a table's and a whiteboard's embed
 * draw theirs (its name, a link to its page), and only that one shows. A tab
 * the reader can't open says so and offers to
 * ask for access on the item's page, which names nothing it shouldn't; one
 * whose item was deleted says that.
 */
export function TabPanel({ conversation, tabId, onClose, phone }: { conversation: TabbedRef; tabId: string; onClose: () => void; phone: boolean }) {
  const { tabs, run } = useTabs(conversation)
  const tab = tabs?.tabs?.find((t) => t.id === tabId)
  if (!tab) return <div aria-busy="true" className="flex-1 animate-pulse bg-sunken/40 motion-reduce:animate-none" />
  const href = tabHref(tab)

  return (
    <section data-tab-panel={tab.kind} aria-label={`${tabName(tab)} tab`} className="flex min-h-0 flex-1 flex-col overflow-hidden bg-sheet">
      {!tab.locked && !tab.gone && HEADLESS.has(tab.kind) ? (
        <div className={cn("flex h-9 shrink-0 items-center gap-2 border-b border-line text-ui-sm", phone ? "px-3" : "px-5")}>
          <TabMark tab={tab} />
          <span className="min-w-0 truncate text-ink-2">{tabName(tab)}</span>
          <span className="flex-1" />
          {href ? (
            <Link href={href} className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-meta text-ink-2 hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-ring">
              Open in full <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </Link>
          ) : null}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {/* A doc's or a project's view whose code didn't come (next/dynamic throws it) says so in the tab's place,
            with Try again and Close, as a split pane's does; the conversation carries on. */}
        <PanelErrorBoundary resetKey={tab.id} onClose={onClose} closeLabel="Close this tab">
          <TabBody tab={tab} phone={phone} onRemove={tab.can_change ? async () => void ((await run("remove the tab", () => tabCalls.remove(conversation, tab.id))) && onClose()) : undefined} />
        </PanelErrorBoundary>
      </div>
    </section>
  )
}

function TabBody({ tab, phone, onRemove }: { tab: ConversationTab; phone: boolean; onRemove?: () => Promise<void> }) {
  const noun = TAB_NOUN[tab.kind].toLowerCase()
  const href = tabHref(tab)
  if (tab.locked) {
    return (
      <EmptyState
        icon={Lock}
        title={`You can't open this ${noun}`}
        description="Someone pinned it here, but it hasn't been shared with you. Ask for access and its owner will hear from you."
        action={
          href ? (
            <Button asChild>
              <Link href={href}>Ask for access</Link>
            </Button>
          ) : undefined
        }
        className="mt-16"
      />
    )
  }
  if (tab.gone || !tab.item_id) {
    return (
      <EmptyState
        icon={Trash2}
        title={`This ${noun} was deleted`}
        description="The tab stays until someone removes it."
        action={
          onRemove ? (
            <Button variant="secondary" onClick={() => void onRemove()}>
              Remove tab
            </Button>
          ) : undefined
        }
        className="mt-16"
      />
    )
  }
  const pad = phone ? "p-3" : "px-5 py-4"
  switch (tab.kind) {
    case "doc":
      // The split pane's own lazy entries, issued from the layout's module (components/split/lazy).
      return <DocView docId={tab.item_id} />
    case "project":
      return <ProjectView projectId={tab.item_id} />
    case "table":
      return (
        <div className={pad}>
          {/* Its own boundary: while the doc's blocks come, the tab holds the card's room, and its head stays. */}
          <Suspense fallback={<div aria-busy="true" data-table-tab-loading="" className="min-h-[240px]" />}>
            <TableEmbed tableId={tab.item_id} fill onRemove={onRemove ? () => void onRemove() : undefined} />
          </Suspense>
        </div>
      )
    case "board":
      return (
        <div className={pad}>
          <WhiteboardEmbed boardId={tab.item_id} fill />
        </div>
      )
    default:
      return null
  }
}
