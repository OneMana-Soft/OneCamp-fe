"use client"

// Putting a whole table back to a time (gsheets-collab-03, claude-sheets-02), from
// its trash, for its managers. What would change is read first (a preview writes
// nothing), and the confirm says how many rows go back. One write through the
// table's undo order: the server joins its batches into one operation, so one
// Undo takes it all back, and the history after the time is kept. Its toast
// offers that Undo, as every table-wide write's does: a phone has no Ctrl+Z.

import * as React from "react"
import { ResponsiveDialog } from "@/components/ui/responsive-dialog"
import { Button } from "@/components/ui/button"
import { DateTimeField, dateTimeValueOf } from "@/components/ui/date-time-field"
import { tryAgain } from "@/components/ui/error-state"
import { useUndoToast } from "@/components/table/ledger/useUndoToast"
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity"
import { Loader2 } from "@/lib/icons"
import { apiErrorMessage, refusalReason } from "@/lib/utils/apiError"
import { fullDateTime } from "@/lib/utils/date/shortDate"
import { undoableWrite } from "@/lib/tables/ledger"
import { putBackTable, type PutBackResult } from "@/lib/tables/putBack"
import type { UndoOrder } from "@/lib/tables/undoOrder"

const count = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`
const notOffline = () => false

export function RestoreToTime({
  tableId,
  from,
  write,
  undo,
  onClose,
  onDone,
}: {
  tableId: string
  /**
   * A named version to put the table back to (its Versions list): the field starts at its minute, and while it
   * keeps that minute the preview and the write send the version's own time, to the microsecond, as the server
   * gave it; another time picked is that minute.
   */
  from?: { at: string; name: string }
  /** The table's undo order (the page's write). */
  write: UndoOrder["write"]
  /** The toasts' one Undo path (the page's undo): the put back's change set back, in the table's order of writes. */
  undo: (set: string) => Promise<unknown>
  onClose: () => void
  /** The table was put back, or its Undo pressed: the page reads its rows again. */
  onDone: () => void
}) {
  const offerUndo = useUndoToast(onDone)
  // The app's one connectivity state: no network, or a server that stopped answering.
  const online = !React.useSyncExternalStore(subscribeConnectivity, isAppOffline, notOffline)
  const id = React.useId()
  const [start] = React.useState(() => {
    const d = from ? new Date(from.at) : null
    return d && !isNaN(d.getTime()) ? dateTimeValueOf(d) : ""
  })
  const [when, setWhen] = React.useState(start)
  const [seen, setSeen] = React.useState<PutBackResult | null>(null)
  const [reading, setReading] = React.useState(false)
  const [failed, setFailed] = React.useState<string | null>(null)
  // A preview that failed for a passing reason (a server fault, no answer) offers Try again, which reads it again
  // (round); a refusal (past the cap) stands, as reading it again would answer the same.
  const [again, setAgain] = React.useState(false)
  const [round, setRound] = React.useState(0)
  const [busy, setBusy] = React.useState(false)
  const at = React.useMemo(() => {
    const d = when ? new Date(when) : null
    return d && !isNaN(d.getTime()) ? d : null
  }, [when])
  // The version's very time while the field still says its minute.
  const exact = from && start && when === start ? from.at : null

  // What would change, read a moment after the time stops changing; an answer for a time left behind is dropped.
  React.useEffect(() => {
    setSeen(null)
    setFailed(null)
    setAgain(false)
    setReading(!!at && online)
    if (!at || !online) return
    let live = true
    const timer = setTimeout(() => {
      putBackTable(tableId, exact ?? at, true)
        .then((p) => live && setSeen(p))
        .catch((e) => {
          if (!live) return
          setFailed(apiErrorMessage(e, "Couldn't read what would change."))
          setAgain(!refusalReason(e))
        })
        .finally(() => live && setReading(false))
    }, 400)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [tableId, at, exact, online, round])

  const sending = React.useRef(false)
  const putBack = async () => {
    if (!at || !seen?.rows || sending.current) return
    sending.current = true
    setBusy(true)
    setFailed(null)
    try {
      // set: none when a Ctrl+Z pressed on its way took it back already, so no toast offers it again (V-381).
      const { set } = await undoableWrite(write, "put back", () => putBackTable(tableId, exact ?? at))
      const to = exact && from ? `"${from.name}"` : fullDateTime(at)
      if (set) offerUndo(`Table put back to ${to}`, () => undo(set), "The history after it is kept.")
      onDone()
      onClose()
    } catch (e) {
      setFailed(apiErrorMessage(e, "Couldn't put the table back."))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  // The write on its way keeps the dialog: one that lands after it closed would close the whole trash.
  const close = () => void (sending.current || onClose())

  // rows counts every row the put back changes, those that come back and those that go to the trash
  // included: the first line counts the ones edited since alone, and the confirm all of them.
  const rows = seen?.rows ?? 0
  const edited = rows - (seen?.rows_back ?? 0) - (seen?.rows_removed ?? 0)
  return (
    <ResponsiveDialog
      title={from ? "Put the table back to this version" : "Put the table back to a time"}
      description={`Every row changed since ${from ? `"${from.name}"` : "then"} goes back to how it was. The history after it is kept.`}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button busy={busy} disabled={!rows || reading || !online} onClick={() => void putBack()}>
            {rows ? `Put back ${count(rows, "row", "rows")}` : "Put back"}
          </Button>
        </>
      }
    >
      <div data-restore-to-time="" className="space-y-3">
        <div className="space-y-1.5">
          <span id={id} className="block text-sm font-medium leading-none">
            Back to
          </span>
          <DateTimeField aria-labelledby={id} value={when} onChange={setWhen} disabled={busy} />
        </div>
        {!online ? <p className="text-meta text-ink-3">You&apos;re offline: putting back waits for the connection.</p> : null}
        {failed ? (
          <>
            <p role="alert" className="text-meta text-danger-ink">
              {failed}
            </p>
            {tryAgain(again ? () => setRound((n) => n + 1) : undefined)}
          </>
        ) : reading ? (
          <Loader2 className="size-3.5 animate-spin text-ink-3" aria-label="Reading what would change" />
        ) : seen && !rows ? (
          <p className="text-ui-sm text-ink-2">Nothing changed since then.</p>
        ) : seen ? (
          <ul className="space-y-1 text-ui-sm text-ink-2">
            {edited > 0 ? (
              <li>
                {count(edited, "row", "rows")} changed since then {edited === 1 ? "goes back to how it was" : "go back to how they were"}.
              </li>
            ) : null}
            {seen.rows_removed ? <li>{count(seen.rows_removed, "row", "rows")} added since go to the trash.</li> : null}
            {seen.rows_back ? (
              <li>
                {count(seen.rows_back, "row", "rows")} deleted since {seen.rows_back === 1 ? "comes" : "come"} back.
              </li>
            ) : null}
            {seen.skipped ? <li>{count(seen.skipped, "cell no longer fits its column", "cells no longer fit their columns")} and stay as they are.</li> : null}
            <li className="text-meta text-ink-3">Columns stay as they are now. Undo takes it all back.</li>
          </ul>
        ) : null}
      </div>
    </ResponsiveDialog>
  )
}
