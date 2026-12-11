"use client"

import * as React from "react"
import type { Table } from "@tanstack/react-table"
import { useDispatch } from "react-redux"
import { useTranslation } from "@/lib/utils/i18n"

import { Button } from "@/components/ui/button"
import { Chip } from "@/components/ui/chip"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { PriorityGlyph, StatusGlyph } from "@/components/ui/graphics/glyphs"
import { ProjectTile } from "@/components/ui/graphics/ProjectTile"
import TaskTypeGlyph from "@/components/task/TypeGlyphOnDemand"
import { useProjectTypes } from "@/hooks/useProjectTypes"
import { ProjectTypesState } from "@/components/task/ProjectTypesState"
import { PLAIN_TASK } from "@/lib/work/workTypes"
import { IdentityMark } from "@/components/ui/graphics/IdentityMark"
import { avatarSeed } from "@/lib/utils/getAvatarColor"
import { statusKindOf } from "@/components/task/taskStatusCell"
import { CyclesButton, warmSwitcher } from "@/components/task/cyclesButton"
import { TaskTableFieldFilter, warmFieldFilter } from "@/components/task/taskTableFieldFilter"
import { useProjectStatuses } from "@/hooks/useProjectStatuses"
import { useProjectFields, usePeople } from "@/hooks/useProjectFields"
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch"
import axiosInstance from "@/lib/axiosInstance"
import { Filter, Plus, Rocket, Search, SlidersHorizontal, Timer, Users } from "@/lib/icons"
import { useSlaView } from "@/hooks/useSlaView"
import { cycleFilter } from "@/lib/tasks/cycles"
import type { Grouping } from "@/lib/tasks/grouping"
import type { SavedTaskView } from "@/lib/tasks/views"
import { DUE_WEEK } from "@/lib/tasks/listAddress"
import { displayNameOf } from "@/lib/personName"
import { isBuiltInStatus } from "@/lib/taskStatus"
import { cn } from "@/lib/utils/helpers/cn"
import { loadWorkWords, onCommandKeys } from "@/lib/work/workCode"
import { GetEndpointUrl } from "@/services/endPoints"
import { ProjectsGet } from "@/services/endpoints/projects"
import { openUI } from "@/store/slice/uiSlice"
import type { ProjectInfoRawInterface } from "@/types/project"
import type { UserProfileInterface } from "@/types/user"
import type { RowProp } from "@/components/task/GroupedTaskList"
import { WorkSegmented } from "@/components/task/WorkTabs"
import { lazyView } from "@/lib/lazy/lazyView"
import type { Confirm } from "@/components/task/viewActions"
import { lazyChunk } from "@/lib/loadChunk"
import { LazySearchInput, warmSearchInput } from "@/components/ui/lazy-search-input"
import { TASK_PRIORITIES } from "@/types/taskScale"

/** The toolbar's height (work.md W10, §1.6.6). */
export const TOOLBAR_H = "h-11"

export type ShowCompleted = "all" | "week" | "none"
export type Layout = "list" | "kanban" | "timeline"

const PRIORITY_VALUES = TASK_PRIORITIES

/** What a list's Display offers (DisplayMenu). */
export interface ListDisplay {
  grouping: Grouping
  onGrouping: (g: Grouping) => void
  /** A second grouping, splitting each group (linear-30). */
  subGrouping?: Grouping
  onSubGrouping?: (g: Grouping | undefined) => void
  /** Applies a saved view to the whole list (hooks/useListViews): its filters, sort and arrangement. */
  onView?: (v: SavedTaskView) => void
  props: RowProp[]
  allProps: RowProp[]
  onProps: (p: RowProp[]) => void
  showCompleted: ShowCompleted
  onShowCompleted: (v: ShowCompleted) => void
  layout?: Layout
  onLayout?: (l: Layout) => void
  onReset: () => void
  onExport?: () => Promise<void>
}

type WorkToolbarProps<TData> = {
  table: Table<TData>
  projectId?: string
  /** The screen's own controls after the filter chips: a board's tags, the columns it hides. */
  extra?: React.ReactNode
  /** Whether the reader adds tasks (else no New task, no C). */
  canCreate?: boolean
} & ({ display: React.ReactElement } | ({ display?: undefined } & ListDisplay))

/**
 * The work area's one toolbar (design v3, work.md W10): 44 px, ghost Filter
 * with the active filters as chips after it, then search as an icon that
 * opens in place, Display, and the one primary, New task. It replaced nine
 * bordered buttons of equal weight in one or two rows. A project's list and
 * its board share it (PTC-6: the board drew its own chips, with no Filter,
 * Search or Cycle); the board brings its own Display.
 */
export function WorkToolbar<TData>(toolbar: WorkToolbarProps<TData>) {
  const { table, projectId, extra, canCreate = true } = toolbar
  const dispatch = useDispatch()
  const { t } = useTranslation()
  const { options: statusOpts } = useProjectStatuses(projectId)
  const { fields } = useProjectFields(projectId)
  const { people } = usePeople(projectId, fields)
  const state = table.getState()
  const filters = state.columnFilters
  const valuesOf = (id: string) => ((filters.find((f) => f.id === id)?.value as string[] | undefined) ?? [])
  const setValues = (id: string, values: string[]) =>
    table.setColumnFilters((prev) => [...prev.filter((f) => f.id !== id), ...(values.length ? [{ id, value: values }] : [])])
  const toggle = (id: string, v: string) => {
    const cur = valuesOf(id)
    setValues(id, cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v])
  }

  // The menus' bodies are chunks of their own. They load once the list has
  // painted and the page is idle, so the first screen stays small and a
  // first open still finds them in: a finger's tap has no hover to start them.
  const ownDisplay = toolbar.display === undefined
  const hasFields = fields.length > 0
  React.useEffect(() => {
    const warm = () => {
      if (ownDisplay) void warmDisplay()
      if (projectId) void warmSwitcher()
      if (projectId && hasFields) void warmFieldFilter()
    }
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void }
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(warm, { timeout: 3000 })
      return () => w.cancelIdleCallback?.(id)
    }
    const t = window.setTimeout(warm, 1500)
    return () => window.clearTimeout(t)
  }, [ownDisplay, projectId, hasFields])

  const members = useFetch<ProjectInfoRawInterface>(projectId ? `${ProjectsGet.GetProjectMemberInfo}/${projectId}` : "")
  const self = useFetchOnlyOnce<UserProfileInterface>(projectId ? "" : GetEndpointUrl.SelfProfile)
  const people2 = members.data?.data.project_members ?? []
  const projects = self.data?.data.user_projects ?? []

  const statusName = (v: string) => {
    const o = statusOpts.find((x) => x.value === v)
    return o ? (isBuiltInStatus(o.value) ? t(o.value, { defaultValue: o.label }) : o.label) : v
  }
  const chips: { id: string; facet: string; words: React.ReactNode; glyph?: React.ReactNode }[] = []
  const status = valuesOf("task_status")
  if (status.length) {
    const first = statusOpts.find((o) => o.value === status[0])
    chips.push({ id: "task_status", facet: "Status", words: status.map(statusName).join(", "), glyph: first ? <StatusGlyph status={statusKindOf(first)} hue={first.hue} size={14} /> : undefined })
  }
  const prio = valuesOf("task_priority")
  if (prio.length) chips.push({ id: "task_priority", facet: "Priority", words: prio.map((p) => PRIORITY_VALUES.find((x) => x.value === p)?.label ?? p).join(", "), glyph: <PriorityGlyph level={PRIORITY_VALUES.find((x) => x.value === prio[0])?.level ?? 0} size={14} /> })
  // A project's types (linear-03), read once the filter opens or a type filter needs its names.
  const kinds = valuesOf("task_work_type")
  const [filterOpen, setFilterOpen] = React.useState(false)
  const { types, loading: typesLoading, failed: typesFailed } = useProjectTypes(projectId, filterOpen || kinds.length > 0)
  if (kinds.length) {
    const first = types.find((x) => x.id === kinds[0])
    chips.push({ id: "task_work_type", facet: "Type", words: kinds.map((v) => types.find((x) => x.id === v)?.name ?? "a type").join(", "), glyph: first ? <TaskTypeGlyph type={first} className="text-ink-2" decorative /> : undefined })
  }
  // A project's releases (jira-04): the chip's words and the facet's list come with their chunk (releaseFacet).
  const inRelease = valuesOf("task_release")
  if (projectId && inRelease.length)
    chips.push({ id: "task_release", facet: "Release", words: <ReleaseParts.View fallback="…" render={(m) => <m.ReleaseWords projectId={projectId} http={axiosInstance} chosen={inRelease} />} /> })
  // A project's SLAs (linear-24), read when asked: a guest's 403, SLAs off or a failed read take an SLA filter and sort out (V-1011).
  const inSla = valuesOf("task_sla")
  const slaSorted = state.sorting.some((s) => s.id === "task_sla")
  const sla = useSlaView(projectId, filterOpen || inSla.length > 0 || slaSorted)
  React.useEffect(() => {
    if (!sla.refused || !(inSla.length || slaSorted)) return
    table.setColumnFilters((prev) => prev.filter((f) => f.id !== "task_sla"))
    table.setSorting((prev) => prev.filter((s) => s.id !== "task_sla"))
  }, [sla.refused, inSla.length, slaSorted, table])
  if (projectId && inSla.length && !sla.refused)
    chips.push({ id: "task_sla", facet: "SLA", words: <SlaParts.View fallback="…" render={(m) => <m.SlaWords chosen={inSla} />} /> })
  const who = valuesOf("task_assignee_name")
  if (who.length) chips.push({ id: "task_assignee_name", facet: "Assignee", words: who.map((u) => displayNameOf(people2.find((p) => p.uid === u)) || "someone").join(", ") })
  const proj = valuesOf("task_project_name")
  if (proj.length) chips.push({ id: "task_project_name", facet: "Project", words: proj.map((u) => projects.find((p) => p.uid === u)?.project_name || "a project").join(", ") })

  // The header's counts filter by these (lib/tasks/listAddress).
  if (filters.some((f) => f.id === "overdue")) chips.push({ id: "overdue", facet: "Due", words: "overdue" })
  if (filters.some((f) => f.id === DUE_WEEK)) chips.push({ id: DUE_WEEK, facet: "Due", words: "this week" })

  const activeCycleId = valuesOf("task_cycle")[0]
  const showCycle = React.useCallback(
    (id: string | null) => table.setColumnFilters((prev) => [...prev.filter((f) => f.id !== "task_cycle"), ...(id ? [cycleFilter(id)] : [])]),
    [table],
  )

  // "/" opens search; F opens Filter; C makes a task (when the list has the keys).
  const [searching, setSearching] = React.useState(!!state.globalFilter)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const newTask = React.useCallback(
    (e?: { altKey: boolean }) => dispatch(openUI({ key: "createTask", data: { projectId, assignToMe: !projectId, pickTemplate: e?.altKey } })),
    [dispatch, projectId],
  )
  const bar = React.useRef<HTMLDivElement>(null)
  // The toolbar's Work Command (lib/work/workKeys): Alt + V saves a view (Ctrl/⌘ + B is the page's: hooks/useLayoutKey),
  // read in the list's keys' chunk (lib/work/listCommands saveViewKey), which holds a press that comes first.
  const latest = React.useRef(toolbar)
  latest.current = toolbar
  const [saving, setSaving] = React.useState(0)
  React.useEffect(
    () => onCommandKeys(window, (code, e) => code.saveViewKey(e, bar.current, () => latest.current.display === undefined && (setSaving((n) => n + 1), true))),
    [],
  )
  React.useEffect(() => {
    // "G then C" goes to Channels (lib/goKeys): a key just after G is not ours.
    let lastG = 0
    const onKey = (e: KeyboardEvent) => {
      // Alt+C by key code: a Mac's Option+C types "ç".
      if (e.metaKey || e.ctrlKey || (e.altKey && e.code !== "KeyC")) return
      if (e.key === "g" || e.key === "G") {
        lastG = Date.now()
        return
      }
      if (Date.now() - lastG < 1500) return
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest("[role=dialog],[role=menu],[data-right-panel]"))) return
      // Not the toolbar's key: no layout (checkVisibility).
      const create = (e.key === "c" || e.key === "C" || e.altKey) && canCreate
      if (e.key !== "/" && e.key !== "f" && e.key !== "F" && !create) return
      // Only the list that is on screen answers (a kept tab is hidden).
      if (!bar.current || !bar.current.checkVisibility?.()) return
      if (e.key === "/") {
        e.preventDefault()
        setSearching(true)
        requestAnimationFrame(() => searchRef.current?.focus())
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault()
        setFilterOpen(true)
      } else if (create) {
        e.preventDefault()
        newTask(e)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [newTask, canCreate])

  const clearAll = () => {
    table.setColumnFilters((prev) => prev.filter((f) => f.id === "task_cycle"))
    table.setGlobalFilter("")
  }

  return (
    // A container: with a side panel open the list can be 300 px wide, and the
    // band's words give way (Display and New task to their icons) before
    // New task is pushed out of sight.
    <div ref={bar} data-work-toolbar="" className={cn(TOOLBAR_H, "@container flex items-center gap-1.5 border-b border-line pl-4 pr-4")}>
      <DropdownMenu open={filterOpen} onOpenChange={setFilterOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="shrink-0 text-ui-sm" title="Filter (F)">
            <Filter className="size-3.5" />
            Filter
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-[280px] p-1">
          <FacetSub label="Status" glyph={<StatusGlyph status="progress" size={14} />}>
            {statusOpts.map((o) => (
              <DropdownMenuCheckboxItem key={o.value} checked={status.includes(o.value)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle("task_status", o.value)} className="h-[30px] gap-2 text-sm">
                <StatusGlyph status={statusKindOf(o)} hue={o.hue} />
                {statusName(o.value)}
              </DropdownMenuCheckboxItem>
            ))}
          </FacetSub>
          <FacetSub label="Priority" glyph={<PriorityGlyph level={3} size={14} />}>
            {PRIORITY_VALUES.map((p) => (
              <DropdownMenuCheckboxItem key={p.value} checked={prio.includes(p.value)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle("task_priority", p.value)} className="h-[30px] gap-2 text-sm">
                <PriorityGlyph level={p.level} />
                {p.label}
              </DropdownMenuCheckboxItem>
            ))}
          </FacetSub>
          {projectId && (
            <FacetSub label="Type" glyph={<TaskTypeGlyph type={PLAIN_TASK} className="text-ink-3" decorative />}>
              <ProjectTypesState loading={typesLoading} failed={typesFailed} />
              {types.map((k) => (
                <DropdownMenuCheckboxItem key={k.id} checked={kinds.includes(k.id)} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle("task_work_type", k.id)} className="h-[30px] gap-2 text-sm">
                  <TaskTypeGlyph type={k} className="text-ink-2" decorative />
                  <span className="truncate">{k.name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </FacetSub>
          )}
          {projectId && (
            <FacetSub label="Release" glyph={<Rocket className="size-3.5 text-ink-3" />}>
              <ReleaseParts.View
                fallback={<ProjectTypesState loading failed={false} what="releases" />}
                render={(m) => <m.ReleaseFacet projectId={projectId} http={axiosInstance} chosen={inRelease} onToggle={(id) => toggle("task_release", id)} State={ProjectTypesState} />}
              />
            </FacetSub>
          )}
          {projectId ? (
            <FacetSub label="Assignee" glyph={<Users className="size-3.5 text-ink-3" />}>
              {people2.map((p) => (
                <DropdownMenuCheckboxItem key={p.uid} checked={who.includes(p.uid || "")} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle("task_assignee_name", p.uid || "")} className="h-[30px] gap-2 text-sm">
                  <IdentityMark variant="avatar" id={avatarSeed(p)} label={displayNameOf(p)} size={18} />
                  <span className="truncate">{displayNameOf(p)}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </FacetSub>
          ) : (
            <FacetSub label="Project" glyph={<span className="inline-block size-3.5 rounded-[4px] border border-ink-3" />}>
              {projects.map((p) => (
                <DropdownMenuCheckboxItem key={p.uid} checked={proj.includes(p.uid || "")} onSelect={(e) => e.preventDefault()} onCheckedChange={() => toggle("task_project_name", p.uid || "")} className="h-[30px] gap-2 text-sm">
                  <ProjectTile id={p.project_uuid} size={16} />
                  <span className="truncate">{p.project_name}</span>
                </DropdownMenuCheckboxItem>
              ))}
            </FacetSub>
          )}
          {projectId && sla.shows && (
            <FacetSub label="SLA" glyph={<Timer className="size-3.5 text-ink-3" />}>
              <SlaParts.View fallback={null} render={(m) => <m.SlaFacet chosen={inSla} onToggle={(id) => toggle("task_sla", id)} />} />
            </FacetSub>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {chips.map((c) => (
          <span key={c.id} className="[animation:work-pop-in_180ms_var(--ease-out)_both]">
            <Chip onRemove={() => setValues(c.id, [])} removeLabel={`Clear the ${c.facet.toLowerCase()} filter`} className="h-6 gap-1.5 text-ink-2">
              <span className="inline-flex items-center gap-1.5">
                {c.glyph}
                <span>
                  {c.facet} is <span className="text-foreground">{c.words}</span>
                </span>
              </span>
            </Chip>
          </span>
        ))}
        {projectId && fields.length > 0 && <TaskTableFieldFilter table={table} fields={fields} people={people} variant="ghost" />}
        {projectId && <CyclesButton projectId={projectId} activeCycleId={activeCycleId} onShow={showCycle} />}
        {extra}
        {chips.length >= 2 && (
          <Button variant="ghost" size="xs" onClick={clearAll} className="shrink-0">
            Clear
          </Button>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {searching ? (
          <span className="flex items-center [animation:work-pop-in_180ms_var(--ease-out)_both] [transform-origin:right_center]">
            <LazySearchInput
              ref={searchRef}
              autoFocus
              size="sm"
              className="h-7 w-[220px]"
              value={(state.globalFilter as string) || ""}
              onValueChange={(v) => table.setGlobalFilter(v)}
              onBlur={(e) => !e.target.value && setSearching(false)}
              onEscape={() => setSearching(false)}
              placeholder={t("filterTasksPlaceholder", { defaultValue: "Search tasks…" })}
              aria-label="Search tasks"
            />
          </span>
        ) : (
          <Button variant="ghost" size="icon-sm" aria-label="Search tasks" title="Search (/)" onClick={() => setSearching(true)} onPointerEnter={() => void warmSearchInput()} onFocus={() => void warmSearchInput()}>
            <Search className="size-3.5" />
          </Button>
        )}
        {toolbar.display !== undefined ? toolbar.display : <DisplayMenu {...toolbar} saving={saving} />}
        {canCreate && (
          <Button size="sm" className="ml-1 text-ui-sm" onClick={newTask} aria-label="New task">
            <Plus className="size-3.5" />
            <span className="@max-[32.5rem]:hidden">New task</span>
            <span className="kbd @max-[32.5rem]:hidden" aria-hidden="true">C</span>
          </Button>
        )}
      </div>
    </div>
  )
}

function FacetSub({ label, glyph, children }: { label: string; glyph: React.ReactNode; children: React.ReactNode }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="h-[30px] gap-2 text-sm">
        {/* The facet is named by its label; its glyph is for the eye. */}
        <span aria-hidden="true" className="inline-flex size-4 items-center justify-center">
          {glyph}
        </span>
        {label}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-60 overflow-y-auto p-1">{children}</DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** The work area's one segmented control (components/task/WorkTabs). */
export { WorkSegmented }

// Display's body (views, layout, grouping, ordering, completed, properties)
// is a chunk of its own, with the app's select: a list's first screen draws
// only the button (app/firstLoad.test.ts).
// The menu's body with the Work Commands' words it shows (Ctrl/⌘ + B, Alt + V), handed in from their one chunk.
const Display = lazyView(() => Promise.all([import("@/components/task/displayMenu"), loadWorkWords()]).then(([menu, words]) => ({ DisplayMenuBody: menu.DisplayMenuBody, words })))
// A saved view's star (components/task/viewActions in Display): components/task/viewStar (with
// lib/places/starring) is fetched from here, outside Display, so Display's chunk is the same for
// every list that opens it.
const starring = lazyChunk(() => import("@/components/task/viewStar"))
const ReleaseParts = lazyView(() => import("@/components/task/releaseFacet"))
const SlaParts = lazyView(() => import("@/components/task/slaFacet"))
/** Starts loading Display's body, as its button does on pointer or focus. */
export const warmDisplay = () => Display.warm()

/** Display (work.md W11): saved views, layout, grouping, ordering, completed, properties. */
function DisplayMenu<TData>({ saving = 0, ...display }: { projectId?: string; table: Table<TData>; /** Bumped by Alt + V: open, naming a view. */ saving?: number } & ListDisplay) {
  const [open, setOpen] = React.useState(false)
  const [naming, setNaming] = React.useState(false)
  // A saved view's Delete view asks through this (components/task/viewActions:
  // lent, as the star is). It opens the app's confirm through the UI slice this
  // file already holds, as hooks/useConfirm does: importing that hook here or
  // in Display re-cut the app's shared chunks (9 Dec 2026).
  const dispatch = useDispatch()
  const confirm = React.useCallback<Confirm>(
    (o) => void dispatch(openUI({ key: "confirmAlert", data: { ...o, confirmText: o.confirmText || "Confirm", destructive: o.destructive === true } })),
    [dispatch],
  )
  React.useEffect(() => {
    if (saving === 0) return
    setNaming(true)
    setOpen(true)
  }, [saving])
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (!o) setNaming(false)
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="text-ui-sm" onPointerEnter={() => void warmDisplay()} onFocus={() => void warmDisplay()}>
          <SlidersHorizontal className="size-3.5" />
          <span className="@max-[32.5rem]:sr-only">Display</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-3" data-display-menu="">
        <Display.View fallback={<p className="text-sm text-ink-2">Loading…</p>} render={(m) => <m.DisplayMenuBody {...display} starring={starring} confirm={confirm} startNaming={naming} words={m.words} />} />
      </PopoverContent>
    </Popover>
  )
}

