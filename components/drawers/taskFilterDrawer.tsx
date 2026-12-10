"use client"

import * as React from "react"
import { SavedTaskViewsPanel } from "@/components/task/savedTaskViews"
import { taskViewScope } from "@/lib/tasks/views"
import { insightsHref } from "@/lib/board/boardQuery"
import { InsightsButton } from "@/components/task/insightsLink"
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
import { taskPriorityOptions, taskStatusOptions } from "@/types/taskScale"
import { DATE_SORTS } from "@/lib/tasks/sortChoices"
import {useFetchOnlyOnce} from "@/hooks/useFetch";
import {UserProfileInterface} from "@/types/user";
import {GetEndpointUrl} from "@/services/endPoints";
import { ProjectTile } from "@/components/ui/graphics/ProjectTile";
import {updateMyTaskSortingAndFiltering, type filterInterface, type sortInterface} from "@/store/slice/taskFilterSlice";
import {useDispatch, useSelector} from "react-redux";
import type { RootState } from "@/store/store"

// Define sort field enum
const sortFieldEnum = z.enum(["task_start_date", "task_due_date", "task_created_date"])

// Define the schema using Zod
const filterSchema = z.object({
    sort: z.object({
        id: sortFieldEnum,
        desc: z.boolean(),
    }),
    priority: z.array(z.string()).optional(),
    status: z.array(z.string()).optional(),
    project: z.array(z.string()).optional(),
})

type FilterFormValues = z.infer<typeof filterSchema>

interface DocOptionsDrawerProps {
    drawerOpenState: boolean
    setOpenState: (state: boolean) => void
}

export function TaskFilterDrawer({ drawerOpenState, setOpenState }: DocOptionsDrawerProps) {
    const [activeTab, setActiveTab] = React.useState("sort")
    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)
    const dispatch = useDispatch()
    const taskFiltersAndSorts = useSelector((state: RootState) => state.taskFilter.myTaskSortingAndFilter)

    React.useEffect(() => {
        if (drawerOpenState) {
            const filters = taskFiltersAndSorts?.filters || []
            const priority = filters.find((f: any) => f.id === "task_priority")?.value || []
            const status = filters.find((f: any) => f.id === "task_status")?.value || []
            const project = filters.find((f: any) => f.id === "task_project_name")?.value || []
            
            const sortArr = taskFiltersAndSorts?.sort || []
            const sort = sortArr.length > 0 ? sortArr[0] : { id: "task_start_date", desc: false }

            reset({
                sort: sort as FilterFormValues["sort"],
                priority,
                status,
                project,
            })
        }
    }, [drawerOpenState, taskFiltersAndSorts])

    const {
        handleSubmit,
        formState: { errors, isDirty },
        watch,
        setValue,
        reset,
    } = useForm<FilterFormValues>({
        resolver: zodResolver(filterSchema),
        defaultValues: {
            sort: { id: "task_start_date", desc: false },
            priority: [],
            status: [],
            project: [],
        },
    })

    const filterCategories = [
        { id: "views", label: "Views" },
        { id: "sort", label: "Sort" },
        { id: "priority", label: "Priority" },
        { id: "status", label: "Status" },
        { id: "project", label: "Project" },
    ]

    const sortOptions = DATE_SORTS



    const onSubmit = (data: FilterFormValues) => {
        // Transform filters into the desired array format
        const filters = [
            ...(data.priority?.length ? [{ id: "task_priority", value: data.priority }] : []),
            ...(data.status?.length ? [{ id: "task_status", value: data.status }] : []),
            ...(data.project?.length ? [{ id: "task_project_name", value: data.project }] : []),
        ]

        dispatch(updateMyTaskSortingAndFiltering({ filters, sort: Array(data.sort)}))

        setOpenState(false)
    }

    // The sheet's onOpenChange: only a close closes it (any call did, whatever it said).
    const closeDrawer = (open: boolean) => {
        if (!open) setOpenState(false)
    }

    const handleClear = () => {
        reset({
            sort: { id: "task_start_date", desc: false },
            priority: [],
            status: [],
            project: [],
        })
        dispatch(updateMyTaskSortingAndFiltering({ filters: [], sort: [] }))
        setOpenState(false)
    }

    const renderTabContent = () => {
        if (activeTab === "views") {
            return (
                <SavedTaskViewsPanel
                    scope={taskViewScope()}
                    withColumns={false}
                    current={{ filters: taskFiltersAndSorts?.filters ?? [], sort: taskFiltersAndSorts?.sort ?? [] }}
                    unapplied={isDirty}
                    apply={(v) => {
                        dispatch(updateMyTaskSortingAndFiltering({ filters: v.filters as filterInterface[], sort: v.sort as sortInterface[] }))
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

        const fieldName = activeTab as "priority" | "status" | "project"

        if (activeTab === "project") {
            return (
                <div className="space-y-4">
                    {selfProfile.data?.data.user_projects?.map((option) => {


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
                                <ProjectTile id={option.project_uuid} />
                                {option.project_name}
                            </Label>
                        </div>)
                    })}
                </div>)
        }


        const optionsMap = {
            priority: taskPriorityOptions,
            status: taskStatusOptions,
        }

        const currentOptions = optionsMap[activeTab as keyof typeof optionsMap] || []

        return (
            <div className="space-y-4">
                {currentOptions.map((option) => (
                    <div key={option.id} className="flex items-center space-x-3">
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
                    </div>
                ))}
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
                        {/* Insights (L32): My tasks' report, the reader's own work, narrowed to these filters. */}
                        <span className="-mr-2 shrink-0">
                            <InsightsButton href={insightsHref(undefined, taskFiltersAndSorts?.filters ?? [], "", "")} onClick={() => setOpenState(false)} />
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