import axiosInstance from "@/lib/axiosInstance"
import { TablesPost } from "@/services/endpoints/tables"
import type { TableEditing } from "@/services/tableService"
import type { TableEditRules } from "@/lib/tables/editLocks"

// Who edits a table's rows and its edit rules, as its managers change them
// (V-170, gsheets-collab-05). Only Share calls this, so it comes with that
// lazy dialog, not the table.

/** A manager's change to who edits a table's rows: its general level, people chosen and people no longer chosen. */
export interface TableEditingChange {
  general?: TableEditing["general"]
  add?: string[]
  remove?: string[]
}

/** Changes who edits a table's rows: who does now, as the server keeps it. */
export async function setTableEditing(id: string, change: TableEditingChange): Promise<TableEditing> {
  const res = await axiosInstance.post(`${TablesPost.SetTableEditing}/${id}/editing`, change)
  return res.data?.data as TableEditing
}

/** Sets a table's edit rules, whole: the rules as the server now keeps them. */
export async function setTableEditRules(id: string, rules: TableEditRules): Promise<TableEditRules> {
  const res = await axiosInstance.put(`${TablesPost.SetTableEditRules}/${id}/edit-rules`, rules)
  return res.data?.data as TableEditRules
}
