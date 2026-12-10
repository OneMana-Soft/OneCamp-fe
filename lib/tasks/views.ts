/**
 * Saved task views: what a task list shows (filters, sort, columns) and how
 * it is arranged (grouping, sub-grouping, layout, the row's properties),
 * kept by name per list (linear-30). Pure helpers; the views live on the
 * server, which says who may read and change each (business/TaskView): a
 * personal view is its owner's; a project's is read by the project's people
 * and changed by its members who edit tasks; the workspace's (My Tasks) is
 * made by workspace admins and read by every member.
 */

export interface TaskViewState {
  filters: { id: string; value: unknown }[]
  sort: { id: string; desc: boolean }[]
  /** Desktop table only: which columns are hidden or shown. */
  columns?: Record<string, boolean>
  /** How the list is arranged; a view saved before these has none, and keeps the list's own. */
  display?: ViewDisplay
}

export interface ViewDisplay {
  grouping?: string
  subGrouping?: string
  layout?: "list" | "kanban" | "timeline"
  props?: string[]
  showCompleted?: string
}

/** A saved search's state (scope "search", asana-13): its text, which the server builds as the saver and never lists back. */
export interface SearchViewState {
  q: string
}

/** Who sees a view: its owner, everyone in its project, or every member (My Tasks). */
export type ViewVisibility = "personal" | "project" | "workspace"

export interface SavedTaskView {
  id: string
  scope: string
  name: string
  state: TaskViewState
  owner_id?: string
  visibility?: ViewVisibility
  /** The view its project's list opens on. */
  is_default?: boolean
  /** What the reader may do with it, as the server decided. */
  rights?: { read: boolean; change: boolean; delete: boolean; make_default: boolean }
}

/** The words for who sees a view, in the list it is in. */
export const VISIBILITY_WORDS: Record<ViewVisibility, string> = { personal: "Only me", project: "Everyone in the project", workspace: "Everyone in the workspace" }

export const taskViewScope = (projectId?: string) => (projectId ? `project:${projectId}` : "mine")

/** The project a list's scope is, or none for My Tasks. */
export const scopeProject = (scope: string) => (scope.startsWith("project:") ? scope.slice("project:".length) : undefined)

/** A view stripped to what it means, so key order and empties don't matter. */
function canonical(s: TaskViewState, display: boolean): string {
  const filters = [...(s.filters ?? [])]
    .filter((f) => !(Array.isArray(f.value) && f.value.length === 0))
    .map((f) => ({ id: f.id, value: Array.isArray(f.value) ? [...f.value].map(String).sort() : f.value }))
    .sort((a, b) => a.id.localeCompare(b.id))
  const sort = (s.sort ?? []).map((x) => ({ id: x.id, desc: !!x.desc }))
  const columns = Object.entries(s.columns ?? {})
    .filter(([, v]) => v === false)
    .map(([k]) => k)
    .sort()
  // Arrangement counts only when the view keeps one (one saved before it keeps the list's own).
  const d = display ? s.display : undefined
  return JSON.stringify({ filters, sort, columns, grouping: d?.grouping, then: d?.subGrouping })
}

/** Whether the list is showing exactly this view. Columns count only when the
 *  caller tracks them (the phone drawers don't). */
export function sameView(a: TaskViewState, b: TaskViewState, withColumns = true): boolean {
  const display = !!a.display && !!b.display
  if (!withColumns) return canonical({ ...a, columns: {} }, display) === canonical({ ...b, columns: {} }, display)
  return canonical(a, display) === canonical(b, display)
}
