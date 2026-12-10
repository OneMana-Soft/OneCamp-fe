"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { ArrowLeft, ArrowRight, ArrowUpRight, ExternalLink, Pencil, Trash2 } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { movedIds, tabCalls, tabHref, tabName, type ConversationTab, type ConversationTabs, type TabbedRef } from "@/lib/conversation/tabs"
import type { useTabs } from "./useTabs"

/** The longest a tab's own name may be (business/ConversationTab MaxLabel). */
const MAX_LABEL = 80

/**
 * The open tab's menu (chat B16): open it in full, and, as the reader may,
 * rename it, move it left or right, or remove it. A sheet on a phone (the
 * dropdown's own sheet mode), and so is the rename dialog, its actions pinned
 * at its foot. A link's is the same, beside it (it never opens here): Open
 * link opens it in a new window, as the tab itself does.
 */
export function TabMenu({
  conversation,
  tab,
  tabs,
  run,
  onRemoved,
  children,
}: {
  conversation: TabbedRef
  tab: ConversationTab
  tabs: ConversationTabs
  run: ReturnType<typeof useTabs>["run"]
  /** After the tab is removed (the open tab's: Messages again). */
  onRemoved?: () => void
  children: ReactNode
}) {
  const [renaming, setRenaming] = useState(false)
  const at = tabs.tabs.findIndex((t) => t.id === tab.id)
  const href = tabHref(tab)
  const move = (by: number) => void run("move the tab", () => tabCalls.order(conversation, movedIds(tabs.tabs, tab.id, by)))
  const remove = async () => {
    if (await run("remove the tab", () => tabCalls.remove(conversation, tab.id))) onRemoved?.()
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="pop-surface w-56 p-1">
          {href && !tab.locked && !tab.gone ? (
            <DropdownMenuItem asChild>
              {tab.kind === "link" ? (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="text-ink-3" aria-hidden="true" /> Open link
                </a>
              ) : (
                <Link href={href}>
                  <ArrowUpRight className="text-ink-3" aria-hidden="true" /> Open in full
                </Link>
              )}
            </DropdownMenuItem>
          ) : null}
          {tab.can_change && !tab.locked && !tab.gone ? (
            <DropdownMenuItem onSelect={() => setRenaming(true)}>
              <Pencil className="text-ink-3" aria-hidden="true" /> Rename
            </DropdownMenuItem>
          ) : null}
          {tabs.can_add && tabs.tabs.length > 1 ? (
            <>
              <DropdownMenuItem disabled={at <= 0} onSelect={() => move(-1)}>
                <ArrowLeft className="text-ink-3" aria-hidden="true" /> Move left
              </DropdownMenuItem>
              <DropdownMenuItem disabled={at < 0 || at >= tabs.tabs.length - 1} onSelect={() => move(1)}>
                <ArrowRight className="text-ink-3" aria-hidden="true" /> Move right
              </DropdownMenuItem>
            </>
          ) : null}
          {tab.can_change ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-danger-ink" onSelect={() => void remove()}>
                <Trash2 aria-hidden="true" /> Remove tab
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {renaming ? <RenameTab tab={tab} onClose={() => setRenaming(false)} onSave={(label) => run("rename the tab", () => tabCalls.rename(conversation, tab.id, label))} /> : null}
    </>
  )
}

/** A name as the server keeps it: trimmed, its runs of space one space. */
const cleanName = (name: string) => name.trim().replace(/\s+/g, " ")

/**
 * Names a tab; an empty name goes back to its item's own title. Save waits
 * for a change: the field starts on the name shown (the item's title when the
 * tab has no name of its own), and saving that untouched would make the title
 * the tab's own name, so it would no longer follow the item's.
 */
function RenameTab({ tab, onClose, onSave }: { tab: ConversationTab; onClose: () => void; onSave: (label: string) => Promise<unknown> }) {
  const [start] = useState(() => tab.label ?? tabName(tab))
  const [label, setLabel] = useState(start)
  const [saving, setSaving] = useState(false)
  const changed = cleanName(label) !== cleanName(start)
  const save = async () => {
    if (!changed) return
    setSaving(true)
    const done = await onSave(cleanName(label))
    setSaving(false)
    if (done) onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Rename tab</DialogTitle>
          <DialogDescription>
            Everyone in the conversation sees this name. Leave it empty to use {tab.kind === "link" ? "the link's site" : "the item's own title"}.
          </DialogDescription>
        </DialogHeader>
        <form
          id="rename-tab"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <Input aria-label="Tab name" value={label} maxLength={MAX_LABEL} onChange={(e) => setLabel(e.target.value)} />
        </form>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="rename-tab" busy={saving} disabled={!changed}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
