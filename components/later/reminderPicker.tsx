"use client"

import { useId, useState } from "react"

import { Button } from "@/components/ui/button"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { WhenField } from "@/components/ui/when-field"
import { toLocalInputValue } from "@/lib/messages/schedulePresets"
import { whenProblem } from "@/lib/time/whenWords"
import { reminderChoices, reminderLabel } from "@/lib/utils/later"
import type { LaterItem, SaveLaterInput } from "@/services/laterService"

/**
 * Remind me: a moment of the person's choosing, within the next year (the
 * server's, ValidateRemindAt, WhenField's own window), in words ("tomorrow
 * 9", "next Monday") or the app's date and time fields (D14), for a message,
 * a task, a doc or a project. A dialog on a computer, the phone's sheet with
 * its actions pinned in the footer (ResponsiveDialog). Loaded when Pick a
 * date and time… is chosen: the bookmark sits on every message.
 */
/** Remind me's own words; a snooze asks in its own ("Snooze until", useInboxSnooze). */
const REMIND_WORDS = {
  title: "Remind me",
  description: "It comes back to the top of Later, and to your phone if notifications are on.",
  submit: "Set reminder",
}

function ReminderPicker({
  initial,
  onPick,
  onClose,
  title = REMIND_WORDS.title,
  description = REMIND_WORDS.description,
  submit = REMIND_WORDS.submit,
}: { initial?: Date; onPick: (at: Date) => void; onClose: () => void; title?: string; description?: string; submit?: string }) {
  const now = new Date()
  const formId = useId()
  const problemId = useId()
  // Read as it opens: the reminder set while still ahead, else tomorrow morning.
  const [value, setValue] = useState(() => toLocalInputValue(initial && initial > now ? initial : reminderChoices(now).find((c) => c.key === "tomorrow")!.at))
  const at = value ? new Date(value) : null
  const problem = whenProblem(at, now)
  return (
    <ResponsiveDialog
      title={title}
      description={description}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={Boolean(problem)} aria-describedby={problem ? problemId : undefined}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        data-reminder-picker=""
        onSubmit={(e) => {
          e.preventDefault()
          if (!problem && at) onPick(at)
        }}
      >
        <WhenField value={value} onChange={setValue} onPick={onPick} messageId={problemId} />
      </form>
    </ResponsiveDialog>
  )
}

/** The Inbox's calls for a snooze (useInboxSnooze): Later's, the Undo toast and the refetch, handed in. */
export interface SnoozeCalls {
  save: (input: SaveLaterInput, how: { quiet: boolean }) => Promise<LaterItem>
  remind: (id: string, at: Date | null) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  /** The Undo toast (useUndoToast). */
  offer: (title: string, undo: () => unknown) => void
  /** The feed and the badge read the server's answer again. */
  refetch: () => void
  /** Takes keys out of the Inbox in view, or puts them back. */
  put: (keys: readonly string[], out: boolean) => void
}

/** What a snooze hands the picker (useInboxSnooze): the row's input, its pages of keys, Later's open items and its calls. */
export interface SnoozeAsk {
  input: Omit<SaveLaterInput, "remind_at"> & { keys: string[] }
  pages: string[][]
  /** Later's open entries. */
  items?: readonly LaterItem[]
  calls: SnoozeCalls
}

const QUIET = { quiet: true }

/** A row's open snooze, by its keys as a SET: Later sorts them, so its item_id is never surely the row's head. */
export function savedSnoozeOf(items: readonly LaterItem[] | undefined, keys: readonly string[]): LaterItem | undefined {
  const want = new Set(keys)
  return items?.find((i) => {
    if (i.item_type !== "inbox") return false
    const has = new Set(i.keys?.length ? i.keys : [i.item_id])
    return has.size === want.size && [...want].every((k) => has.has(k))
  })
}

/** The picker, as a snooze asks it. */
const SNOOZE_WORDS = { title: "Snooze until", description: "It leaves your Inbox till then, and comes back unread.", submit: "Snooze" }

/** "tomorrow, 9:00 AM", "Mon, 9:00 AM": the picker's own words for the time. */
function inWords(at: Date): string {
  const text = reminderLabel(at, new Date()).text
  return /^(Today|Tomorrow)\b/.test(text) ? text[0].toLowerCase() + text.slice(1) : text
}

/**
 * The Inbox's snooze (linear-45): this picker in a snooze's words, and its
 * save. A view of props only (MAIN 16:3x 2 Dec): the Inbox works out the
 * row's input and its pages of keys (as Dismiss writes them, DISMISS_KEYS_MAX
 * to a save), and hands in Later's open items and calls, so this module, Later's one lazy entry, carries none of the
 * Inbox's own code (app/inboxSnoozeLazy.test).
 */
function InboxSnoozePicker({ input, pages, items, calls, onClose }: SnoozeAsk & { onClose: () => void }) {
  const saved = savedSnoozeOf(items, input.keys)
  // A row back from its snooze, on one page: its open entry gets the new time, and Undo clears it.
  const againId = pages.length === 1 ? saved?.id : undefined
  const pick = (at: Date) => {
    const { put, refetch } = calls
    put(input.keys, true)
    // Quiet: the toast is ours. Undo clearing a kept entry's time ends the snooze (the server's SetReminder), so the row stays.
    const saves: Promise<{ id?: string }>[] = againId
      ? [calls.remind(againId, at).then(() => ({ id: againId }))]
      : pages.map((keys) => calls.save({ ...input, keys, remind_at: at.toISOString() }, QUIET))
    void Promise.allSettled(saves).then((done) => {
      // A page whose save failed comes back; the request layer says why.
      done.forEach((d, i) => d.status === "rejected" && put(pages[i], false))
      const held = pages.filter((_, i) => done[i].status === "fulfilled").flat()
      if (held.length === 0) return
      refetch()
      const ids = done.flatMap((d) => (d.status === "fulfilled" && d.value?.id ? [d.value.id] : []))
      calls.offer(`Snoozed until ${inWords(at)}`, async () => {
        if (ids.length === 0) return false
        put(held, false)
        try {
          await Promise.all(ids.map((id) => (againId ? calls.remind(id, null) : calls.remove(id))))
        } catch (e) {
          put(held, true)
          throw e
        }
        refetch()
      })
    })
  }
  return (
    <ReminderPicker
      {...SNOOZE_WORDS}
      initial={saved?.remind_at ? new Date(saved.remind_at) : undefined}
      onClose={onClose}
      onPick={(at) => {
        onClose()
        pick(at)
      }}
    />
  )
}

/**
 * The picker's one lazy entry (MAIN 02:0x 3 Dec): the default that Remind me's next/dynamic loads (useRemindMe,
 * LIVE's line, exported). Remind me draws it with a time to pick; the Inbox's snooze draws the same component,
 * handed `snooze`, and gets the picker in a snooze's words with its save. One module, one chunk, LIVE's id.
 */
export default function ReminderPickerEntry(props: Parameters<typeof ReminderPicker>[0] | { snooze: SnoozeAsk; onClose: () => void }) {
  return "snooze" in props ? <InboxSnoozePicker {...props.snooze} onClose={props.onClose} /> : <ReminderPicker {...props} />
}
