"use client"

import type { MouseEvent, ReactNode } from "react"
import { useDispatch } from "react-redux"
import { useComposerTarget } from "@/components/conversation/ComposerHost"
import type { UnreadKit, UnreadScope } from "@/components/conversation/markUnread"
import { unreadWork, useMarkUnread } from "@/components/conversation/useMarkUnread"
import { UnreadSlot } from "@/components/conversation/unreadSlot"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { rowConversation } from "@/lib/conversation/pins"
import { isThread, type Target } from "@/lib/conversation/types"
import { Mail } from "@/lib/icons"

// Mark unread on a computer: Alt-click (D-SD3) and the More menu's row (chat B27). A conversation's list
// (baseMessageCard) takes it from here; its thread panel hands it to messageContent through UnreadSlot.

/** Where Mark unread acts: the message's conversation, or the thread a reply is in. */
export function unreadScopeOf(target: Target | null, messageId?: string): UnreadScope | null {
  const conversation = rowConversation(target, messageId)
  return conversation ? { conversation } : target && messageId && isThread(target) ? { thread: target.root } : null
}

/** Alt-click marks a message unread (the click's rules are the chunk's); with nowhere to mark, nothing loads. */
export function unreadOnAlt(e: MouseEvent, target: Target | null, dispatch: UnreadKit["dispatch"], messageId?: string) {
  const scope = e.altKey ? unreadScopeOf(target, messageId) : null
  if (scope) unreadWork(dispatch, (m, kit) => m.unreadOnAltClick(kit, scope, messageId, e))
}

export function useUnreadOnAltClick(messageId?: string) {
  const target = useComposerTarget()
  const dispatch = useDispatch()
  return (e: MouseEvent) => unreadOnAlt(e, target, dispatch, messageId)
}

/** The Mark unread row's rule: its words and work where the menu draws it, null where it draws nothing. */
function useUnreadRow(messageId?: string) {
  return useMarkUnread(unreadScopeOf(useComposerTarget(), messageId), messageId)
}

/** Mark unread, or Mark thread unread on a followed thread's reply, in a message's More menu. */
export function MarkUnreadMenuItem({ messageId }: { messageId?: string }) {
  const unread = useUnreadRow(messageId)
  return unread && (
    <DropdownMenuItem disabled={unread.busy} onSelect={unread.run}>
      {/* Mail, the envelope of "mark as unread", as on the phone's sheet: every route that draws this row already
          loads it, so the row brings no icon of its own (a new one would re-cut the task panel's lazy pool). */}
      <Mail className="text-ink-3" aria-hidden="true" /> {unread.label}
    </DropdownMenuItem>
  )
}
// The row comes with its rule: the More trigger, which reaches this file only through the row its list hands
// it, reads the rule to hand the row only where it draws, so U opens nothing where the menu has none (slack-11 H4).
MarkUnreadMenuItem.useRow = useUnreadRow

export const desktopUnread = { unreadOnAlt, MarkUnreadMenuItem }

/** A thread panel's messages offer a computer's Mark unread. */
export const DesktopUnread = ({ children }: { children: ReactNode }) => <UnreadSlot.Provider value={desktopUnread}>{children}</UnreadSlot.Provider>
