"use client"

// One list of a table's comments (gsheets-collab-02): every thread on its rows
// and cells, open or resolved, newest first, each saying its row, its cell,
// its first words, who wrote them, when, and how many comments it holds; a tap
// opens the row's record at that thread. One read a page on the server
// (GET /tables/{id}/comments), decided for the table as a whole: whoever may
// open the table sees its list, and a row in the trash takes its threads out.
// A dialog beside the grid, the shared sheet on a phone (ResponsiveDialog:
// Done pinned in its foot). Loaded off the table's first load (lazyParts),
// whether it's open too (TableCommentsDoor): the page draws the button alone.

import * as React from "react"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { SegmentedControl } from "@/components/ui/segmentedControl"
import { useFetch } from "@/hooks/useFetch"
import axiosInstance from "@/lib/axiosInstance"
import { ClipboardList, Loader2, MessageCircle } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import { relativeTime } from "@/lib/utils/relativeTime"
import { SaysLoadFailure } from "@/lib/http/loadFailure"
import type { TableField } from "@/services/tableService"
import { commentsLabel, fieldPlace } from "./rowThreads"

export type CommentsStatus = "open" | "resolved"

/** One thread in a table's list (business/TableComments Listed). */
export interface TableComment {
  thread_id: string
  row_id: string
  /** The row as its links name it. */
  row: string
  /** The field whose cell it's on; absent or "" for the row's own. */
  field?: string
  status: string
  task_uuid?: string
  /** Its first comment's words, as plain text. */
  text: string
  author_uuid: string
  author_name: string
  comments: number
  at: string
}

interface CommentsPage {
  items: TableComment[]
  /** Where the next page starts; absent on the last. */
  next?: string
}

// The path lives here until the integrator moves it into services/endPoints.ts
// (an append-only file, edited at merge).
export const tableCommentsUrl = (tableId: string, status: CommentsStatus, before?: string) =>
  `/tables/${encodeURIComponent(tableId)}/comments?status=${status}${before ? `&before=${encodeURIComponent(before)}` : ""}`

interface ListProps {
  tableId: string
  fields: Pick<TableField, "id" | "name">[]
  status: CommentsStatus
  /** A thread was chosen: open its row's record at it. */
  onOpenThread: (rowId: string, threadId: string) => void
}

/** The list itself: loading, none, couldn't load (with Try again), or the threads and Show more. */
export function TableCommentsList({ tableId, fields, status, onOpenThread }: ListProps) {
  const { data, isError, mutate } = useFetch<{ msg: string; data: CommentsPage }>(tableCommentsUrl(tableId, status))
  const first = isError ? undefined : data?.data
  // Pages after the first, kept while the first is the one they followed.
  const [after, setAfter] = React.useState<{ of?: CommentsPage; items: TableComment[]; next?: string }>({ items: [] })
  const [more, setMore] = React.useState<"idle" | "busy" | "failed">("idle")
  const own = after.of === first ? after : { of: first, items: [], next: first?.next }

  const showMore = async () => {
    if (!own.next || more === "busy") return
    setMore("busy")
    try {
      const res = await axiosInstance.get<{ msg: string; data: CommentsPage }>(tableCommentsUrl(tableId, status, own.next))
      setAfter({ of: first, items: [...own.items, ...res.data.data.items], next: res.data.data.next })
      setMore("idle")
    } catch {
      setMore("failed")
    }
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center gap-3 px-2 py-8 text-center">
        <p role="alert" className="text-ui text-danger-ink">
          Couldn&apos;t load this table&apos;s comments.
        </p>
        <SaysLoadFailure />
        <Button size="sm" variant="secondary" onClick={() => void mutate()}>
          Try again
        </Button>
      </div>
    )
  }
  if (!first) {
    return (
      <div role="status" className="flex items-center justify-center gap-2 py-8 text-ui-sm text-ink-3">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading comments
      </div>
    )
  }
  const items = [...first.items, ...own.items]
  if (items.length === 0) {
    return (
      <EmptyState
        icon={MessageCircle}
        title={`No ${status} comments`}
        description={status === "open" ? "Comments on this table's rows and cells come here, newest first." : "Threads resolved on this table's rows and cells wait here."}
      />
    )
  }
  return (
    <>
      <ul className="flex flex-col gap-0.5" data-table-comments-list="">
        {items.map((c) => (
          <li key={c.thread_id}>
            <CommentLine comment={c} place={fieldPlace(c.field || null, fields)} onOpen={() => onOpenThread(c.row_id, c.thread_id)} />
          </li>
        ))}
      </ul>
      {own.next ? (
        <div className="flex flex-col items-center gap-1 py-2">
          {more === "failed" ? <p className="text-meta text-danger-ink">Couldn&apos;t load more. Try again.</p> : null}
          <Button size="sm" variant="ghost" onClick={() => void showMore()} disabled={more === "busy"}>
            {more === "busy" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
            Show more
          </Button>
        </div>
      ) : null}
    </>
  )
}

/** One thread: its row and place, its first words, who and when, its count. A cell's place wears the sun its grid mark does. */
function CommentLine({ comment: c, place, onOpen }: { comment: TableComment; place: string; onOpen: () => void }) {
  const onCell = !!c.field
  return (
    <button
      type="button"
      onClick={onOpen}
      data-table-comment={c.thread_id}
      className="flex min-h-11 w-full flex-col gap-1 rounded-lg px-2.5 py-2 text-left outline-none transition-colors duration-[140ms] ease-out hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="min-w-0 truncate text-ui font-medium text-ink">{c.row || "Untitled row"}</span>
        <span
          className={cn(
            "shrink-0 rounded-sm px-1.5 py-px text-meta",
            onCell ? "bg-camp-sun-tint text-camp-sun-ink" : "bg-press text-ink-3",
          )}
        >
          {place}
        </span>
        {c.status === "resolved" ? <span className="shrink-0 text-meta text-ink-3">Resolved</span> : null}
      </span>
      <span className="line-clamp-2 text-ui-sm text-ink-2">{c.text}</span>
      <span className="flex items-center gap-1.5 text-meta text-ink-3">
        <span className="truncate">{c.author_name || "Someone"}</span>
        <span aria-hidden="true">·</span>
        <time dateTime={c.at}>{relativeTime(c.at)}</time>
        <span aria-hidden="true">·</span>
        <span className="shrink-0">{commentsLabel(c.comments)}</span>
        {c.task_uuid ? (
          <span className="inline-flex shrink-0 items-center gap-0.5">
            <ClipboardList className="size-3" aria-hidden="true" /> Task
          </span>
        ) : null}
      </span>
    </button>
  )
}

/** The table's comments: Open and Resolved, a dialog beside the grid and a sheet on a phone. */
export default function TableComments({ tableId, fields, onOpenThread, onClose }: Omit<ListProps, "status"> & { onClose: () => void }) {
  const [status, setStatus] = React.useState<CommentsStatus>("open")
  return (
    <ResponsiveDialog
      title="Comments"
      description="Every thread on this table's rows and cells, newest first."
      onClose={onClose}
      wide
      footer={
        <Button variant="secondary" onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className="flex flex-col gap-2" data-table-comments="">
        <SegmentedControl
          aria-label="Which comments"
          value={status}
          onValueChange={setStatus}
          options={[
            { value: "open", label: "Open" },
            { value: "resolved", label: "Resolved" },
          ]}
        />
        <div className="max-h-[60vh] min-h-24 overflow-y-auto">
          {/* One list a status: a Show more busy or failed under Open is never said under Resolved. */}
          <TableCommentsList key={status} tableId={tableId} fields={fields} status={status} onOpenThread={onOpenThread} />
        </div>
      </div>
    </ResponsiveDialog>
  )
}

// Whether a table's comments are open, kept here and not on the page, so the
// page's first load holds the Comments button alone: the button opens them
// once this chunk is in (openTableComments), before or after a door is drawn.
let pressed: string | null = null
const doors = new Map<string, (open: boolean) => void>()

/** Opens the table's comments: its door's, or the next door drawn for it. */
export function openTableComments(tableId: string) {
  const open = doors.get(tableId)
  if (open) open(true)
  else pressed = tableId
}

/** The table's comments while they're open (openTableComments): the page draws it once this chunk is in. Choosing a thread closes them. */
export function TableCommentsDoor({ tableId, fields, onOpenThread }: Omit<ListProps, "status">) {
  const [open, setOpen] = React.useState(false)
  React.useEffect(() => {
    doors.set(tableId, setOpen)
    if (pressed === tableId) {
      pressed = null
      setOpen(true)
    }
    return () => {
      if (doors.get(tableId) === setOpen) doors.delete(tableId)
    }
  }, [tableId])
  if (!open) return null
  const close = () => setOpen(false)
  return (
    <TableComments
      tableId={tableId}
      fields={fields}
      onClose={close}
      onOpenThread={(row, thread) => {
        close()
        onOpenThread(row, thread)
      }}
    />
  )
}
