/**
 * Opening a task list on a saved view, and applying one (linear-30): loaded
 * only when a list opens on a view (hooks/useListViews: its address names
 * one, the person opened one there before, or the project has a default) or
 * one is chosen, so the list's first screen carries none of it. A lazy module
 * never imports the shared core (it would be copied into this chunk): types
 * only.
 */
import type { ColumnFiltersState, SortingState, Table } from "@tanstack/react-table"
import type { RowProp } from "@/components/task/GroupedTaskList"
import type { Layout, ShowCompleted } from "@/components/task/WorkToolbar"
import type { ListDisplay } from "@/hooks/useListDisplay"
import type { Grouping } from "@/lib/tasks/grouping"
import type { SavedTaskView } from "@/lib/tasks/views"

/**
 * The view a list opens on (linear-30): the one its address names; else the
 * one the person last chose in this list (theirs, to override the project's
 * for themselves); else the project's default. None when the address carries
 * a list of its own (a shared link), or the view named can't be read.
 */
export function openingView(views: readonly SavedTaskView[], { asked, last, addressed }: { asked?: string | null; last?: string | null; addressed?: boolean }): SavedTaskView | undefined {
  if (asked) return views.find((v) => v.id === asked)
  if (addressed) return undefined
  return (last ? views.find((v) => v.id === last) : undefined) ?? views.find((v) => v.is_default)
}

/** The list a view is applied to: its table, its display (which keeps the view applied) and its layout. */
export interface ViewTarget<T> {
  table: Table<T>
  setDisplay: (patch: Partial<ListDisplay>) => void
  layout: Layout
  onLayout?: (l: Layout) => void
}

/**
 * Applies a view to a list: its filters, sort and columns and, when it keeps
 * them, its grouping, sub-grouping, the rows' properties, finished work and
 * layout; and keeps it in the list's display as the person's last there.
 */
export function applyView<T>(v: SavedTaskView, to: ViewTarget<T>) {
  const { filters, sort, columns, display: d } = v.state
  to.table.setColumnFilters((filters ?? []) as ColumnFiltersState)
  to.table.setSorting((sort ?? []) as SortingState)
  if (columns) to.table.setColumnVisibility(columns)
  to.setDisplay({
    view: v.id,
    ...(d && {
      ...(d.grouping && { grouping: d.grouping as Grouping }),
      subGrouping: d.subGrouping as Grouping | undefined,
      ...(d.props && { props: d.props as RowProp[] }),
      ...(d.showCompleted && { showCompleted: d.showCompleted as ShowCompleted }),
    }),
  })
  if (d?.layout && d.layout !== to.layout) to.onLayout?.(d.layout)
}

/** A list with saved views (hooks/useListViews): what it is applied to, and what decides the view it opens on. */
export interface ListViews<T> extends ViewTarget<T> {
  scope: string
  /** The address carries a list of its own (a shared link): no remembered or default view replaces it. */
  addressed: boolean
  /** The view last opened in this list (its display keeps it). */
  last?: string
  /** The project's default view, as the list's own read names it (a project's list only). */
  defaultView?: string
}

/** The address each list was last opened on its view for (by its table: one per list on the page). */
const opened = new WeakMap<object, string>()

/**
 * A list's views at work: applies the view chosen; else, once its views are
 * read, opens it on its view (openingView), once per list and address, so the
 * views read again (a view saved) never move the list.
 */
export function listViews<T>(list: ListViews<T> & { asked: string | null }, views: readonly SavedTaskView[] | undefined, chosen?: SavedTaskView) {
  const key = `${list.scope}|${list.asked ?? ""}`
  if (!chosen && (!views || opened.get(list.table) === key)) return
  opened.set(list.table, key)
  const v = chosen ?? openingView(views!, list)
  if (v) applyView(v, list)
}
