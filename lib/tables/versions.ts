/**
 * A table's named versions (gsheets-collab-03 item 3, B15): a name on a time of
 * its Row Ledger, not a copy of its values. Listed newest first a page at a
 * time; named by whoever edits the table's rows; renamed or deleted (softly) by
 * whoever named it or manages the table; the table is put back to one through
 * the put back to a time (lib/tables/putBack), at the version's own time. The
 * server decides who may; each call says why it was refused itself
 * (OWN_ERRORS). Only the trash's Versions part loads this: the table route
 * never carries it.
 */

import axiosInstance, { OWN_ERRORS } from "@/lib/axiosInstance"

/** A named version: `at` is the moment it names, to the microsecond, as the server keeps it. */
export interface TableVersion {
  id: string
  table_id: string
  name: string
  at: string
  created_by: string
  created_at: string
  /** Who named it, when the server knows their name. */
  by_name?: string
}

/** A page of versions, newest first; `next`, when there are more, is the cursor the next page is read with. */
export interface VersionsPage {
  items: TableVersion[]
  more: boolean
  next?: string
}

const path = (tableId: string, id?: string) => `/tables/${tableId}/versions${id ? `/${id}` : ""}`

/** A page of a table's versions: the first, or the one after the page whose `next` is `cursor`. */
export async function readVersions(tableId: string, cursor?: string): Promise<VersionsPage> {
  const q = cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""
  const res = await axiosInstance.get(`${path(tableId)}${q}`, OWN_ERRORS)
  const page = res.data?.data as Partial<VersionsPage> | undefined
  return { ...page, items: page?.items ?? [], more: !!page?.more }
}

/** Names the table as it is now. */
export async function nameVersion(tableId: string, name: string): Promise<TableVersion> {
  const res = await axiosInstance.post(path(tableId), { name }, OWN_ERRORS)
  return res.data?.data as TableVersion
}

export async function renameVersion(tableId: string, id: string, name: string): Promise<TableVersion> {
  const res = await axiosInstance.patch(path(tableId, id), { name }, OWN_ERRORS)
  return res.data?.data as TableVersion
}

/** Deletes a version's name: the table's history keeps every change. */
export async function deleteVersion(tableId: string, id: string): Promise<void> {
  await axiosInstance.delete(path(tableId, id), OWN_ERRORS)
}
