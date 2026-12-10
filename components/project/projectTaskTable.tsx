"use client"
import { useProjectStatuses } from "@/hooks/useProjectStatuses"
import { useProjectFields, usePeople } from "@/hooks/useProjectFields"
import { readableFields } from "@/components/task/hiddenField"
import { useCallback, useEffect, useMemo, useState } from "react"
import {
    type ColumnFiltersState,
    type SortingState,
    type VisibilityState,
    getCoreRowModel,
    useReactTable,
} from "@tanstack/react-table"

import { useSearchParams } from "next/navigation"
import { addressLater } from "@/lib/navigation/addressLater"
import { useTabInAddress } from "@/components/task/tabInAddress"

import { useDebounce } from "@/hooks/useDebounce"
import { WorkToolbar, type Layout } from "@/components/task/WorkToolbar"
import { KeyboardList } from "@/components/task/KeyboardList"
import { GroupedTaskList, PROJECT_PROPS, type RowProp } from "@/components/task/GroupedTaskList"
import { useListDisplay, keepsFinished } from "@/hooks/useListDisplay"
import { useListViews } from "@/hooks/useListViews"
import { usePost } from "@/hooks/usePost"
import { useTaskUpdate } from "@/hooks/useTaskUpdate"
import { useStableCallback } from "@/hooks/useStableCallback"
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints"
import dynamic from "next/dynamic"

const ProjectStatusesDialog = dynamic(() => import("@/components/project/ProjectStatusesDialog").then((m) => m.ProjectStatusesDialog), { loading: () => null })
import { whenOf, type TaskGroup } from "@/lib/tasks/grouping"
import { CUSTOMERS_SORT, isManualSort } from "@/lib/tasks/manualSort"
import { DemandContext, type DemandView } from "@/components/customers/demandSlot"
import { DemandRead } from "@/components/customers/demandRead"
import { DUE_WEEK, filtersFromAddress, filtersToAddress } from "@/lib/tasks/listAddress"
import { projectTaskListQuery } from "@/lib/tasks/listQuery"
import { WorkState } from "@/components/task/workFrame"
import { ErrorState } from "@/components/ui/error-state"
import { SERVER_FILTERS_HIDDEN, useProjectTaskColumn } from "@/hooks/useProjectTaskColumn"
import { useToast } from "@/hooks/use-toast"
import { apiErrorMessage } from "@/lib/utils/apiError"
import { useFetchOnlyOnce } from "@/hooks/useFetch"
import { TASK_PAGE, useTaskPages } from "@/components/task/useTaskPages"
import type { ProjectInfoRawInterface } from "@/types/project"
import type { TaskInfoInterface } from "@/types/task";
import { accessOf, canEditTask } from "@/lib/work/access";
import type { UserProfileInterface } from "@/types/user";
import { NoProjectTasks } from "@/components/project/noProjectTasks"
import { inReaderZone } from "@/lib/tasks/readerZone"

interface ProjectTaskTableProps {
    projectId: string
    /** The project's tab, so Display's layout switch can move to the board or timeline. */
    onLayout?: (layout: Layout) => void
}

const ALL_PROPS: RowProp[] = ["priority", "labels", "due", "assignee", "estimate", "badges"]
/** A member's, once the counts come: the Customers column, and its sort (linear-25). */
const MEMBER_PROPS: RowProp[] = [...ALL_PROPS, "customers"]
const DISPLAY_DEFAULTS = { grouping: "status" as const, props: PROJECT_PROPS, showCompleted: "all" as const }

const SORT_WORDS: Record<string, string> = { task_due_date: "due date", task_start_date: "start date", task_created_at: "date created", task_sla: "SLA", [CUSTOMERS_SORT]: "customers" }

/** A project task list's first page: the project's default saved view, when it has one (linear-30).
 * Typed here, not in types/project, which every layout reaches. */
type ProjectTaskPage = ProjectInfoRawInterface & { default_view?: string }

const projectTasksOf = (answer: ProjectTaskPage) => answer.data?.project_tasks

const safeJsonParse = <T,>(value: string | null, fallback: T): T => {
    if (!value) return fallback
    try {
        return JSON.parse(value)
    } catch {
        return fallback
    }
}

export const ProjectTaskTable = ({ projectId, onLayout }: ProjectTaskTableProps) => {
    const searchParams = useSearchParams()

    const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() =>
        safeJsonParse(searchParams.get("visibility"), {}),
    )
    // Status, assignee, overdue and due-this-week are words in the address
    // (?status=open), the rest JSON (lib/tasks/listAddress), so a header count
    // can filter the list and Back can take it off again.
    const { options: statusOpts } = useProjectStatuses(projectId)
    const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>(() => filtersFromAddress(searchParams, statusOpts) as ColumnFiltersState)
    const addressKey = ["status", "assignee", "overdue", "due", "filters"].map((k) => searchParams.get(k) ?? "").join("|")
    useEffect(() => {
        const next = filtersFromAddress(searchParams, statusOpts) as ColumnFiltersState
        setColumnFilters((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addressKey, statusOpts])
    const [sorting, setSorting] = useState<SortingState>(() => safeJsonParse(searchParams.get("sort"), []))
    const [globalFilter, setGlobalFilter] = useState(() => searchParams.get("search") || "")
    const { display, set: setDisplay, reset: resetDisplay } = useListDisplay(`project:${projectId}`, DISPLAY_DEFAULTS)

    const taskSearchString = useDebounce(globalFilter, 500)

    const listQuery = useMemo(() => ({ sort: sorting, filters: columnFilters, search: taskSearchString }), [sorting, columnFilters, taskSearchString])
    const apiQueryString = useMemo(() => projectTaskListQuery({ ...listQuery, pageSize: TASK_PAGE }).toString(), [listQuery])
    const exportCSV = useCallback(async () => (await import("@/lib/tasks/exportTaskList")).exportTaskList(projectId, listQuery), [projectId, listQuery])

    // No pages to turn (work.md W18): "Show more" at the foot reads the next.
    const pages = useTaskPages<ProjectTaskPage>(
        projectId,
        projectId && apiQueryString ? `${GetEndpointUrl.GetProjectTaskList}/${projectId}?${apiQueryString}` : "",
        projectTasksOf,
        inReaderZone(),
    )

    const toAddress = useTabInAddress()
    useEffect(() => addressLater(() => {
        const own = filtersToAddress(new URLSearchParams(), columnFilters, statusOpts)
        if (sorting.length > 0) own.set("sort", JSON.stringify(sorting))
        if (Object.keys(columnVisibility).length > 0) own.set("visibility", JSON.stringify(columnVisibility))
        if (globalFilter) own.set("search", globalFilter)
        toAddress(Object.fromEntries(["sort", "visibility", "search", "status", "assignee", "overdue", "due", "filters"].map((k) => [k, own.get(k)])))
    }, 300), [sorting, columnFilters, columnVisibility, globalFilter, statusOpts, toAddress])

    const { fields, isLoading: fieldsLoading, isError: fieldsFailed } = useProjectFields(projectId)
    const { nameOf } = usePeople(projectId, fields)
    const { columns } = useProjectTaskColumn(statusOpts, fields, nameOf)
    // A saved view or a link can name a field since deleted, or one the server
    // hides from this reader (V-698), which narrows nothing for them there: its
    // filter goes, from the list's reads and its CSV, rather than narrowing the
    // list to a field they can't see.
    useEffect(() => {
        if (fieldsLoading || fieldsFailed) return
        const live = new Set(readableFields(fields).map((f) => f.filter_id))
        setColumnFilters((prev) => {
            const next = prev.filter((f) => !f.id.startsWith("field_") || live.has(f.id))
            return next.length === prev.length ? prev : next
        })
    }, [fields, fieldsLoading, fieldsFailed])
    const table = useReactTable({
        data: pages.tasks,
        columns,
        state: {
            sorting,
            // The carriers only take their filters to the server.
            columnVisibility: { ...columnVisibility, ...SERVER_FILTERS_HIDDEN },
            columnFilters,
            globalFilter,
        },
        getRowId: (originalRow) => originalRow.task_uuid,
        onSortingChange: setSorting,
        onColumnFiltersChange: setColumnFilters,
        onColumnVisibilityChange: setColumnVisibility,
        onGlobalFilterChange: setGlobalFilter,
        getCoreRowModel: getCoreRowModel(),
    })

    // What the reader may do (Work Access); everyone can move through them.
    const self = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile).data?.data
    const project = pages.first?.data?.data
    const access = accessOf(project)
    const canEdit = useCallback((t: TaskInfoInterface) => canEditTask(t, self?.user_uuid, project), [self, project])
    // The first rows reach the list through the store, an effect after the
    // answer: until they do, the skeleton stays (not a frame of "No tasks yet").
    const firstLoad = pages.tasks.length === 0 && (pages.loading || (pages.first?.data?.data.project_tasks?.length ?? 0) > 0)
    const filtered = columnFilters.length > 0 || !!globalFilter
    const failed = !!pages.first?.isError && pages.tasks.length === 0
    const dueWeek = columnFilters.some((f) => f.id === DUE_WEEK)
    // How many customers asked for each loaded task, a page at a time, for a member (linear-25).
    const taskIds = useMemo(() => pages.tasks.map((t) => t.task_uuid), [pages.tasks])
    const [demand, setDemand] = useState<DemandView | null>(null)
    const byCustomers = sorting[0]?.id === CUSTOMERS_SORT ? sorting[0] : undefined
    const shown = useMemo(() => {
        let tasks = display.showCompleted === "all" ? pages.tasks : pages.tasks.filter((t) => keepsFinished(t, display.showCompleted))
        // Due this week has no server filter: it is the list's own.
        if (dueWeek) tasks = tasks.filter((t) => ["today", "week"].includes(whenOf(t)))
        // So is the Customers sort, over what has come.
        if (byCustomers && demand) tasks = demand.sort(tasks, byCustomers.desc)
        return tasks
    }, [pages.tasks, display.showCompleted, dueWeek, byCustomers, demand])
    const sortedBy: RowProp | undefined = sorting[0]?.id === "task_due_date" ? "due" : undefined

    const post = usePost()
    const { revalidateTaskKeys } = useTaskUpdate()
    const { toast } = useToast()
    const addInGroup = useCallback(
        async (group: TaskGroup, name: string) => {
            // Made in the group's status, in one request: a project whose new
            // tasks start elsewhere still lands it in the group it was added
            // in, and with no network it waits as one create (lib/offline).
            // In a group of a type it takes that type (lib/work/keysApi typeMade).
            const status = group.status?.value
            const made = await post.makeRequest<Record<string, unknown>, { task_uuid?: string }>({
                apiEndpoint: PostEndpointUrl.CreateTask,
                payload: { task_name: name, task_project_uuid: projectId, ...(status ? { task_status: status } : {}) },
            })
            const typeId = group.workType?.id
            // keysApi comes on use: it is no part of the list's first load (app/firstLoad).
            if (typeId) await import("@/lib/work/keysApi").then(({ typeMade }) => typeMade(made?.task_uuid, typeId)).catch((e) =>
                toast({ title: "Couldn't change the type", description: apiErrorMessage(e, "The task was made as a Task."), tone: "error" }),
            )
            revalidateTaskKeys(projectId)
        },
        [post, projectId, revalidateTaskKeys, toast],
    )
    const [managing, setManaging] = useState(false)
    // Saved views (linear-30): the list opens on its address's view, the
    // person's own last one here, or the project's default (its first page
    // names it); never over a shared link's own filters or sort.
    const applyView = useListViews({
        scope: `project:${projectId}`,
        table,
        setDisplay,
        layout: "list",
        onLayout,
        addressed: addressKey.replace(/\|/g, "") !== "" || searchParams.has("sort"),
        last: display.view,
        defaultView: pages.first?.data?.default_view,
    })

    // One function for the page's life: every row takes it (F-1 #1).
    const manageStatuses = useStableCallback(() => setManaging(true))
    const manual = isManualSort(sorting)
    const reorder = useMemo(
        () => ({ projectId, manual, sortedBy: SORT_WORDS[sorting[0]?.id], onManual: () => setSorting([]) }),
        [projectId, manual, sorting],
    )

    return (
        <KeyboardList tasks={pages.tasks} canEdit={canEdit} listProjectId={projectId} statusOptions={statusOpts}>
            {pages.readers}
            <WorkToolbar
                table={table}
                projectId={projectId}
                canCreate={access.create_tasks}
                grouping={display.grouping}
                onGrouping={(grouping) => setDisplay({ grouping })}
                subGrouping={display.subGrouping}
                onSubGrouping={(subGrouping) => setDisplay({ subGrouping })}
                onView={applyView}
                props={display.props}
                allProps={demand ? MEMBER_PROPS : ALL_PROPS}
                onProps={(props) => setDisplay({ props })}
                showCompleted={display.showCompleted}
                onShowCompleted={(showCompleted) => setDisplay({ showCompleted })}
                layout="list"
                onLayout={onLayout}
                onExport={exportCSV}
                onReset={() => {
                    resetDisplay()
                    table.resetColumnFilters()
                    table.setSorting([])
                    table.setGlobalFilter("")
                }}
            />
            {failed ? (
                <WorkState>
                    <ErrorState subject="this project's tasks" onRetry={() => void pages.first?.mutate()} />
                </WorkState>
            ) : (
                <DemandContext.Provider value={demand}>
                <DemandRead tasks={taskIds} onView={setDemand} />
                <GroupedTaskList
                    tasks={shown}
                    options={statusOpts}
                    grouping={display.grouping}
                    subGrouping={display.subGrouping}
                    collapseKey={display.view}
                    props={display.props}
                    canEdit={canEdit}
                    projectId={projectId}
                    loading={firstLoad}
                    // More pages to load: a group counts only what has come (PROJ-BUG-2).
                    partial={pages.toCome}
                    filtered={filtered}
                    sortedBy={sortedBy}
                    fields={fields}
                    nameOf={nameOf}
                    onClearFilters={() => {
                        table.resetColumnFilters()
                        table.setGlobalFilter("")
                    }}
                    onAdd={access.create_tasks ? addInGroup : undefined}
                    onManageStatuses={access.manage ? manageStatuses : undefined}
                    reorder={reorder}
                    empty={
                        <WorkState>
                            <NoProjectTasks projectId={projectId} canCreate={access.create_tasks} admin={!!self?.user_is_admin} />
                        </WorkState>
                    }
                />
                </DemandContext.Provider>
            )}
            {pages.more && !firstLoad && (
                <button
                    type="button"
                    onClick={pages.showMore}
                    className="flex h-9 w-full items-center pl-[66px] text-left text-ui-sm text-ink-3 hover:bg-hover hover:text-ink-2"
                >
                    {byCustomers && demand ? demand.more : "Show more tasks"}
                </button>
            )}
            {access.manage && managing && <ProjectStatusesDialog projectId={projectId} open={managing} onOpenChange={setManaging} />}
        </KeyboardList>
    )
}
