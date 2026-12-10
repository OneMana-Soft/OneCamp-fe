"use client"

import { Component, useCallback, useEffect, useState, type ReactNode } from "react"

import { refetchInboxFeed, snoozeInputOf } from "@/components/activity/inboxSnooze"
import { LATER_DUE_EVENT } from "@/components/later/LaterDueHost"
import type { SnoozeCalls } from "@/components/later/reminderPicker"
import { ReminderPicker } from "@/components/later/useRemindMe"
import { useUndoToast } from "@/components/ui/undoToast"
import { useLaterActions, useLaterList } from "@/hooks/useLater"
import { recountInbox } from "@/lib/activity/inboxRecount"
import { keyPages } from "@/lib/activity/keyPages"
import type { FeedEntry } from "@/lib/activity/notification"
import { OverlayUnavailable } from "@/lib/lazy/overlayUnavailable"

// F2: offline, the first snooze's code can't come; the Inbox stays and the words say what to do.
// Its code is Remind me's next/dynamic (MAIN 02:0x 3 Dec), whose one React.lazy keeps that failure till the page
// reloads: back online a snooze says these words again. That is LIVE's offline limit (C37's fix covers both later).
class SnoozeRoom extends Component<{ onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? <OverlayUnavailable title="Snooze needs a connection the first time" onClose={this.props.onClose} /> : this.props.children
  }
}

const refetch = () => {
  refetchInboxFeed()
  recountInbox()
}

// Up only with a snooze open: its calls, Later's list, and what the Inbox's modules say (the picker takes props).
function Snoozer({ entry, me, put, onClose }: { entry: FeedEntry; me: string | undefined; put: SnoozeCalls["put"]; onClose: () => void }) {
  const offer = useUndoToast()
  const { save, remind: later, remove } = useLaterActions()
  // A snooze's own update says nothing: its Undo toast speaks.
  const remind = (id: string, at: Date | null) => later(id, at, { quiet: true })
  const calls: SnoozeCalls = { save, remind, remove, offer, refetch, put }
  const input = snoozeInputOf(entry, me)
  const items = useLaterList("open").data?.data?.items
  // Its code: Remind me's one next/dynamic entry, the picker's one chunk; its own Suspense waits for it, and code
  // that can't come throws to SnoozeRoom.
  return <ReminderPicker snooze={{ input, pages: keyPages(input.keys), items, calls }} onClose={onClose} />
}

/**
 * Snooze a row (H, or Snooze…; picker and save: reminderPicker's InboxSnoozePicker). `gone` holds its keys till
 * the server leaves them out or they come due (N2). A live row, without the server's keys,
 * can't snooze. The server checks every key.
 */
export function useInboxSnooze(me: string | undefined, onOut?: (e: FeedEntry) => void) {
  const [open, setOpen] = useState<FeedEntry | null>(null)
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set())
  const put = useCallback((keys: readonly string[], out: boolean) => {
    setGone((prev) => {
      const next = new Set(prev)
      for (const k of keys) {
        if (out) next.add(k)
        else next.delete(k)
      }
      return next
    })
  }, [])
  const snooze = useCallback((e: FeedEntry) => {
    // Opening draws Remind me's picker component: next/dynamic asks for its chunk once, on the first open.
    if (e.item.key) setOpen(e)
  }, [])
  useEffect(() => {
    const onDue = (e: Event) => {
      const d = (e as CustomEvent<{ item_type?: string; keys?: string[] }>).detail
      const keys = d?.keys
      if (Array.isArray(keys) && keys.length) put(keys, false)
      // N2: back, unread again; the badge is LaterDueHost's.
      if (d?.item_type === "inbox") refetchInboxFeed()
    }
    window.addEventListener(LATER_DUE_EVENT, onDue)
    return () => window.removeEventListener(LATER_DUE_EVENT, onDue)
  }, [put])
  const close = () => setOpen(null)
  const picker = open && (
    <SnoozeRoom onClose={close}>
      <Snoozer
        entry={open}
        me={me}
        put={(keys, out) => {
          if (out) onOut?.(open)
          put(keys, out)
        }}
        onClose={close}
      />
    </SnoozeRoom>
  )
  return { snooze, gone, picker }
}
