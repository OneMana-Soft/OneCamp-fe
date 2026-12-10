"use client"

import * as React from "react"
import { apiErrorMessage, apiErrorStatus } from "@/lib/utils/apiError"
import type { CellLock } from "@/lib/tables/editLocks"

// Who edits a table's rows (V-170). Its owner chooses: everyone who can open
// it, only the people they choose, or only its managers; the bundle says
// whether its reader does (can_edit). The page provides that answer once, and
// every surface that writes a row (the grid, the record, the drags, find and
// replace, AI fill, import, the trash) reads it here, so a reader who may only
// view the table finds nothing to write with. The server refuses such a write
// anyway (403, read_only); refusedAsViewer tells that refusal apart, so the
// page reads its level again at once. So for its edit rules (lock, locked).

export { EDITORS_CHOSEN, READ_ONLY_WORDS, VIEW_ONLY_WHY } from "@/lib/tables/readOnlyWords"

const TableEditContext = React.createContext(true)
const LockContext = React.createContext<CellLock | null>(null)

/** Whether the reader edits the table's rows: true wherever no page says otherwise. */
export function useTableEdit(): boolean {
  return React.useContext(TableEditContext)
}

/** The cells the table's edit rules lock for the reader (null: none). */
export const useCellLock = () => React.useContext(LockContext)

/** Says, for everything under it, whether the reader edits the table's rows, and the cells its rules lock. */
export function TableEditProvider({ value, lock = null, children }: { value: boolean; lock?: CellLock | null; children: React.ReactNode }) {
  return (
    <TableEditContext.Provider value={value}>
      <LockContext.Provider value={lock}>{children}</LockContext.Provider>
    </TableEditContext.Provider>
  )
}

/** A write refused because its writer may only view the table (403 with read_only), or by an edit rule (mark "locked"). */
export function refusedAsViewer(error: unknown, mark = "read_only"): boolean {
  if (apiErrorStatus(error) !== 403) return false
  const data = (error as { response?: { data?: unknown } }).response?.data
  return typeof data === "object" && data !== null && (data as Record<string, unknown>)[mark] === true
}

export const refusedByRule = (error: unknown) => refusedAsViewer(error, "locked")

/**
 * A refused write in words, for a caller that says its own failures (a range's paste, fill or clear; a find's
 * Replace; a cleanup's step): an edit rule's refusal in the rule's own words; any other 403, that its writer may only
 * view the table; null for anything else, which the caller says in its own words.
 */
export function refusalWords(error: unknown): string | null {
  if (refusedByRule(error)) return apiErrorMessage(error)
  return apiErrorStatus(error) === 403 ? "You can view this table, not change it" : null
}
