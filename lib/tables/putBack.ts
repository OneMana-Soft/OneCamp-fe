/**
 * Putting things back from the Row Ledger (gsheets-collab-03, claude-sheets-02):
 * a row, or some of its cells, to how it was right after a change of its
 * history, and a whole table to a time. Each writes a new change set and keeps
 * the history after the point, so Undo takes it back. Only the record's
 * history and the trash's "back to a time" load this, both lazily: the table
 * route never carries it (lib/tables/ledger.ts is on the route), nor its two
 * paths (services/endpoints/tables.ts is on it too).
 */

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"

/** What a put back did, or (preview) would do. */
export interface PutBackResult {
  change_set?: string
  operation?: string
  /** Every row it changes: those edited since the point, and those that come back or go to the trash. */
  rows: number
  /** Rows deleted since that come back. */
  rows_back: number
  /** Rows made since that go to the trash. */
  rows_removed: number
  cells: number
  /** Cells that no longer fit their column today, left as they are. */
  skipped: number
  preview?: boolean
}

/** Puts a row (or only the cells named) back to how it was right after one change set of its history. */
export async function putBackRow(tableId: string, rowId: string, changeSet: string, fields?: string[]): Promise<PutBackResult> {
  const res = await axiosInstance.post(
    `/tables/${tableId}/rows/${rowId}/restore`,
    fields ? { change_set: changeSet, fields } : { change_set: changeSet },
    OWN_ERRORS,
  )
  return res.data?.data as PutBackResult
}

/**
 * Puts a table back to how it was at `at`; with `preview`, writes nothing and says what would change. A string
 * is a time as the server gave it (a named version's, to the microsecond), sent as it is: a Date keeps milliseconds.
 */
export async function putBackTable(tableId: string, at: Date | string, preview?: boolean): Promise<PutBackResult> {
  const when = typeof at === "string" ? at : at.toISOString()
  const res = await axiosInstance.post(
    `/tables/${tableId}/rows/restore-to`,
    preview ? { at: when, preview: true } : { at: when },
    OWN_ERRORS,
  )
  return res.data?.data as PutBackResult
}
