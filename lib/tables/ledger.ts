/**
 * The row ledger on the web (tables A2, PROGRAM.md §4.2 #62): every write to a
 * table's rows is a change set on the server, which a person undoes and redoes,
 * which a row's history reads, and whose deletes wait in the trash. These are
 * its calls, and what the page says of them.
 */

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"
import { TablesGet, TablesPost } from "@/services/endpoints/tables"
import type { DataTable, TableField, TableRow, TableView } from "@/services/tableService"
import type { ActorKind, ChangeKind } from "@/lib/tables/types"
import { changeSetOf, type SetOf } from "@/lib/tables/changeSetOf"
import type { UndoOrder } from "@/lib/tables/undoOrder"

// The most rows one batch writes is lib/tables/batchLimit's BATCH_MAX.

/** Where rows go: after a row, or before one; with neither, after the last. */
export interface RowPlace {
  after?: string
  before?: string
}

/** A batch of writes to a table's rows: one change set, one Undo. */
export interface BatchInput {
  create?: { values: Record<string, unknown> }[]
  at?: RowPlace
  patch?: { row: string; values: Record<string, unknown>; version?: number }[]
  delete?: string[]
  /** What the writer did, for the history: a paste, a fill. */
  kind?: "paste" | "fill" | "import" | "edit"
}

/** What a batch wrote. */
export interface BatchResult {
  /** The change set it stored: null when it changed nothing (V-360). */
  change_set: string | null
  created: TableRow[]
  updated: TableRow[]
  deleted: string[]
}

/** `own`: the caller says a refusal itself (a grid's paste lists the cells refused), so the global error toast stays quiet. */
export async function batchRows(tableId: string, input: BatchInput, own = false): Promise<BatchResult> {
  const res = await axiosInstance.post(`${TablesPost.BatchTableRows}/${tableId}/rows/batch`, input, own ? OWN_ERRORS : undefined)
  return res.data?.data as BatchResult
}

/**
 * A write in the table's undo order whose toast offers its Undo (a delete, a duplicate, a clean-up, a replace): its
 * answer, and the change set that toast takes back. None when it stored nothing, or when an Undo pressed while it was
 * on its way took it already: a second Undo of it answers 409 (V-381; a range's write offers none then either).
 * setOf reads the set for the order and the toast alike.
 */
export async function undoableWrite<T>(write: UndoOrder["write"], what: string, send: () => Promise<T>, setOf: SetOf<T> = changeSetOf): Promise<{ answer: T; set: string | null }> {
  let taken = false
  const answer = await write(what, send, setOf, () => void (taken = true))
  return { answer, set: taken ? null : (setOf(answer) ?? null) }
}

/** Moves rows next to another, in the order given: one change set. */
export async function moveRows(tableId: string, rows: string[], at: RowPlace): Promise<string> {
  const res = await axiosInstance.post(`${TablesPost.MoveTableRows}/${tableId}/rows/move`, { rows, ...at })
  return (res.data?.data?.change_set as string) ?? ""
}

/** What an undo or a redo did. */
export interface UndoResult {
  change_set: string
  reversed: string
  kind: ChangeKind
  changes: number
  skipped: number
}

/** Undoes one of the reader's own changes on a table: the one named, or their latest. */
export async function undoChange(tableId: string, changeSet?: string): Promise<UndoResult> {
  const res = await axiosInstance.post(`${TablesPost.UndoTableChange}/${tableId}/undo`, changeSet ? { change_set: changeSet } : {}, OWN_ERRORS)
  return res.data?.data as UndoResult
}

/** Redoes the reader's latest undo on a table. */
export async function redoChange(tableId: string): Promise<UndoResult> {
  const res = await axiosInstance.post(`${TablesPost.RedoTableChange}/${tableId}/redo`, {}, OWN_ERRORS)
  return res.data?.data as UndoResult
}

/** One change a change set made to a row, as its history shows it. */
export interface HistoryChange {
  field?: string
  event?: "created" | "deleted" | "restored" | "moved" | "links"
  before?: unknown
  after?: unknown
}

/** One change set in a row's history. */
export interface HistoryItem {
  change_set: string
  kind: ChangeKind
  actor_kind: ActorKind
  actor_id?: string
  actor_name?: string
  at: string
  undone?: boolean
  changes: HistoryChange[]
}

export interface RowHistory {
  items: HistoryItem[]
  more: boolean
}

export async function readRowHistory(tableId: string, rowId: string, before?: string): Promise<RowHistory> {
  const q = before ? `?before=${encodeURIComponent(before)}` : ""
  const res = await axiosInstance.get(`${TablesGet.GetTableRowHistory}/${tableId}/rows/${rowId}/history${q}`, OWN_ERRORS)
  return (res.data?.data as RowHistory) ?? { items: [], more: false }
}

/** A row in its table's trash. */
export interface TrashRow {
  id: string
  values: Record<string, unknown>
  row_no?: number
  deleted_at: string
  deleted_by?: string
  deleted_by_name?: string
}

/** A field in its table's trash. */
export interface TrashField {
  field: TableField
  deleted_by?: string
  deleted_by_name?: string
}

export interface TableTrash {
  rows: TrashRow[]
  more: boolean
  fields: TrashField[]
  /** None from an older server. */
  views?: (TableView & { deleted_at?: string })[] | null
}

export async function readTableTrash(tableId: string, before?: string): Promise<TableTrash> {
  const q = before ? `?before=${encodeURIComponent(before)}` : ""
  const res = await axiosInstance.get(`${TablesGet.GetTableTrash}/${tableId}/trash${q}`, OWN_ERRORS)
  return (res.data?.data as TableTrash) ?? { rows: [], more: false, fields: [] }
}

/** Go's zero uuid, which a restore of fields or views alone names as its change set though it stored none (V-452). */
const NO_SET = "00000000-0000-0000-0000-000000000000"

/**
 * Brings rows (one change set), fields and views back from a table's trash. Fields or views alone store no change set,
 * so their answer names none: a Ctrl+Z pressed while the restore was on its way then takes the latest change, as one
 * pressed after it would (V-369), never an undo of a set that doesn't exist.
 */
export async function restoreFromTrash(tableId: string, what: { rows?: string[]; fields?: string[]; views?: string[] }): Promise<{ change_set?: string }> {
  const res = await axiosInstance.post(`${TablesPost.RestoreTableTrash}/${tableId}/trash/restore`, what)
  const answer = (res.data?.data as { change_set?: string }) ?? {}
  return answer.change_set === NO_SET ? { ...answer, change_set: undefined } : answer
}

/** A deleted table, as the tables' trash lists it. */
export interface TrashTable {
  table: DataTable & { deleted_at?: string }
  deleted_by?: string
  deleted_by_name?: string
  /**
   * When it goes for good on its own, as docs' trash says it. Only the server
   * sends it, once a retention policy is on: while the trash keeps tables
   * (retention 0), there is none.
   */
  purge_at?: string
}

export async function readTablesTrash(): Promise<TrashTable[]> {
  const res = await axiosInstance.get(TablesGet.GetTablesTrash, OWN_ERRORS)
  return (res.data?.data as TrashTable[] | null) ?? []
}

/**
 * Brings a deleted table back into its base, or into the base named (one the
 * reader may add to). Its base deleted and none named: a 409 with code
 * "base_deleted", which `own` keeps from the app's toast so the trash asks where.
 */
export async function restoreTable(tableId: string, into?: string, own?: boolean): Promise<DataTable> {
  const res = await axiosInstance.post(`${TablesPost.RestoreTable}/${tableId}/restore`, into ? { base_id: into } : {}, own ? OWN_ERRORS : undefined)
  return res.data?.data as DataTable
}

/**
 * Deletes a table in the trash for good, with its rows and what they hold
 * (V-121): it leaves the trash at once, and the rest goes after the answer.
 */
export async function purgeTable(tableId: string): Promise<void> {
  await axiosInstance.post(`${TablesPost.PurgeTable}/${tableId}/purge`, {})
}

/** "1 row", "12 rows". Pure. */
export function rowsText(n: number): string {
  return `${n.toLocaleString()} ${n === 1 ? "row" : "rows"}`
}

// What an undo's or a redo's toast says: its own module, on the table's first load.
export { undoneNote } from "@/lib/tables/undoneNote"
