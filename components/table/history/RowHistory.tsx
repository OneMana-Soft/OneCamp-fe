"use client"

// A row's history in its record (tables A2): who changed what, newest first,
// one line a change ("Maya changed Status from Open to Won · 2h ago"), read
// when the reader opens it, and more on "Show more". A8's record view takes
// it over. To whoever may edit the row (onPutBack), each older change offers
// "Put back to here" (the row as it was right after that change) and each of
// its cells a put back of that cell alone, but on a column the table's edit
// rules lock for the reader (cellRests); the newest change is how the row is
// now. A put back is a new change: the history after the point is kept.

import * as React from "react"
import { Button } from "@/components/ui/button"
import { ChevronDown, ChevronRight, History, Loader2 } from "@/lib/icons"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { agoOrDate, fullDateTime } from "@/lib/utils/date/shortDate"
import { readRowHistory, type HistoryChange, type HistoryItem } from "@/lib/tables/ledger"
import { historyLines, valueText } from "@/lib/tables/history"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { ErrorState } from "@/components/ui/error-state"
import type { TableField } from "@/services/tableService"

/** Puts the row (or only the fields named) back to how it was right after a change set; throws why it couldn't. */
export type PutBack = (changeSet: string, fields?: string[]) => Promise<void>

const notOffline = () => false

export function RowHistory({
  tableId,
  rowId,
  updatedAt,
  fields,
  onPutBack,
  cellRests,
}: {
  tableId: string
  rowId: string
  /** When the row last changed: its history is read again then (the toast's Undo, an edit in the record, someone else's change). */
  updatedAt?: string
  fields: TableField[]
  onPutBack?: PutBack
  /** A field the table's edit rules lock for the reader: its cells offer no put back of their own, a write the server refuses. */
  cellRests?: (fieldId: string) => boolean
}) {
  const [open, setOpen] = React.useState(false)
  const [items, setItems] = React.useState<HistoryItem[] | null>(null)
  const [more, setMore] = React.useState(false)
  const [reading, setReading] = React.useState(false)
  const [failed, setFailed] = React.useState<string | null>(null)
  const [putting, setPutting] = React.useState(false)
  const [refused, setRefused] = React.useState<string | null>(null)
  // The app's one connectivity state: no network, or a server that stopped answering.
  const online = !React.useSyncExternalStore(subscribeConnectivity, isAppOffline, notOffline)

  // Another row's history, or this one's once the row changed, is read afresh.
  React.useEffect(() => {
    setItems(null)
    setMore(false)
    setFailed(null)
    setRefused(null)
  }, [rowId, updatedAt])

  // The row shown now: an answer for one stepped away from is dropped.
  const shown = React.useRef(rowId)
  shown.current = rowId
  const read = React.useCallback(
    async (before?: string) => {
      setReading(true)
      setFailed(null)
      try {
        const page = await readRowHistory(tableId, rowId, before)
        if (shown.current !== rowId) return
        setItems((have) => (before && have ? [...have, ...page.items] : page.items))
        setMore(page.more)
      } catch (e) {
        if (shown.current === rowId) setFailed(apiErrorMessage(e, "Couldn't read the row's history."))
      } finally {
        setReading(false)
      }
    },
    [tableId, rowId],
  )

  React.useEffect(() => {
    if (open && items === null && !reading && !failed) void read()
  }, [open, items, reading, failed, read])

  // One put back at a time; the history is read again after, its new change on top.
  const sending = React.useRef(false)
  const putBack = async (changeSet: string, only?: string[]) => {
    if (!onPutBack || sending.current) return
    sending.current = true
    setPutting(true)
    setRefused(null)
    try {
      await onPutBack(changeSet, only)
      if (shown.current === rowId) {
        setItems(null)
        setMore(false)
      }
    } catch (e) {
      if (shown.current === rowId) setRefused(apiErrorMessage(e, "Couldn't put the row back."))
    } finally {
      sending.current = false
      setPutting(false)
    }
  }
  const off = putting || !online

  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <section data-row-history="" className="mt-6" aria-label="History">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        data-touch-target=""
        className="-mx-1 flex h-8 items-center gap-1.5 rounded-md px-1 text-ui-sm font-medium text-ink-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand"
      >
        <History className="size-3.5 text-ink-3" aria-hidden="true" />
        History
        <Chevron className="size-3.5 text-ink-3" aria-hidden="true" />
      </button>
      {open ? (
        <div className="mt-1">
          {onPutBack && !online ? <p className="mb-1 text-meta text-ink-3">You&apos;re offline: putting back waits for the connection.</p> : null}
          {refused ? (
            <p role="alert" className="mb-1 text-meta text-danger-ink">
              {refused}
            </p>
          ) : null}
          {failed ? (
            // Try again reads it once more (clearing the failure lets the read above run): it stuck until the row changed.
            <ErrorState compact subject="the row's history" detail={failed} onRetry={() => setFailed(null)} />
          ) : items === null ? (
            <Loader2 className="size-3.5 animate-spin text-ink-3" aria-label="Reading the history" />
          ) : items.length === 0 ? (
            <p className="text-meta text-ink-3">Nothing has changed in this row since history was kept.</p>
          ) : (
            <ol className="space-y-1.5">
              {items.map((item, n) => {
                const at = new Date(item.at)
                const when = isNaN(at.getTime()) ? "" : agoOrDate(at)
                // The newest change is the row as it is; its deletion can't be put back to (the trash brings it back).
                const offer = !!onPutBack && n > 0 && !item.changes.some((c) => c.event === "deleted")
                return historyLines(item, fields).map((line, i) => {
                  const cell = offer ? cellOf(item.changes[i], fields, cellRests) : null
                  return (
                    <li key={`${item.change_set}:${i}`} data-history-line="" className="group/line text-ui-sm text-ink-2">
                      <span className={item.undone ? "text-ink-3 line-through decoration-ink-4" : undefined}>{line}</span>
                      {when ? (
                        <span className="text-meta text-ink-3" title={fullDateTime(at)}>
                          {" "}
                          · {when}
                        </span>
                      ) : null}
                      {cell ? (
                        <button
                          type="button"
                          data-touch-target=""
                          disabled={off}
                          onClick={() => void putBack(item.change_set, [cell.id])}
                          aria-label={`Put ${cell.name} back to ${cell.value}`}
                          title={`Put ${cell.name} back to ${cell.value}`}
                          className="ml-1 inline-flex size-6 items-center justify-center rounded-md align-middle text-ink-3 outline-none hover:bg-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50"
                        >
                          <History className="size-3" aria-hidden="true" />
                        </button>
                      ) : null}
                      {offer && i === 0 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          data-touch-target=""
                          className="ml-1 h-6 px-1.5 text-meta"
                          disabled={off}
                          onClick={() => void putBack(item.change_set)}
                          aria-label="Put the row back to how it was after this change"
                        >
                          Put back to here
                        </Button>
                      ) : null}
                    </li>
                  )
                })
              })}
            </ol>
          )}
          {more && items?.length ? (
            <Button size="sm" variant="ghost" className="-mx-2 mt-1" disabled={reading} onClick={() => void read(items[items.length - 1].change_set)}>
              {reading ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null}
              Show more
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/** A history line's cell, when it is one of today's columns and not one that rests: its id, its name and the value it had after the change. */
function cellOf(c: HistoryChange | undefined, fields: TableField[], rests?: (fieldId: string) => boolean): { id: string; name: string; value: string } | null {
  if (!c?.field || c.event || rests?.(c.field)) return null
  const field = fields.find((f) => f.id === c.field)
  if (!field) return null
  return { id: field.id, name: field.name, value: valueText(field, c.after) || "empty" }
}
