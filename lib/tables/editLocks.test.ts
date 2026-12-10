import { describe, expect, it } from "vitest"
import { cellLock, type TableEditRules } from "@/lib/tables/editLocks"
import type { TableField, TableRow } from "@/services/tableService"

// A table's edit rules as its reader meets them (gsheets-collab-05): the bundle
// carries the rules, and the web greys what the server would refuse, in the
// server's own words (business/TableAccess ColumnLocked, RowLocked).

const field = (id: string, name: string, type: TableField["type"] = "text"): TableField => ({ id, table_id: "t", name, type, config: "{}", position: 0 })
const fields = [field("budget", "Budget", "number"), field("owner", "Owner", "people"), field("item", "Item")]
const row = (created_by: string | null, owner?: unknown): TableRow => ({
  id: "r1",
  table_id: "t",
  position: 0,
  created_at: "",
  updated_at: "",
  created_by,
  values: JSON.stringify(owner === undefined ? {} : { owner }),
})

describe("a column rule", () => {
  const rules: TableEditRules = { rows_by: "anyone", columns: { budget: ["ana"] } }

  it("locks the column for a member it doesn't name, in the server's words", () => {
    const lock = cellLock(rules, { me: "ben", manages: false }, fields)!
    expect(lock(row("ben"), "budget")).toBe('The "Budget" column is locked: only the people chosen for it edit it. The table\'s owner or an admin can change that.')
    expect(lock(row("ben"), "item")).toBeNull()
  })

  it("lets the members it names edit the column", () => {
    expect(cellLock(rules, { me: "ana", manages: false }, fields)!(row("ben"), "budget")).toBeNull()
  })

  it("leaves a column named for no one to the owner and admins", () => {
    const lock = cellLock({ rows_by: "anyone", columns: { budget: [] } }, { me: "ana", manages: false }, fields)!
    expect(lock(row("ana"), "budget")).toBe('The "Budget" column is locked: only the table\'s owner and admins edit it. They can change that.')
  })

  it("never asks the table's owner or an admin", () => {
    expect(cellLock(rules, { me: "zoe", manages: true }, fields)).toBeNull()
  })

  it("rules nothing when the table has no rules", () => {
    expect(cellLock(undefined, { me: "ben", manages: false }, fields)).toBeNull()
    expect(cellLock({ rows_by: "anyone", columns: {} }, { me: "ben", manages: false }, fields)).toBeNull()
  })
})

describe("a row rule", () => {
  const rules: TableEditRules = { rows_by: "owner_or_assignee", assignee_field: "owner", columns: {} }

  it("lets the person who added a row edit it", () => {
    expect(cellLock(rules, { me: "ben", manages: false }, fields)!(row("ben"), "item")).toBeNull()
  })

  it("lets the people in its assignee column edit it, as a people cell stores them", () => {
    const lock = cellLock(rules, { me: "ben", manages: false }, fields)!
    expect(lock(row("ana", [{ id: "ben", type: "user" }]), "item")).toBeNull()
    expect(lock(row("ana", ["BEN"]), "item")).toBeNull()
  })

  it("locks everyone else's row, naming the assignee column", () => {
    const lock = cellLock(rules, { me: "ben", manages: false }, fields)!
    expect(lock(row("ana", [{ id: "cy", type: "user" }]), "item")).toBe(
      'This row is locked: only the person who added it, or the people in its "Owner" column, edit it. The table\'s owner or an admin can change that.',
    )
    // A row no member added (an agent's, a form's) is no one's but its assignees'.
    expect(lock(row(null), "item")).not.toBeNull()
  })

  it("without an assignee column, leaves a row to the person who added it", () => {
    const lock = cellLock({ rows_by: "owner_or_assignee", columns: {} }, { me: "ben", manages: false }, fields)!
    expect(lock(row("ana"), "item")).toBe("This row is locked: only the person who added it edits it. The table's owner or an admin can change that.")
  })

  it("still holds a locked column on the member's own row", () => {
    const lock = cellLock({ ...rules, columns: { budget: ["ana"] } }, { me: "ben", manages: false }, fields)!
    expect(lock(row("ben"), "budget")).toMatch(/^The "Budget" column is locked/)
    expect(lock(row("ben"), "item")).toBeNull()
  })
})

// CR-617 L1: until the profile says who the reader is (me null), no row or
// column is known to be theirs or another's. The lock answers "" for every
// cell: not words (nothing shows locked) and not null (nothing edits). Once
// it's known, their own rows edit and the others' lock.
describe("before the reader is known", () => {
  const rules: TableEditRules = { rows_by: "owner_or_assignee", assignee_field: "owner", columns: { budget: ["ben"] } }

  it("shows no lock and leaves nothing to edit, then rules as ever", () => {
    const waiting = cellLock(rules, { me: null, manages: false }, fields)!
    expect([waiting(row("ben"), "item"), waiting(row("ana"), "item"), waiting(row("ben"), "budget"), waiting.column("budget")]).toEqual(["", "", "", ""])
    const known = cellLock(rules, { me: "ben", manages: false }, fields)!
    expect([known(row("ben"), "item"), known(row("ben"), "budget"), known.column("budget")]).toEqual([null, null, null])
    expect(known(row("ana"), "item")).toMatch(/^This row is locked/)
  })

  it("still asks nothing of a table without rules, or of its owner and admins", () => {
    expect(cellLock(undefined, { me: null, manages: false }, fields)).toBeNull()
    expect(cellLock(rules, { me: null, manages: true }, fields)).toBeNull()
  })
})
