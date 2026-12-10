"use client"

import { displayNameOf } from "@/lib/personName"
import * as React from "react"
import { SavedTaskViewsPanel } from "@/components/task/savedTaskViews"
import { ExportCSVButton } from "@/components/task/ExportCSVButton"
import { insightsHref } from "@/lib/board/boardQuery"
import { InsightsButton } from "@/components/task/insightsLink"
import { taskViewScope } from "@/lib/tasks/views"
import { useProjectCycles } from "@/hooks/useProjectCycles"
import { cn } from "@/lib/utils/helpers/cn"
import { cycleDates, cycleFilter, cycleLabel } from "@/lib/tasks/cycles"
import { useForm } from "react-hook-form"
import { z } from "zod"
import { zodResolver } from "@hookform/resolvers/zod"

import {
    Drawer,
    DrawerContent,
    DrawerDescription,
    DrawerFooter,
    DrawerHeader,
    DrawerTitle,
} from "@/components/ui/drawer"
import { Button } from "@/components/ui/button"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { taskPriorityOptions } from "@/types/taskScale"
import { DATE_SORTS } from "@/lib/tasks/sortChoices"
import { useProjectStatuses } from "@/hooks/useProjectStatuses"
import { useProjectTypes } from "@/hooks/useProjectTypes"
import { useReleaseList } from "@/components/task/releaseFacet"
import axiosInstance from "@/lib/axiosInstance"
import { TASK_RELEASE, releaseFilterOptions } from "@/lib/work/releaseFilter"
import { useSlaView } from "@/hooks/useSlaView"
import { SLA_CHOICES, SLA_SORT, TASK_SLA } from "@/lib/work/slaFilter"
import {useFetch} from "@/hooks/useFetch";
import {ProjectInfoRawInterface} from "@/types/project";
import { ProjectsGet } from "@/services/endpoints/projects";
import {useDispatch, useSelector} from "react-redux";
import {updateProjectSortingAndFiltering, type filterInterface, type sortInterface} from "@/store/slice/taskFilterSlice";
import {DesktopNavigationChatAvatar} from "@/components/navigationBar/desktop/desktopNavigationChatAvatar";
import {useEffect} from "react";
import type { RootState } from "@/store/store"

// Define sort field enum. task_rank is Manual: the project's one order, the
// board's too (L-1), which the list keeps as no sort at all.
const sortFieldEnum = z.enum(["task_rank", "task_start_date", "task_due_date", "task_created_date", "task_sla"])
const MANUAL = { id: "task_rank" as const, desc: false }
/** The filters this sheet picks (its facets and the cycle); any other applied filter is left as it is. */
const PICKED_HERE = new Set(["task_priority", "task_status", "task_assignee_name", "task_work_type", TASK_RELEASE, TASK_SLA, "task_cycle"])

// Define the schema using Zod
const filterSchema = z.object({
    sort: z.object({
        id: sortFieldEnum,
        desc: z.boolean(),
    }),
    priority: z.array(z.string()).optional(),
    status: z.array(z.string()).optional(),
    assignee: z.array(z.string()).optional(),
    type: z.array(z.string()).optional(),
    release: z.array(z.string()).optional(),
    sla: z.array(z.string()).optional(),
})

type FilterFormValues = z.infer<typeof filterSchema>

interface ProjectTaskFilterDrawerProps {
    drawerOpenState: boolean
    setOpenState: (state: boolean) => void
    projectId: string

}

export function ProjectTaskFilterDrawer({ drawerOpenState, setOpenState, projectId }: ProjectTaskFilterDrawerProps) {
    const [activeTab, setActiveTab] = React.useState("sort")
    const projectInfo = useFetch<ProjectInfoRawInterface>(projectId ? ProjectsGet.GetProjectMemberInfo + '/' + projectId : '')
    const { options: statusOpts } = useProjectStatuses(projectId)
    // The project's types (linear-03), read while the drawer is open.
    const { types } = useProjectTypes(projectId, drawerOpenState)
    const { cycles } = useProjectCycles(drawerOpenState ? projectId : undefined)
    // Its releases (jira-04), read while the drawer is open; "none" is No release.
    const { releases } = useReleaseList(projectId, axiosInstance, drawerOpenState)
    // Its SLAs (linear-24), offered only to a reader of their state with them on: a guest's GET /sla is a 403 (V-1011).
    const sla = useSlaView(projectId, drawerOpenState)
    const noSla = <T extends { id: string }>(xs: T[]) => (sla.shows ? xs : xs.filter((x) => x.id !== TASK_SLA))
    const dispatch = useDispatch()
    const taskFiltersAndSorts = useSelector((state: RootState) => state.taskFilter.projectsSortingAndFilter[projectId])
    // The list as its applied sort and filters show it, as a CSV file (the
    // code loads when asked). A search is the list's own and isn't here.
    const exportCSV = React.useCallback(
        async () => (await import("@/lib/tasks/exportTaskList")).exportTaskList(projectId, { sort: taskFiltersAndSorts?.sort, filters: taskFiltersAndSorts?.filters }),
        [projectId, taskFiltersAndSorts],
    )

    useEffect(() => {
        if (drawerOpenState) {
            const filters = taskFiltersAndSorts?.filters || []
            // A facet's chosen values, as the list's filters keep them.
            const valuesOf = (id: string) => (filters.find((f) => f.id === id)?.value as string[] | undefined) ?? []
            const priority = valuesOf("task_priority")
            const status = valuesOf("task_status")
            const assignee = valuesOf("task_assignee_name")
            const type = valuesOf("task_work_type")
            const release = valuesOf(TASK_RELEASE)
            const slaChosen = valuesOf(TASK_SLA)
            
            const sortArr = taskFiltersAndSorts?.sort || []
            const sort = sortArr.length > 0 ? sortArr[0] : MANUAL

            reset({
                sort: sort as FilterFormValues["sort"],
                priority,
                status,
                assignee,
                type,
                release,
                sla: slaChosen,
            })
        }
    }, [drawerOpenState, taskFiltersAndSorts])

    const {
        handleSubmit,
        formState: { errors, isDirty },
        watch,
        getValues,
        setValue,
        reset,
    } = useForm<FilterFormValues>({
        resolver: zodResolver(filterSchema),
        defaultValues: {
            sort: MANUAL,
            priority: [],
            status: [],
            type: [],
            release: [],
            sla: [],
        },
    })

    useEffect(()=>{
        setActiveTab("sort")
    },[projectId])

    const filterCategories = [
        { id: "views", label: "Views" },
        { id: "cycle", label: "Cycle" },
        { id: "sort", label: "Sort" },
        { id: "priority", label: "Priority" },
        { id: "type", label: "Type" },
        { id: "release", label: "Release" },
        ...(sla.shows ? [{ id: "sla", label: "SLA" }] : []),
        { id: "status", label: "Status" },
        { id: "assignee", label: "Assignee" },
    ]

    // As the computer's Display menu has it: the order tasks are dragged into, then the dates.
    const sortOptions = [{ ...MANUAL, label: "Manual" }, ...DATE_SORTS, ...(sla.shows ? [SLA_SORT] : [])]



    // The list's sort and filters from the sheet's picks, with a cycle: Apply's
    // (the cycle applied), and a Cycle pick's, which took the applied filters
    // and dropped the ones ticked and not yet applied (UX review A19). A filter
    // the sheet doesn't offer (a view's from a computer) stays as applied.
    const listFrom = (data: FilterFormValues, cycle: string | undefined) => {
        const applied = taskFiltersAndSorts?.filters ?? []
        const filters = [
            ...applied.filter((f) => !PICKED_HERE.has(f.id)),
            ...(data.priority?.length ? [{ id: "task_priority", value: data.priority }] : []),
            ...(data.status?.length ? [{ id: "task_status", value: data.status }] : []),
            ...(data.assignee?.length ? [{ id: "task_assignee_name", value: data.assignee }] : []),
            ...(data.type?.length ? [{ id: "task_work_type", value: data.type }] : []),
            ...(data.release?.length ? [{ id: TASK_RELEASE, value: data.release }] : []),
            ...(sla.shows && data.sla?.length ? [{ id: TASK_SLA, value: data.sla }] : []),
            ...(cycle ? [cycleFilter(cycle) as filterInterface] : []),
        ]
        // Manual is no sort: the list asks for the project's order (lib/tasks/manualSort).
        const sort = data.sort.id === MANUAL.id || (data.sort.id === TASK_SLA && !sla.shows) ? [] : [data.sort as sortInterface]
        return { projectId, filters, sort }
    }
    const appliedCycle = (taskFiltersAndSorts?.filters ?? []).find((f) => f.id === "task_cycle")?.value?.[0] as string | undefined

    const onSubmit = (data: FilterFormValues) => {
        dispatch(updateProjectSortingAndFiltering(listFrom(data, appliedCycle)))
        setOpenState(false)
    }

    // The sheet's onOpenChange: only a close closes it (any call did, whatever it said).
    const closeDrawer = (open: boolean) => {
        if (!open) setOpenState(false)
    }

    const handleClear = () => {
        reset({
            sort: MANUAL,
            priority: [],
            status: [],
            assignee: [],
            type: [],
            release: [],
            sla: [],
        })
        dispatch(updateProjectSortingAndFiltering({ projectId, filters: [], sort: [] }))
        setOpenState(false)
    }

    const renderTabContent = () => {
        if (activeTab === "cycle") {
            const current = appliedCycle
            const pick = (id: string | null) => {
                dispatch(updateProjectSortingAndFiltering(listFrom(getValues(), id ?? undefined)))
                setOpenState(false)
            }
            return (
                <div className="grid gap-1">
                    <button type="button" onClick={() => pick(null)} className={cn("rounded-md px-3 py-2.5 text-left text-sm", !current && "bg-secondary")}>
                        All tasks
                    </button>
                    {cycles.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">This project has no cycles yet.</p>}
                    {[...cycles].sort((a, b) => b.number - a.number).map((c) => (
                        <button key={c.id} type="button" onClick={() => pick(c.id)} className={cn("rounded-md px-3 py-2.5 text-left text-sm", current === c.id && "bg-secondary")}>
                            <span className="block font-medium">{cycleLabel(c)}</span>
                            <span className="block text-xs text-muted-foreground">{cycleDates(c)} · {c.progress?.done ?? 0} of {c.progress?.total ?? 0} done</span>
                        </button>
                    ))}
                </div>
            )
        }
        if (activeTab === "views") {
            return (
                <SavedTaskViewsPanel
                    scope={taskViewScope(projectId)}
                    withColumns={false}
                    current={{ filters: taskFiltersAndSorts?.filters ?? [], sort: taskFiltersAndSorts?.sort ?? [] }}
                    unapplied={isDirty}
                    apply={(v) => {
                        dispatch(updateProjectSortingAndFiltering({ projectId, filters: noSla(v.filters as filterInterface[]), sort: noSla(v.sort as sortInterface[]) }))
                        setOpenState(false)
                    }}
                />
            )
        }
        if (activeTab === "sort") {
            // Helper to stringify the sort object for RadioGroup value
            const currentSortValue = JSON.stringify(watch("sort"))

            return (
                <RadioGroup
                    value={currentSortValue}
                    onValueChange={(value) => {
                            const parsedSort = JSON.parse(value)
                            setValue("sort", parsedSort as FilterFormValues["sort"], { shouldDirty: true })

                    }}
                    className="space-y-4"
                >
                    {sortOptions.map((option) => {
                        const optionValue = JSON.stringify({ id: option.id, desc: option.desc })
                        return (
                            <div key={optionValue} className="flex items-center space-x-3">
                                <RadioGroupItem
                                    value={optionValue}
                                    id={optionValue}
                                    className="border-gray-600"
                                />
                                <Label className="font-normal" htmlFor={optionValue}>
                                    {option.label}
                                </Label>
                            </div>
                        )
                    })}
                </RadioGroup>
            )
        }

        const fieldName = activeTab as "priority" | "status" | "assignee" | "type" | "release" | "sla"

        if (activeTab === "assignee") {
            return (
                <div className="space-y-4">
                    {projectInfo.data?.data.project_members.map((option) => {


                        return (<div key={option.uid} className="flex items-center space-x-3">
                            <Checkbox
                                id={`${activeTab}-${option.uid}`}
                                checked={watch(fieldName)?.includes(option.uid || "")}
                                onCheckedChange={(checked) => {
                                    const currentValues = watch(fieldName) || []
                                    const newValues = checked
                                        ? [...currentValues, option.uid || ""]
                                        : currentValues.filter((val) => val !== (option.uid || ""))
                                    setValue(fieldName, newValues, { shouldDirty: true })
                                }}
                                value={option.uid}
                                className="h-5 w-5 border-gray-600"
                            />
                            <Label className="font-normal flex gap-x-1 justify-center items-center" htmlFor={`${activeTab}-${option.uid}`}>
                                <DesktopNavigationChatAvatar userInfo={option}/>
                                {displayNameOf(option)}
                            </Label>
                        </div>)
                    })}
                </div>)
        }


        const optionsMap = {
            priority: taskPriorityOptions,
            // The project's own statuses too, beside the built-in ones.
            status: statusOpts.map((o) => ({ id: o.value, label: o.label })),
            type: types.map((t) => ({ id: t.id, label: t.name })),
            release: releaseFilterOptions(releases),
            sla: SLA_CHOICES.map((c) => ({ id: c.key, label: c.label })),
        }

        const currentOptions = optionsMap[activeTab as keyof typeof optionsMap] || []

        return (
            <div className="space-y-4">
                {currentOptions.map((option) => {

                    return (<div key={option.id} className="flex items-center space-x-3">
                        <Checkbox
                            id={`${activeTab}-${option.id}`}
                            checked={watch(fieldName)?.includes(option.id)}
                            onCheckedChange={(checked) => {
                                const currentValues = watch(fieldName) || []
                                const newValues = checked
                                    ? [...currentValues, option.id]
                                    : currentValues.filter((val) => val !== option.id)
                                setValue(fieldName, newValues, { shouldDirty: true })
                            }}
                            value={option.id}
                            className="h-5 w-5 border-gray-600"
                        />
                        <Label className="font-normal" htmlFor={`${activeTab}-${option.id}`}>
                            {option.label}
                        </Label>
                    </div>)
                })}
            </div>
        )
    }

    return (
        <Drawer detent="large" onOpenChange={closeDrawer} open={drawerOpenState}>
            <DrawerContent>
                {/* The large sheet, filled: the title and Clear/Apply stay put and
                    the tab's options scroll between them. A fixed 40vh grid left
                    a third of the sheet empty under the buttons, and on a short
                    phone its tabs ran down over them. */}
                <form onSubmit={handleSubmit(onSubmit)} className="flex min-h-0 w-full flex-1 flex-col">
                    <DrawerHeader className="flex shrink-0 flex-row items-start justify-between gap-2 text-left">
                        <div className="min-w-0">
                            <DrawerTitle>Sort and filter</DrawerTitle>
                            <DrawerDescription></DrawerDescription>
                        </div>
                        <span className="-mr-2 flex shrink-0 items-center">
                            {/* Insights (B9-b1): the project's report, narrowed to the filters this list reads by. */}
                            <InsightsButton href={insightsHref(projectId, taskFiltersAndSorts?.filters ?? [], "", "")} onClick={() => setOpenState(false)} />
                            <ExportCSVButton onExport={exportCSV} />
                        </span>
                    </DrawerHeader>
                    <div className="flex min-h-0 flex-1 flex-col">
                        <div className="grid min-h-0 flex-1 grid-cols-9 grid-rows-[minmax(0,1fr)] border-t border-b">
                            {/* Vertical Tabs */}
                            <div className="border-r col-span-3 min-h-0 overflow-y-auto overscroll-contain">
                                {filterCategories.map((category) => (
                                    <div
                                        key={category.id}
                                        className={`p-4 border-b flex justify-between items-center cursor-pointer ${
                                            activeTab === category.id ? "bg-secondary" : ""
                                        }`}
                                        onClick={() => setActiveTab(category.id)}
                                    >
                                        <span>{category.label}</span>
                                    </div>
                                ))}
                            </div>

                            {/* Tab Content */}
                            <div className="p-6 col-span-6 min-h-0 overflow-y-auto overscroll-contain">
                                {renderTabContent()}
                                {errors[activeTab as keyof FilterFormValues] && (
                                    <p className="text-danger-ink text-sm mt-2">
                                        {errors[activeTab as keyof FilterFormValues]?.message}
                                    </p>
                                )}
                            </div>
                        </div>
                        <DrawerFooter className="flex shrink-0 flex-row space-x-2 w-full">
                            <Button type="button" variant="outline" className="flex-1" onClick={handleClear}>Clear filters</Button>
                            <Button type="submit" className="flex-1">Apply</Button>
                        </DrawerFooter>
                    </div>
                </form>
            </DrawerContent>
        </Drawer>
    )
}