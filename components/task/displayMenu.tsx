"use client"

// Display's body (WorkToolbar's DisplayMenu, work.md W11): saved views, the
// layout, grouping, ordering, completed tasks and the row's properties. A
// chunk of its own, with the app's select (app/firstLoad.test.ts): a list's
// first screen draws only the Display button, and this loads as the pointer
// or the focus reaches it.

import * as React from "react"
import Link from "next/link"
import type { ColumnFiltersState, SortingState, Table } from "@tanstack/react-table"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { RowProp } from "@/components/task/GroupedTaskList"
import type { ListDisplay } from "@/components/task/WorkToolbar"
import { ExportCSVButton } from "@/components/task/ExportCSVButton"
import { AddViewToDashboard } from "@/components/dashboards/addViewToDashboard"
import { WorkSegmented } from "@/components/task/WorkTabs"
import { useProjectFields } from "@/hooks/useProjectFields"
import { useTaskViews } from "@/hooks/useTaskViews"
import { useToast } from "@/hooks/use-toast"
import { insightsHref } from "@/lib/board/boardQuery"
import { ArrowDown, ArrowUp, BarChart3, Bookmark } from "@/lib/icons"
import { DUE_WEEK } from "@/lib/tasks/listAddress"
import { GROUPINGS, type Grouping } from "@/lib/tasks/grouping"
import { GROUPABLE_FIELDS, VALUE_GROUPINGS } from "@/lib/tasks/groupingChoices"
import { useSlaView } from "@/hooks/useSlaView"
import { SLA_SORT, TASK_SLA } from "@/lib/work/slaFilter"
import { sameView, taskViewScope, VISIBILITY_WORDS, type SavedTaskView, type TaskViewState, type ViewVisibility } from "@/lib/tasks/views"
import { ViewActions, type Confirm, type Starring } from "@/components/task/viewActions"
import { Globe, Users } from "@/lib/icons"
import { cn } from "@/lib/utils/helpers/cn"
import type * as WorkWords from "@/lib/work/workWords"

const PROP_LABELS: Record<Exclude<RowProp, `field:${string}`>, string> = {
  priority: "Priority",
  labels: "Labels",
  due: "Due",
  assignee: "Assignee",
  estimate: "Estimate",
  project: "Project",
  badges: "Badges",
  customers: "Customers",
}

const ORDERINGS = [
  { value: "", label: "Manual" },
  { value: "task_due_date", label: "Due date" },
  { value: "task_start_date", label: "Start date" },
  { value: "task_created_at", label: "Created" },
]

/** Display's body (work.md W11): saved views, layout, grouping, ordering, completed, properties. */
export function DisplayMenuBody<TData>({
  projectId,
  table,
  grouping,
  onGrouping,
  subGrouping,
  onSubGrouping,
  onView,
  props,
  allProps,
  onProps,
  showCompleted,
  onShowCompleted,
  layout,
  onLayout,
  onReset,
  onExport,
  startNaming = false,
  words,
  starring,
  confirm,
}: {
  projectId?: string
  table: Table<TData>
  /** Opened by Save as view's key (Alt + V): naming at once. */
  startNaming?: boolean
  /** The Work Commands' words (lib/work/workWords), handed in with this body from their one chunk (components/task/WorkToolbar). */
  words: typeof WorkWords
  /** Starring a saved view (components/task/viewActions), lent by the list's toolbar: Display's chunk never imports the places API. */
  starring?: Starring
  /** The app's confirm, for a saved view's Delete view, lent by the list's toolbar: Display's chunk never imports it (components/task/viewActions). */
  confirm: Confirm
} & ListDisplay) {
  // The Work Commands this menu holds, with their keys (lib/work/workKeys, their words lib/work/workWords): Ctrl/⌘ + B, Alt + V.
  const LAYOUT = words.workCommand("layout")
  const SAVE_VIEW = words.workCommand("save-view")
  const { keyHint, keyShortcuts } = words
  const scope = taskViewScope(projectId)
  const { views, save, busy, update, remove, setDefault, canSave, canDefault } = useTaskViews(scope)
  const { toast } = useToast()
  const state = table.getState()
  // What the list shows and how it is arranged: what a view keeps (linear-30).
  const current: TaskViewState = {
    filters: state.columnFilters,
    sort: state.sorting,
    columns: state.columnVisibility,
    display: { grouping, subGrouping, layout, props, showCompleted },
  }
  const [sharing, setSharing] = React.useState<ViewVisibility>("personal")
  const shares = (Object.keys(VISIBILITY_WORDS) as ViewVisibility[]).filter((v) => canSave[v])
  const active = views.find((v) => sameView(v.state, current))
  const [naming, setNaming] = React.useState<string | null>(startNaming ? "" : null)
  const { fields } = useProjectFields(projectId)
  const fieldNames = Object.fromEntries(fields.map((f) => [f.id, f.name]))
  const shownProps = [...allProps, ...fields.map((f) => `field:${f.id}` as RowProp)]
  const sort = state.sorting[0]
  // The list's own apply (hooks/useListViews) when it has one: filters, sort and arrangement, remembered as the person's last.
  const apply = (v: SavedTaskView) => {
    if (onView) return onView(v)
    table.setColumnFilters((v.state.filters ?? []) as ColumnFiltersState)
    table.setSorting((v.state.sort ?? []) as SortingState)
    if (v.state.columns) table.setColumnVisibility(v.state.columns)
  }
  // A project's SLA grouping and sort (linear-24) only for a reader of its SLA state with SLAs on (a guest's GET /sla is a 403).
  const sla = useSlaView(projectId, !!projectId)
  // Any field with discrete values groups (linear-30): tags, the project's own fields; milestones on a project's list. None stays last.
  const groupings = [
    ...[...GROUPINGS, ...VALUE_GROUPINGS].filter((g) => g.value !== "none" && (projectId ? g.value !== "project" : g.value !== "assignee" && g.value !== "milestone") && (g.value !== "sla" || sla.shows)),
    ...fields.filter((f) => GROUPABLE_FIELDS.includes(f.type)).map((f) => ({ value: `field:${f.id}` as Grouping, label: f.name })),
    ...GROUPINGS.filter((g) => g.value === "none"),
  ]
  const subGroupings = groupings.filter((g) => g.value !== grouping && g.value !== "none")
  // Customers (linear-25) sorts what the list has loaded by how many asked: offered where the list shows the counts
  // (a project's list, to its members), most first when picked.
  const orderings = [
    ...ORDERINGS,
    ...(allProps.includes("customers") ? [{ value: "customers", label: "Customers" }] : []),
    ...(sla.shows ? [{ value: TASK_SLA, label: SLA_SORT.label }] : []),
  ]
  // The SLA sort runs one way only (the server reads no direction for it): no direction is offered or sent.
  const oneWay = sort?.id === TASK_SLA
  return (
    <>
      {views.length > 0 && (
        <Section title="Views">
          <ul className="-mx-1 grid gap-px">
            {views.slice(0, 9).map((v, i) => (
              <li key={v.id} className="group flex items-center gap-0.5">
                <button type="button" onClick={() => apply(v)} className="flex h-[30px] min-w-0 flex-1 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-press">
                  {v.visibility === "workspace" ? (
                    <Globe className="size-3.5 text-ink-3" aria-label={VISIBILITY_WORDS.workspace} />
                  ) : v.visibility === "project" ? (
                    <Users className="size-3.5 text-ink-3" aria-label={VISIBILITY_WORDS.project} />
                  ) : (
                    <Bookmark className="size-3.5 text-ink-3" aria-hidden="true" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{v.name}</span>
                  {v.is_default && <span className="rounded-sm bg-brand/10 px-1 text-xs font-[510] text-brand">Default</span>}
                  {active?.id === v.id && <span aria-label="Showing" className="size-1.5 rounded-full bg-brand" />}
                  <span className="kbd">{i + 1}</span>
                </button>
                <AddViewToDashboard view={v} project={projectId} className="pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100" />
                <ViewActions view={v} current={current} canSave={canSave} canDefault={canDefault} update={update} remove={remove} setDefault={setDefault} starring={starring} confirm={confirm} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {onLayout && layout && (
        <Section title="Layout" hint={{ label: LAYOUT.label, key: keyHint(LAYOUT) }}>
          <WorkSegmented
            label="Layout"
            value={layout}
            onChange={onLayout}
            className="flex w-full"
            options={[
              { value: "list", label: "List" },
              { value: "kanban", label: "Board" },
              ...(projectId ? [{ value: "timeline" as const, label: "Timeline" }] : []),
            ]}
          />
        </Section>
      )}
      <Section title="Arrange">
        <Row label="Grouping">
          <MenuSelect value={grouping} onChange={(v) => onGrouping(v as Grouping)} options={groupings} label="Grouping" />
        </Row>
        {onSubGrouping && grouping !== "none" && (
          <Row label="Sub-grouping">
            <MenuSelect
              value={subGrouping && subGrouping !== grouping ? subGrouping : ""}
              onChange={(v) => onSubGrouping((v || undefined) as Grouping | undefined)}
              options={[{ value: "", label: "None" }, ...subGroupings]}
              label="Sub-grouping"
            />
          </Row>
        )}
        <Row label="Ordering">
          <span className="flex items-center gap-1">
            <MenuSelect value={sort?.id ?? ""} onChange={(v) => table.setSorting(v ? [{ id: v, desc: v === "customers" || (v !== TASK_SLA && !!sort?.desc) }] : [])} options={orderings} label="Ordering" />
            {sort && !oneWay && (
              <button type="button" aria-label={sort.desc ? "Descending" : "Ascending"} title={sort.desc ? "Descending" : "Ascending"} onClick={() => table.setSorting([{ id: sort.id, desc: !sort.desc }])} className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-raised text-ink-2 shadow-e1 hover:text-foreground">
                {sort.desc ? <ArrowDown className="size-3.5" aria-hidden="true" /> : <ArrowUp className="size-3.5" aria-hidden="true" />}
              </button>
            )}
          </span>
        </Row>
        <Row label="Completed">
          <WorkSegmented
            label="Show completed"
            value={showCompleted}
            onChange={onShowCompleted}
            options={[
              { value: "all", label: "All" },
              { value: "week", label: "7 days" },
              { value: "none", label: "None" },
            ]}
          />
        </Row>
      </Section>
      <Section title="Properties">
        <div className="flex flex-wrap gap-1">
          {shownProps.map((p) => {
            const on = props.includes(p)
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                onClick={() => onProps(on ? props.filter((x) => x !== p) : [...props, p])}
                className={cn("h-7 rounded-md px-2 text-ui-sm font-[510] transition-colors", on ? "bg-raised text-foreground shadow-e1" : "text-ink-3 hover:text-ink-2")}
              >
                {p.startsWith("field:") ? fieldNames[p.slice(6)] ?? "Field" : PROP_LABELS[p as keyof typeof PROP_LABELS]}
              </button>
            )
          })}
        </div>
      </Section>
      {/* Insights (B9-b1, L32): the project's report, or My tasks' (the
          reader's own work), narrowed to this list's filters and search. Due
          this week is the list's own filter, so the report can't keep it, and
          says so. */}
      <Link
        href={insightsHref(projectId, state.columnFilters, typeof state.globalFilter === "string" ? state.globalFilter : "", active?.name ?? "")}
        className="-mx-1 mt-3 flex min-h-[30px] items-center gap-2 rounded-md px-2 text-sm hover:bg-press"
      >
        <BarChart3 className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">Insights for this view</span>
        {state.columnFilters.some((f) => f.id === DUE_WEEK) && <span className="shrink-0 text-xs text-ink-3">without due this week</span>}
      </Link>
      <div className="-mx-3 mt-3 flex items-center justify-between border-t border-line px-2 pt-2">
        {naming === null ? (
          <Button variant="ghost" size="sm" onClick={() => setNaming("")} title={`${SAVE_VIEW.label} (${keyHint(SAVE_VIEW)})`} aria-keyshortcuts={keyShortcuts(SAVE_VIEW)}>
            {SAVE_VIEW.label}
            <kbd aria-hidden className="kbd ml-1.5">
              {keyHint(SAVE_VIEW)}
            </kbd>
          </Button>
        ) : (
          <form
            className="flex flex-1 items-center gap-1"
            onSubmit={async (e) => {
              e.preventDefault()
              const name = naming.trim()
              if (!name) return
              const v = await save(name, current, sharing)
              if (v) toast({ title: `Saved “${v.name}”` })
              setNaming(null)
            }}
          >
            <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={60} aria-label="View name" placeholder="Name this view" className="field-surface h-7 min-w-0 flex-1 rounded-md px-2 text-ui-sm" />
            {shares.length > 1 && (
              <MenuSelect value={sharing} onChange={(v) => setSharing((v || "personal") as ViewVisibility)} options={shares.map((v) => ({ value: v, label: VISIBILITY_WORDS[v] }))} label="Who sees it" />
            )}
            <Button type="submit" size="sm" variant="secondary" disabled={busy || !naming.trim()}>
              Save
            </Button>
          </form>
        )}
        {naming === null && (
          <span className="flex items-center">
            {onExport && <ExportCSVButton onExport={onExport} />}
            <Button variant="ghost" size="sm" className="text-ink-3" onClick={onReset}>
              Reset
            </Button>
          </span>
        )}
      </div>
    </>
  )
}

function Section({ title, hint, children }: { title: string; /** Its Work Command's label and key hint. */ hint?: { label: string; key: string }; children: React.ReactNode }) {
  return (
    <div className="mb-3 last:mb-0">
      <p className="mb-1.5 flex items-center text-xs font-[510] text-ink-3" title={hint ? `${hint.label} (${hint.key})` : undefined}>
        {title}
        {hint && (
          // Its key, right-aligned as a menu's hint.
          <kbd aria-hidden className="kbd ml-auto">
            {hint.key}
          </kbd>
        )}
      </p>
      {children}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex h-[30px] items-center justify-between gap-2">
      <span className="text-ui-sm text-ink-2">{label}</span>
      {children}
    </div>
  )
}

/**
 * A choice inside the Display menu: the app's own select (a native one drew
 * the system's chevron and list), 28 px to match the rows' controls. Radix
 * takes no empty value, so "none" stands in for the option whose value is "".
 */
const NONE = "__none"
function MenuSelect({ value, onChange, options, label }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; label: string }) {
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? "" : v)}>
      <SelectTrigger dense aria-label={label} className="h-7 w-[128px] bg-raised text-ui-sm font-[510] text-foreground shadow-e1">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="end">
        {options.map((o) => (
          <SelectItem key={o.value || NONE} value={o.value || NONE}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
