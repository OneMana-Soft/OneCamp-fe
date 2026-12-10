"use client"

import { displayNameOf, personKeywords } from "@/lib/personName"
import * as React from "react"
import { Plus, Trash2 } from "@/lib/icons"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { TaskStatusCell } from "@/components/task/taskStatusCell"
import { OptionList, PriorityList } from "@/components/task/OptionList"
import { DesktopNavigationChatAvatar } from "@/components/navigationBar/desktop/desktopNavigationChatAvatar"
import { projectTagsKey, useProjectTags, type ProjectTag } from "@/hooks/useProjectTags"
import { cn } from "@/lib/utils/helpers/cn"
import { toast } from "@/hooks/use-toast"
import { useFetch } from "@/hooks/useFetch"
import { useSWRConfig } from "swr"
import { useSelectedIds } from "@/hooks/useListSelection"
import { useProjectStatuses } from "@/hooks/useProjectStatuses"
import { useBulkTaskUpdate, type BulkResult } from "@/hooks/useBulkTaskUpdate"
import { useDeleteTasks } from "@/hooks/useDeleteTasks"
import { canDeleteTask } from "@/lib/work/canDelete"
import { DatePanel, quickDays } from "@/components/ui/date-field-panels"
import { shortDate } from "@/lib/utils/date/shortDate"
import { ProjectsGet } from "@/services/endpoints/projects"
import { GetEndpointUrl } from "@/services/endPoints"
import { readOnlyWords } from "@/lib/work/readOnlyWords"
import { MAX_TAG_LENGTH, tagTone } from "@/lib/tags"
import { notDone, selectionTags, tagState, tasksCount, whyNotDone, type BulkChange } from "@/lib/bulkTasks"
import { BULK_PRIORITIES, prioritySaid } from "@/lib/tasks/bulkPriority"
import type { CycleChoice } from "@/lib/work/backlog"
import { useProjectMilestones } from "@/hooks/useProjectMilestones"
import { ErrorState } from "@/components/ui/error-state"
import { SkeletonRows } from "@/components/ui/skeletonRows"
import { milestoneChoiceLabel, milestonesPath, targetWords, type Milestone, type MilestonesAnswer } from "@/lib/work/milestones"
import { readInto } from "@/lib/http/readInto"
import { offerPaletteEntries } from "@/lib/ui/paletteEntries"
import { openPalette } from "@/lib/ui/palette"
import type * as WorkWords from "@/lib/work/workWords"
import type { WorkCommandId } from "@/lib/work/workKeys"
import { taskPageUrl } from "@/lib/work/taskLinks"
import { reminderChoices } from "@/lib/utils/later"
import { useLaterActions } from "@/hooks/useLater"
import { useTaskUpdate } from "@/hooks/useTaskUpdate"
import { useStore } from "react-redux"
import type { RootState } from "@/store/store"
import { runWhenQuiet } from "@/lib/ui/whenQuiet"
import type { SelectionForPalette } from "@/lib/work/taskPaletteEntries"
import type { ListField } from "@/lib/listKeys"
import type { SelectionStore } from "@/lib/listSelection"
import type { StatusOption } from "@/lib/taskStatus"
import type { ProjectInfoRawInterface } from "@/types/project"
import type { TaskInfoInterface } from "@/types/task"
import type { UserProfileDataInterface, UserProfileInterface } from "@/types/user"

/** The bar's fields, in its order; each one's word and key are its Work Command's (lib/work/workWords, lib/work/workKeys). */
const FIELDS: readonly ListField[] = ["status", "assignee", "tags", "priority", "due", "cycle", "milestone"]

const kbd = "kbd"

/** The palette's actions for a task or a selection: a chunk of their own, the task panel's too (linear-28). */
const loadTaskActions = () => import("@/lib/work/taskPaletteEntries")

/** The selection's relations and copies: one chunk for every list's bar (components/task/bulkRelate). */
const loadRelate = () => import("@/components/task/bulkRelate")

/** Where a project's people are read: the Assignee list's key, and the palette's. */
const membersKey = (projectId: string) => `${ProjectsGet.GetProjectMemberInfo}/${projectId}`

/**
 * The selection's toolbar: how many are selected and what to change about
 * them, the pickers S, A, T and P open from the keyboard (and Shift+C, the
 * cycles of a project's backlog; Shift+M, a project's milestones). Changes only the tasks this person may
 * change (a project's admins), and says so for the rest. While tasks are
 * selected, the palette (⌘K) offers the same fields, first, and a pick there
 * is this bar's own change (linear-28: Linear's ⌘K acts on the selection).
 */
export function BulkTaskBar({
  store,
  tasks,
  canEdit,
  listProjectId,
  statusOptions,
  cycles,
  picker,
  onPicker,
  command = null,
  onCommand,
  placement,
  words: workWords,
}: {
  store: SelectionStore
  tasks: TaskInfoInterface[]
  canEdit: (task: TaskInfoInterface) => boolean
  /** The list's project, when the list is one project's. */
  listProjectId?: string
  /** That project's statuses, built-in and its own. */
  statusOptions?: StatusOption[]
  /** The project's open cycles, on its backlog: the selection moves into one, or back to the backlog. */
  cycles?: CycleChoice[]
  picker: ListField | null
  onPicker: (field: ListField | null) => void
  /** A Work Command a key asked for (useListKeyboard): run here for the selection, then handed back (null). */
  command?: WorkCommandId | null
  onCommand?: (id: WorkCommandId | null) => void
  /** Under a table that scrolls with the page, or over a board that fills it. */
  placement: "sticky" | "overlay"
  /** The Work Commands' words (lib/work/workWords), handed in with the bar from their one chunk (components/task/KeyboardList). */
  words: typeof WorkWords
}) {
  const selectedIds = useSelectedIds(store)
  const selected = React.useMemo(() => tasks.filter((t) => selectedIds.has(t.task_uuid)), [tasks, selectedIds])
  const editable = React.useMemo(() => selected.filter(canEdit), [selected, canEdit])
  const projects = React.useMemo(() => new Set(editable.map((t) => t.task_project?.project_uuid || listProjectId || "")), [editable, listProjectId])
  // People and statuses belong to a project: they are offered when the tasks share one.
  const project = listProjectId || (projects.size === 1 ? [...projects][0] : undefined) || undefined
  const own = useProjectStatuses(listProjectId ? undefined : project)
  const options = statusOptions ?? own.options
  const bulk = useBulkTaskUpdate(listProjectId)
  const deleteTasks = useDeleteTasks(listProjectId)
  const { mutate: rowsCache, cache } = useSWRConfig()
  // Why the rest can't change, by each project's rule (PROJECTS-23); a
  // project's list reads its project's from the page's own read.
  const listProject = listProjectId ? (cache.get(`${GetEndpointUrl.GetProjectInfo}/${listProjectId}`)?.data as ProjectInfoRawInterface | undefined)?.data : undefined
  const words = readOnlyWords(selected.filter((t) => !canEdit(t)), editable.length, listProject)
  const { line, why } = words ?? {}
  // Delete is offered for, and runs on, only the tasks the reader may delete,
  // by one task's rule (lib/work/canDelete: the panel's and the phone menu's),
  // never by the edit rule: a member who changes the tasks assigned to them
  // deleted others' tasks. Who they are is the app's own read of them.
  const me = (cache.get(GetEndpointUrl.SelfProfile)?.data as UserProfileInterface | undefined)?.data?.user_uuid
  const canDelete = React.useCallback((t: TaskInfoInterface) => canDeleteTask(t, me, listProject), [me, listProject])
  const deletable = React.useMemo(() => selected.filter(canDelete), [selected, canDelete])

  // A key can ask for a picker the bar can't offer: nothing here this person
  // may change, or people to assign across several projects. Say so, rather
  // than open an empty box (or one that springs open later).
  const blocked = picker !== null && (editable.length === 0 || (picker === "assignee" && !project))
  React.useEffect(() => {
    if (!blocked) return
    onPicker(null)
    toast(editable.length === 0 && line ? { title: line, description: why } : { title: "Pick tasks from one project to assign them" })
  }, [blocked, editable.length, onPicker, line, why])

  // Each field's change, the pickers' below and the palette's: the request for
  // the tasks this person may change, then what it did, said once.
  const changesFor = (targets: TaskInfoInterface[]) => {
    const n = targets.length
    const run = async (change: BulkChange, done: string) => {
      onPicker(null)
      const r = await bulk(targets, change)
      report(r, done)
    }
    return {
      status: (value: string) => run({ field: "status", value, options }, `${moved(n)} to ${options.find((o) => o.value === value)?.label ?? value}`),
      priority: (value: string) => run({ field: "priority", value }, prioritySaid(n, value)),
      assignee: (user: UserProfileDataInterface | null) =>
        run({ field: "assignee", user }, user ? `Assigned ${tasksCount(n)} to ${displayNameOf(user)}` : `Unassigned ${tasksCount(n)}`),
      /** An ISO time, or "" to take the due date off. */
      due: (value: string) => run({ field: "due", value }, value ? `Set ${tasksCount(n)} due ${shortDate(new Date(value))}` : `Took the due date off ${tasksCount(n)}`),
      cycle: (value: string) => run({ field: "cycle", value }, `${moved(n)} to ${cycles?.find((c) => c.id === value)?.label ?? "the backlog"}`),
      milestone: (value: string, name: string) =>
        run({ field: "milestone", value }, value ? `Put ${tasksCount(n)} in ${name}` : `Took ${tasksCount(n)} out of their milestone`),
      tag: (tag: string, add: boolean) => run({ field: "tags", tag, add }, add ? `Tagged ${tasksCount(n)} “${tag}”` : `Took “${tag}” off ${tasksCount(n)}`),
    }
  }
  const change = changesFor(editable)
  // The fields this list offers: the buttons below, and the palette's actions.
  const fields = FIELDS.filter((field) => (field !== "cycle" || cycles) && (field !== "milestone" || !!listProjectId)).map((field) => {
    const c = workWords.workCommand(field)
    return { field, label: c.short ?? c.label, key: workWords.keyHint(c) }
  })

  // The palette acts on the selection (linear-28 H1b). What it lists is made
  // from this render's handlers as it opens, reading what a page needs (the
  // people, the tags, the milestones) through the keys the pickers below read.
  const paletteFor = React.useRef<((targets: TaskInfoInterface[], seen: TaskInfoInterface[]) => SelectionForPalette<UserProfileDataInterface>) | null>(null)
  // A relation's change refreshes the project's lists, as the task panel's does (hooks/useTaskDependencies).
  const { revalidateTaskKeys } = useTaskUpdate()
  // Later's calls are useLater's (its service has that one importer), and its save refreshes the person's lists.
  const later = useLaterActions()
  const app = useStore<RootState>()
  React.useEffect(() => {
    paletteFor.current = (targets, seen) => {
      let read: Milestone[] = []
      const to = changesFor(targets)
      const people = async () => (project ? ((await readInto<ProjectInfoRawInterface>(rowsCache, membersKey(project))).data?.project_members ?? []) : [])
      const ids = new Set(targets.map((t) => t.task_uuid))
      // A relation joins tasks of one project: the list's others of it.
      const relatable = project && targets.length > 0 ? () => tasks.filter((t) => !ids.has(t.task_uuid) && (t.task_project?.project_uuid || listProjectId) === project).map((t) => ({ value: t.task_uuid, label: t.task_name })) : undefined
      const relateAll = async (other: string, blocking: boolean) => {
        const { relateTasks } = await loadRelate()
        // Each relation saves on its own; the project's lists are read again once, when all have answered.
        const relate = (task: string, blocker: string) => relateTasks(project ?? "", () => {}, task, blocker)
        const done = await Promise.all(targets.map((t) => (blocking ? relate(other, t.task_uuid) : relate(t.task_uuid, other))))
        revalidateTaskKeys(project ?? "")
        const name = tasks.find((t) => t.task_uuid === other)?.task_name ?? "the task"
        // A relation that fails says so in its own toast; this one counts only those that saved.
        const saved = done.filter(Boolean).length
        if (saved > 0) toast({ title: blocking ? `${tasksCount(saved)} now blocking “${name}”` : `${tasksCount(saved)} now blocked by “${name}”` })
      }
      return {
        words: workWords.PALETTE_WORDS,
        // Assigning asks for the tasks of one project, as the A button does.
        fields: targets.length === 0 ? [] : fields.filter(({ field }) => field !== "assignee" || !!project).map(({ field }) => field),
        statusOptions: options,
        onStatus: (value) => void to.status(value),
        priorityOptions: BULK_PRIORITIES,
        onPriority: (value) => void to.priority(value),
        people,
        nameOf: displayNameOf,
        onAssignee: (who) => void to.assignee(who ?? null),
        tags: async () =>
          selectionTags(targets, project ? ((await readInto<{ data?: ProjectTag[] | null }>(rowsCache, projectTagsKey(project))).data ?? []) : []),
        onTag: (tag) => void to.tag(tag, tagState(targets, tag) !== "all"),
        // Asked for as the page opens, so a selection kept past midnight still starts at today.
        get dueDays() {
          return quickDays().map((q) => ({ value: q.day.toISOString(), label: q.label }))
        },
        onDue: (value) => void to.due(value),
        cycles: (cycles ?? []).map((c) => ({ value: c.id, label: c.dates ? `${c.label} · ${c.dates}` : c.label })),
        onCycle: (id) => void to.cycle(id),
        milestones: async () => {
          read = project ? ((await readInto<MilestonesAnswer>(rowsCache, milestonesPath(project))).data?.milestones ?? []) : []
          return read.map((m) => ({ value: m.id, label: milestoneChoiceLabel(m) }))
        },
        onMilestone: (id) => void to.milestone(id, read.find((m) => m.id === id)?.name ?? ""),
        // I: the person themself, when they are one of the project's people (whom A lists).
        take:
          targets.length > 0 && project
            ? async () => {
                const me = (await readInto<UserProfileInterface>(rowsCache, GetEndpointUrl.SelfProfile)).data?.user_uuid
                const who = (await people()).find((m) => m.user_uuid === me)
                if (who) void to.assignee(who)
                else toast({ title: "You aren't one of this project's people", description: "Ask a project admin to add you, then take it." })
              }
            : undefined,
        relatable,
        onBlockedBy: relatable ? (id) => void relateAll(id, false) : undefined,
        onBlocking: relatable ? (id) => void relateAll(id, true) : undefined,
        remindTimes: () => reminderChoices(new Date()).map((c) => ({ value: c.at.toISOString(), label: `${c.label} · ${c.hint}` })),
        // The person's own Later, with a reminder: anyone who sees a task may.
        onRemind: (at) =>
          void Promise.all(seen.map((t) => later.save({ item_type: "task", item_id: t.task_uuid, link: taskPageUrl(t.task_key, t.task_uuid), title: t.task_name, context: t.task_project?.project_name, remind_at: at }, { quiet: true }))).then(
            () => toast({ title: seen.length === 1 ? "You'll be reminded" : `You'll be reminded about ${tasksCount(seen.length)}` }),
            () => toast({ variant: "destructive", title: "The reminder wasn't set", description: "Try again in a moment." }),
          ),
        // The copies' lines are made in the actions' chunk (selectionCopy), where the branch name's rule is.
        copied: seen.map((t) => ({ taskUUID: t.task_uuid, taskName: t.task_name, link: taskPageUrl(t.task_key, t.task_uuid) })),
        copy: (text, message) => void loadRelate().then((m) => m.copyToClipboard(text, message)),
        onDelete: seen.some(canDelete)
          ? () => {
              onPicker(null)
              store.clear()
              void deleteTasks(seen.filter(canDelete))
            }
          : undefined,
      }
    }
  })
  // One offer while tasks are selected, under how many; with none, the task the keys are on, unless the panel shows
  // it (it offers "This task" itself). Its chunk is fetched once the page is quiet.
  const count = selected.length
  React.useEffect(() => {
    const focused = () => {
      const id = store.get().highlighted
      const p = app.getState().rightPanel.rightPanelState
      const task = id && !(p.isOpen && p.data.taskUUID === id) ? tasks.find((t) => t.task_uuid === id) : undefined
      return task ? [task] : []
    }
    const stop = offerPaletteEntries({
      id: "tasks",
      group: count > 0 ? `${tasksCount(count)} selected` : "This task",
      lead: true,
      load: loadTaskActions,
      entries: (code) => {
        const seen = count > 0 ? selectedNow.current : focused()
        return paletteFor.current && seen.length > 0 ? code.selectionPaletteEntries(paletteFor.current(seen.filter(canEdit), seen)) : []
      },
    })
    const cancel = count > 0 ? runWhenQuiet([loadTaskActions]) : () => {}
    return () => {
      cancel()
      stop()
    }
  }, [count, store, app, tasks, canEdit])
  const selectedNow = React.useRef(selected)
  selectedNow.current = selected

  // A key's Work Command (useListKeyboard: the keys' task is selected by then): one that asks opens its page in the
  // palette, the rest run here, as the palette's own entry would.
  React.useEffect(() => {
    if (!command) return
    onCommand?.(null)
    if (command === "take" || command === "copy-link" || command === "copy-branch" || command === "delete") {
      const s = paletteFor.current?.(editable, selected)
      if (!s) return
      if (command === "take") {
        if (s.take) void s.take()
        else toast(editable.length === 0 && line ? { title: line, description: why } : { title: "Pick tasks from one project to assign them" })
      } else if (command === "copy-link" || command === "copy-branch") void loadTaskActions().then((code) => code.selectionCopy(s, command))
      else if (s.onDelete) s.onDelete()
      else toast({ title: selected.length === 1 ? "You can't delete this task" : "You can't delete these tasks" })
      return
    }
    openPalette({ entry: `tasks:${command}` })
  }, [command, onCommand, editable, selected, line, why])

  if (selected.length === 0) return null

  return (
    <div
      className={cn(
        "z-20 flex justify-center",
        placement === "sticky" ? "sticky bottom-4 mt-3" : "pointer-events-none absolute inset-x-0 bottom-4",
      )}
    >
      <div
        role="toolbar"
        aria-label={`${tasksCount(selected.length)} selected`}
        // A floating bar's material (design v3: --pop and e3, no border, no blur: PTC-34).
        className="pointer-events-auto flex max-w-[calc(100%-2rem)] items-center gap-1 overflow-x-auto rounded-xl bg-pop p-1.5 pl-3 shadow-e3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2"
      >
        <span className="mr-1 whitespace-nowrap text-sm font-medium tabular-nums">{selected.length} selected</span>
        {words && (
          // The why in the app's tip (tipLayer), above the bar, not a native title.
          <span className="tip-above tip-wide mr-1 whitespace-nowrap text-xs text-muted-foreground" data-tip={words.why}>
            · {words.line}
            <span className="sr-only">. {words.why}</span>
          </span>
        )}
        {editable.length > 0 &&
          fields.map(({ field, label, key }) => {
            const needsProject = field === "assignee" && !project
            return (
              <Popover key={field} open={picker === field && !needsProject} onOpenChange={(o) => onPicker(o ? field : null)}>
                <PopoverTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 px-2"
                    disabled={needsProject}
                    title={needsProject ? "Pick tasks from one project to assign them" : `${label} (${key})`}
                  >
                    {label}
                    <kbd className={kbd}>{key}</kbd>
                  </Button>
                </PopoverTrigger>
                <PopoverContent side="top" align="center" className={cn(field === "due" ? "w-auto" : "w-64", "p-0")}>
                  {field === "status" && (
                    <OptionList
                      placeholder="Move to…"
                      items={options.map((o) => ({ value: o.value, search: `${o.label} ${o.value}`, node: <TaskStatusCell status={o} />, indent: o.custom }))}
                      onPick={change.status}
                    />
                  )}
                  {field === "priority" && (
                    <PriorityList onPick={change.priority} />
                  )}
                  {field === "assignee" && project && (
                    <AssigneeList
                      projectId={project}
                      onPick={change.assignee}
                      placeholder={workWords.workCommand("assignee").label}
                    />
                  )}
                  {field === "due" && (
                    // The one date picker (components/ui/date-field-panels), as every date the app asks for.
                    <DatePanel
                      clearable
                      onPick={(d) => {
                        void change.due(d.toISOString())
                        onPicker(null)
                      }}
                      onClear={() => {
                        void change.due("")
                        onPicker(null)
                      }}
                    />
                  )}
                  {field === "cycle" && cycles && (
                    <OptionList
                      placeholder="Move to…"
                      items={[
                        ...cycles.map((c) => ({ value: c.id, search: `${c.label} ${c.dates}`, node: <ChoiceItem label={c.label} detail={c.dates} /> })),
                        { value: "", search: "Backlog", node: <span>Backlog</span> },
                      ]}
                      onPick={change.cycle}
                    />
                  )}
                  {field === "milestone" && project && (
                    <MilestoneList
                      projectId={project}
                      onPick={change.milestone}
                    />
                  )}
                  {field === "tags" && <TagList projectId={project} tasks={editable} onPick={change.tag} />}
                </PopoverContent>
              </Popover>
            )
          })}
        {deletable.length > 0 && (
          // Deleted with Undo, as one task is (hooks/useDeleteTasks); with a
          // count when only some of the selection may be deleted.
          <Button
            variant="ghost"
            size="sm"
            className="h-8 gap-1.5 px-2 text-danger-ink hover:text-danger-ink"
            aria-label={deletable.length < selected.length ? `Delete the ${tasksCount(deletable.length)} you may delete` : undefined}
            onClick={() => {
              const these = deletable
              onPicker(null)
              store.clear()
              void deleteTasks(these)
            }}
          >
            <Trash2 aria-hidden className="size-3.5" />
            Delete{deletable.length < selected.length && <span className="tabular-nums">{deletable.length}</span>}
          </Button>
        )}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-muted-foreground" onClick={() => store.clear()}>
          Clear
          <kbd className={kbd}>Esc</kbd>
        </Button>
      </div>
    </div>
  )
}

const moved = (n: number) => (n === 1 ? "Moved 1 task" : `Moved ${n} tasks`)

function report(r: BulkResult, done: string) {
  if (r.failed > 0) {
    toast({
      variant: "destructive",
      title: notDone(r.failed, r.changed, "changed"),
      description: whyNotDone(r.error),
    })
    return
  }
  if (r.changed > 0) toast({ title: done })
}

/** A cycle as the picker offers it: its name, and when it runs. */
function ChoiceItem({ label, detail }: { label: string; detail?: string }) {
  return (
    <span className="flex min-w-0 flex-1 items-baseline justify-between gap-3">
      <span className="truncate">{label}</span>
      {detail ? <span className="shrink-0 text-meta tabular-nums text-ink-3">{detail}</span> : null}
    </span>
  )
}

/** "No milestone", then the project's milestones, read as the picker opens, each with its target day: the panel's Milestone row's order. */
function MilestoneList({ projectId, onPick }: { projectId: string; onPick: (id: string, name: string) => void }) {
  const { read, milestones } = useProjectMilestones(projectId)
  if (read.isError && milestones === undefined) return <ErrorState compact subject="the milestones" onRetry={() => void read.mutate()} />
  if (milestones === undefined)
    return (
      <div role="status" aria-label="Reading the milestones" className="p-2">
        <SkeletonRows rows={3} />
      </div>
    )
  const items = milestones.map((m) => {
    const target = targetWords(m)?.text
    return { value: m.id, search: `${m.name} ${target ?? ""}`, node: <ChoiceItem label={m.name} detail={target} /> }
  })
  return (
    <OptionList
      placeholder={milestones.length ? "Put in…" : "This project has no milestones yet"}
      items={[{ value: "", search: "No milestone", node: <span>No milestone</span> }, ...items]}
      onPick={(value) => onPick(value, milestones.find((m) => m.id === value)?.name ?? "")}
    />
  )
}

function AssigneeList({ projectId, onPick, placeholder }: { projectId: string; onPick: (user: UserProfileDataInterface | null) => void; /** Its Work Command's label. */ placeholder: string }) {
  const info = useFetch<ProjectInfoRawInterface>(membersKey(projectId))
  const members = info.data?.data.project_members ?? []
  return (
    <Command>
      <CommandInput placeholder={placeholder} autoFocus />
      <CommandList>
        <CommandEmpty>{info.isLoading ? "Loading people…" : "No one by that name."}</CommandEmpty>
        <CommandGroup>
          <CommandItem value="no one unassign nobody" onSelect={() => onPick(null)} className="gap-2 text-muted-foreground">
            <span aria-hidden className="h-6 w-6 rounded-full border border-dashed border-muted-foreground/50" />
            No one
          </CommandItem>
          {members.map((m) => (
            <CommandItem key={m.user_uuid} value={m.user_uuid} keywords={personKeywords(m)} onSelect={() => onPick(m)} className="gap-2">
              <DesktopNavigationChatAvatar userInfo={m} />
              <span className="truncate">{displayNameOf(m)}</span>
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  )
}

/**
 * Tags across the selection: a tag every task has comes off them all; one
 * that some or none have goes on the rest. Typing makes a new one.
 */
function TagList({ projectId, tasks, onPick }: { projectId: string | undefined; tasks: TaskInfoInterface[]; onPick: (tag: string, add: boolean) => void }) {
  const [query, setQuery] = React.useState("")
  const { tags: known } = useProjectTags(projectId)
  // The palette's Add or remove tag… lists the same tags (lib/bulkTasks).
  const names = React.useMemo(() => selectionTags(tasks, known).map((t) => t.name), [tasks, known])
  const typed = query.trim().slice(0, MAX_TAG_LENGTH)
  const isNew = typed !== "" && !names.some((n) => n.toLowerCase() === typed.toLowerCase())
  return (
    <Command>
      <CommandInput placeholder="Find or make a tag…" value={query} onValueChange={setQuery} maxLength={MAX_TAG_LENGTH} autoFocus />
      <CommandList>
        <CommandEmpty>{typed ? null : "No tags yet."}</CommandEmpty>
        {isNew && (
          <CommandGroup>
            <CommandItem value={`__new__${typed}`} onSelect={() => onPick(typed, true)}>
              <Plus className="mr-2 h-4 w-4" />
              Tag them <span className={cn("ml-1 truncate rounded px-1.5 text-xs font-medium", tagTone(typed))}>{typed}</span>
            </CommandItem>
          </CommandGroup>
        )}
        {names.length > 0 && (
          <CommandGroup>
            {names.map((name) => {
              const state = tagState(tasks, name)
              return (
                <CommandItem key={name} checked={state === "all" ? true : state === "some" ? "indeterminate" : false} value={name} onSelect={() => onPick(name, state !== "all")}>
                  <span className={cn("truncate rounded px-1.5 text-xs font-medium", tagTone(name))}>{name}</span>
                  <span className="sr-only">{state === "all" ? ", on all of them" : state === "some" ? ", on some of them" : ""}</span>
                </CommandItem>
              )
            })}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  )
}
