import { peopleIds } from "@/lib/tables/peopleIds"
import { parseRowValues, type TableField, type TableRow } from "@/services/tableService"

// A table's edit rules as its reader meets them (gsheets-collab-05). The server
// decides every write; this greys what it would refuse, in its words
// (business/TableAccess ColumnLocked, RowLocked). Owners and admins are never
// asked. A chunk of its own (lazyParts LocksPart): only a table with rules loads it.

/** A table's edit rules: who edits its rows, and the members each locked column (by field id) is left to. */
export interface TableEditRules {
  rows_by: "anyone" | "owner_or_assignee"
  assignee_field?: string
  columns: Record<string, string[]>
}

/**
 * Why the reader may not edit a row's cell, or null when they may; column(id) is a column rule's alone. "" while it
 * isn't yet known who the reader is: no lock shows (no words), and nothing edits (not null).
 */
export type CellLock = ((row: TableRow, fieldId: string) => string | null) & { column: (fieldId: string) => string | null }

const CHANGES = " The table's owner or an admin can change that."

/** The reader's lock, or null when the rules lock nothing for them. */
export function cellLock(rules: TableEditRules | null | undefined, who: { me: string | null; manages: boolean }, fields: TableField[]): CellLock | null {
  const byRow = rules?.rows_by === "owner_or_assignee"
  if (!rules || who.manages || (!byRow && !Object.keys(rules.columns ?? {}).length)) return null
  // Until the profile says who the reader is, no row or column is known to be theirs or another's (CR-617 L1).
  if (!who.me) return Object.assign(() => "", { column: () => "" })
  const me = who.me.toLowerCase()
  const name = (id?: string) => fields.find((f) => f.id === id)?.name
  const by = rules.assignee_field
  const column = (id: string): string | null => {
    const named = rules.columns?.[id]
    if (!named || named.some((p) => p.toLowerCase() === me)) return null
    const q = `The "${name(id) ?? "this"}" column is locked: only `
    return named.length ? `${q}the people chosen for it edit it.${CHANGES}` : `${q}the table's owner and admins edit it. They can change that.`
  }
  const row = (r: TableRow): string | null => {
    if (!byRow || (me && (r.created_by ?? "").toLowerCase() === me)) return null
    if (me && by && peopleIds(parseRowValues(r)[by]).includes(me)) return null
    const a = by && name(by)
    return (a ? `This row is locked: only the person who added it, or the people in its "${a}" column, edit it.` : "This row is locked: only the person who added it edits it.") + CHANGES
  }
  return Object.assign((r: TableRow, id: string) => column(id) ?? row(r), { column })
}
