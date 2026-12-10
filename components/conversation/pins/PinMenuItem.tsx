"use client"

import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import { useComposerTarget } from "@/components/conversation/ComposerHost"
import { usePins } from "@/components/conversation/pins/usePins"
import { pinLabel, rowConversation } from "@/lib/conversation/pins"
import { Pin, PinOff } from "@/lib/icons"

/**
 * The Pin row's rule (chat B25): a message in a conversation, for those who may
 * pin there; null otherwise. The More trigger reads it too and hands the row only
 * where it holds, so P opens nothing where the menu has no Pin (slack-11 H4).
 */
export function usePinRow(messageId?: string) {
  const conversation = rowConversation(useComposerTarget(), messageId)
  const pins = usePins(conversation)
  return conversation && messageId && pins.canPin ? { conversation, messageId, pins } : null
}

/**
 * "Pin to this channel" or "Unpin from this channel" in a message's More menu
 * (chat B25), where usePinRow holds; nothing otherwise.
 */
export function PinMenuItem({ messageId }: { messageId?: string }) {
  const row = usePinRow(messageId)
  if (!row) return null
  const pinned = row.pins.byMessage.has(row.messageId)
  const Icon = pinned ? PinOff : Pin
  return (
    <DropdownMenuItem onSelect={() => void row.pins.setPin(row.messageId, !pinned)}>
      <Icon className="text-ink-3" aria-hidden="true" /> {pinLabel(row.conversation, pinned)}
    </DropdownMenuItem>
  )
}
