import { tablePath } from "@/lib/tables/route"
import { app_doc_path } from "@/types/paths"
import type { Thread } from "./types"

/** Where a thread lives beyond the thread itself: a row's table. */
export interface ThreadPlace {
  tableId?: string
}

/**
 * Where a thread opens, from origin ("" for a path alone): a doc's in its doc,
 * a table row's in its table, on the row, at the thread; "" for a row whose
 * table isn't known or a kind nothing here opens. The one builder for the
 * link a task made from a thread carries (ThreadTaskAction) and
 * anything else that links to one. Pure.
 */
export function threadLink(origin: string, thread: Pick<Thread, "id" | "resource_kind" | "resource_uuid">, place: ThreadPlace = {}): string {
  switch (thread.resource_kind) {
    case "doc":
      return `${origin}${app_doc_path}/${encodeURIComponent(thread.resource_uuid)}?thread=${encodeURIComponent(thread.id)}`
    case "table_row":
      return place.tableId ? `${origin}${tablePath(place.tableId, { row: thread.resource_uuid, thread: thread.id })}` : ""
    default:
      return ""
  }
}
