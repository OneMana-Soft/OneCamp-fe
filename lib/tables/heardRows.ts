// The rows a burst of a table's live messages names (tables L1, V-693): each
// message heard names the rows it changed and, for a change of cells, their
// fields, never values. lib/tables/useTableRows collects them as each message
// comes, so this rides with a table's first load and stays this small; what a
// burst then reads by id and how it's put in (lib/tables/liveRows,
// liveRun) is a chunk of its own, fetched when the first message is heard.
import { changeSetOf } from "@/lib/tables/changeSetOf"
import type { TableRow } from "@/services/tableService"

/** An updated row's fields a burst named, or "row": all of it (a message that named none, a comment's count, a page). */
export type Named = Set<string> | "row"

/** Names a row's changed cells in a burst: the fields a message named, added to those named before, or the whole row when it named none. */
export function nameCells(rows: Map<string, Named>, id: string, fields: unknown): void {
  const was = rows.get(id)
  const named = Array.isArray(fields) && fields.length > 0 && fields.every((f) => typeof f === "string") ? (fields as string[]) : null
  if (was === "row" || !named) return void rows.set(id, "row")
  const now = new Set(was)
  for (const f of named) now.add(f)
  rows.set(id, now)
}

/**
 * Each row a burst named and the change sets that named it, or null: a message named it with none, or for more than
 * its cells (a comment's count, a page). lib/tables/useTableRows keeps it beside the burst (notion-db-16: no echo).
 */
export type HeardSets = Map<string, Set<string> | null>

/** Notes that a message named a row's cells in a change set: one that names none makes the row one to read. */
export function heardIn(sets: HeardSets, id: string, changeSet: unknown): void {
  const was = sets.get(id)
  if (was === null) return
  sets.set(id, typeof changeSet === "string" && changeSet ? new Set(was).add(changeSet) : null)
}

/** How many of a page's own writes it keeps: the newest; the oldest go first. */
const OWN_KEPT = 256

/** Notes a write's answer the page put (its row, with the change set it stored): that write's message needn't read it back. */
export function ownWrite(own: Set<string>, row: TableRow): void {
  const set = changeSetOf(row)
  if (!set || typeof row.id !== "string") return
  own.add(`${set} ${row.id}`)
  if (own.size > OWN_KEPT) own.delete(own.values().next().value as string)
}

/**
 * Drops from a burst's rows each one every message named in a write whose answer the page put: its own write, held
 * already, is never read back. A row named by any other message, or in a write it didn't put (another tab's, an answer
 * that hadn't come by the burst's end), is read as before.
 * Only a page that holds the whole table drops them (useTableRows): there the client applies the view's rules and its
 * bar's sums to the rows it holds. A view read in windows reads its own echo as anyone's: that read carries the view's
 * run (liveRows planBurst), which places a row its edit moved and asks the bar's sums again.
 */
export function dropEchoes(rows: Map<string, Named>, sets: HeardSets, own: ReadonlySet<string>): void {
  for (const [id, named] of sets) if (named && [...named].every((set) => own.has(`${set} ${id}`))) rows.delete(id)
}
