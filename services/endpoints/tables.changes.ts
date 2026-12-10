// The tables area's changes slice (claude-sheets-02): what OneCamp's AI, agents and automations changed since you
// looked, from the table's lazy changes part (components/table/changes/ChangesSince, lib/tables/changesSince). A
// slice of its own (services/endpoints/<area>.<slice>.ts, V-305): TablesGet and TablesPost load with every table
// route's first screen, and these routes only with the part.
/* eslint-disable @typescript-eslint/no-duplicate-enum-values */
export enum TableChangesRoutes {
  /** Append /{id}/changes?after_set=&after_seq=: what AI and agents changed since you looked, a page at a time. */
  GetTableChanges = "/tables",
  /** Append /{id}/changes/marks?rows=: the cells to mark among a page's rows. */
  GetTableChangeMarks = "/tables",
  /** Append /{id}/changes/seen: you have seen what changed, up to the newest change the list showed you. */
  MarkTableChangesSeen = "/tables",
}
