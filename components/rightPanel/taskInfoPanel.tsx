"use client"
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react"
import { TagPills } from "@/components/tags/TagPills"
import { lazyPart } from "@/lib/lazy/lazyPart"
import { useSWRConfig } from "swr"
import { PartRetry } from "@/components/ui/part-retry"
import { lazyPiece } from "@/lib/lazy/lazyPiece";
import type { TaskCycleField as CycleField } from "@/components/task/taskCycleField"
import type { TaskMilestoneField as MilestoneField } from "@/components/task/taskMilestoneField"
import type { TaskReleaseField as ReleaseField } from "@/components/task/taskReleaseField"
import type ApprovalCard from "@/components/work/approvals/TaskApprovalCard"
import type CustomerRequests from "@/components/task/TaskCustomerRequests"

type TagPickerProps = { projectId: string | undefined; label: string; canEdit: boolean; onChange: (label: string) => void }

// The tag picker is SA-3's combobox, a chunk of its own (lib/lazy/lazyPart):
// its tags at rest while it comes, and Try again beside them if it can't.
// Each part's module is fetched by one import(), which its row and the palette's actions on it share (linear-28 H1b):
// the palette reads the row's choices and makes the row's own change through it, so no new chunk comes.
const tagCode = () => import("@/components/tags/TagPicker")
const tagPicker = lazyPart<TagPickerProps>(() => tagCode().then((m) => m.TagPicker), {
  placeholder: function TagsAtRest({ label }) {
    return <TagPills label={label} />
  },
  failed: function TagsRetry({ label, canEdit, retry }) {
    return (
      <span className="flex flex-wrap items-center gap-1">
        <TagPills label={label} />
        {canEdit && <PartRetry what="the tag picker" retry={retry} />}
      </span>
    )
  },
})
import {Button} from "@/components/ui/button"
import {shallowEqual, useDispatch, useSelector} from "react-redux"
import type {RootState} from "@/store/store"
import {priorities, type prioritiesInterface} from "@/types/table"
import { statusOptionOf, statusPatch, type TaskStatusFields } from "@/lib/taskStatus"
import { offerPaletteEntries } from "@/lib/ui/paletteEntries"
import type { TaskForPalette } from "@/lib/work/taskPaletteEntries"
import { taskPageUrl } from "@/lib/work/taskLinks"
import { loadWorkWords, onCommandKeys } from "@/lib/work/workCode"
import { displayNameOf } from "@/lib/personName"
import { copyToClipboard } from "@/hooks/useCopyToClipboard"
import { runWhenQuiet } from "@/lib/ui/whenQuiet"
import {isZeroEpoch} from "@/lib/utils/validation/isZeroEpoch"
import { usePageName } from "@/lib/utils/pageName"
import {
    addTaskComments,
    createTaskCommentReaction,
    removeTaskComment,
    removeTaskCommentReaction,
    updateTaskComment,
    updateTaskCommentReaction,
} from "@/store/slice/createTaskCommentSlice"
import {
    clearTaskInfoInputState,
    deleteTaskInfoPreviewFiles,
    removeTaskInfoUploadedFiles,
    TaskInfoInputState, updateTaskAssigneeInTaskList, updateTaskDueDateInTaskList,
    updateTaskLabelInTaskList, updateTaskNameInTaskList,
    updateTaskPriorityInTaskList, updateTaskStartDateInTaskList,
    updateTaskStatusInTaskList,
} from "@/store/slice/taskInfoSlice"
import {cn} from "@/lib/utils/helpers/cn"
import { Trash2, WifiOff } from "@/lib/icons";
import { isAppOffline, subscribeConnectivity } from "@/lib/connectivity";
import {TaskGitHubSection} from "@/components/task/taskGitHubSection"
import {TaskAttachmentsSection} from "@/components/task/taskAttachmentsSection"
import {LinkedItemsSection} from "@/components/entityLink/LinkedItemsSection"
import {usePost} from "@/hooks/usePost"
import { useFeature, FEATURE_GITHUB } from "@/hooks/useClientConfig";
import {GetEndpointUrl, PostEndpointUrl} from "@/services/endPoints"
import {useFetch, useFetchOnlyOnce} from "@/hooks/useFetch"
import axiosInstance from "@/lib/axiosInstance"
import { useMessageCatchUp } from "@/hooks/useMessageCatchUp"
import { accessHeldBack, accessOf, canCommentTask, canEditTask, canSetAssignee, canSetContent, canSetDates, canSetFields, canSetPlan, canSetStatus } from "@/lib/work/access"
import { canDeleteTask } from "@/lib/work/canDelete"

import {useToast} from "@/hooks/use-toast"
import type { CreateTaskCommentInterface, CreateTaskInterface, NewSubTaskDraft, RemoveTaskAttachmentInterface, TaskActivityInterface, TaskInfoInterface, TaskInfoRawInterface } from "@/types/task"
import {useUploadFile} from "@/hooks/useUploadFile"
import {RightPanelTaskHeader} from "@/components/rightPanel/RightPanelTaskHeader"
import { warmTooltip } from "@/components/ui/tooltip"
import { inReaderZone } from "@/lib/tasks/readerZone"
import { TaskTypeField } from "@/components/task/TaskTypeField"
import { HIDDEN_TASK_NAME, isTaskThere } from "@/lib/work/hiddenTask"
import { useTaskPlace } from "@/lib/work/taskSequence"
import type { TaskWorkType } from "@/types/task"
import {openUI} from "@/store/slice/uiSlice"
import {TaskCommentBox, TaskCommentNote} from "@/components/task/taskCommentComposer"
import ResizeableTextInput from "@/components/resizeableTextInput/resizeableTextInput"
import {TaskRepeatField} from "@/components/task/taskRepeatField"
// The Cycle and Milestone rows (linear-16) show once their project's cycles or milestones are read, so each is a
// lazyPart of its own (as is the approval card below): with no network, a part whose code can't come draws nothing
// and comes once the browser is back online, and warmTaskParts fetches them ahead.
const cycleCode = () => import("@/components/task/taskCycleField")
const milestoneCode = () => import("@/components/task/taskMilestoneField")
const cycleField = lazyPart<ComponentProps<typeof CycleField>>(() => cycleCode().then((m) => m.TaskCycleField))
const milestoneField = lazyPart<ComponentProps<typeof MilestoneField>>(() => milestoneCode().then((m) => m.TaskMilestoneField))
// The Release row (jira-04) too: shown once the task's releases are read.
const releaseField = lazyPart<ComponentProps<typeof ReleaseField>>(() => import("@/components/task/taskReleaseField").then((m) => m.TaskReleaseField))
const TaskCycleField = cycleField.Part
const TaskMilestoneField = milestoneField.Part
const TaskReleaseField = releaseField.Part
import {TaskTimeSection} from "@/components/task/taskTimeSection"
import { ProjectStatuses, statusOptionsNow, TaskLoggedTime } from "@/components/task/rowReads"
import { TaskEstimateField } from "@/components/task/taskEstimateField"
import { TaskFieldsSection } from "@/components/task/taskFieldsSection"
import {TaskClientReview} from "@/components/task/taskClientReview"
const approvalCard = lazyPart<ComponentProps<typeof ApprovalCard>>(() => import("@/components/work/approvals/TaskApprovalCard").then((m) => m.default))
const TaskApprovalCard = approvalCard.Part
// Customer requests (linear-25): a part of its own, so a panel's first load carries none of it.
const requestsPart = lazyPart<ComponentProps<typeof CustomerRequests>>(() => import("@/components/task/TaskCustomerRequests").then((m) => m.default))
const TaskCustomerRequests = requestsPart.Part
// Points, shown only in a project that estimates in them (linear-05): its scale comes with the task.
import { TaskPointsRow } from "@/components/task/taskPointsRow"
import { useSaveOnEdit } from "@/hooks/useSaveOnEdit"
import { useAutosave } from "@/hooks/useAutosave"
import { AutosaveTick } from "@/components/ui/autosaveTick"
import { useEarlierHistory } from "@/hooks/useEarlierHistory"
import {openRightPanel} from "@/store/slice/desktopRightPanelSlice"
import {TaskStatusPriorityControl} from "@/components/task/taskStatusPriorityControl"
import {TaskAssigneePicker} from "@/components/task/taskAssigneePicker"
import {CommentsList} from "@/components/rightPanel/commentsList"
import { RequestTask } from "@/lib/customers/source"
import TaskActivitySection from "@/components/task/taskActivitySection"
import GitHubActivityTab from "@/components/task/GitHubActivityTab"
import type {AttachmentMediaReq} from "@/types/attachment"
import {SubtasksSection} from "@/components/task/subtasksSection"
import {TaskDescription} from "@/components/task/taskDescription"
import {TaskPanelSkeleton} from "@/components/task/taskPanelSkeleton"
import {TaskDependencies} from "@/components/task/TaskDependencies"
import { TaskLinks } from "@/components/task/TaskLinks"
import PanelRoute from "@/components/task/taskRoute"
import { TaskEpicField } from "@/components/task/taskEpicField"
import { isEpic, isSubTask } from "@/lib/work/hierarchy"
import { useAppRouter } from "@/lib/navigation/appRouter"
import {app_my_task_path, app_task_path} from "@/types/paths"
import {useMedia} from "@/context/MediaQueryContext"
import {CreateOrUpdateCommentReaction} from "@/types/reaction";
import {CommentInfoInterface} from "@/types/comment";
import {UserProfileDataInterface, UserProfileInterface} from "@/types/user";
import { ErrorState } from "@/components/ui/error-state"
import { LoadFailureState } from "@/components/ui/load-failure-state"
import { OverlaySheetTitle } from "@/components/ui/sheetTitle"
import { appMutate as mutate, patchCached } from "@/lib/swrMutate";
import { optimistic } from "@/lib/optimistic";
import { useDeleteTasks } from "@/hooks/useDeleteTasks";
import {useTaskUpdate} from "@/hooks/useTaskUpdate";
import {useMqtt} from "@/components/mqtt/mqttContext";
import {removeEmptyPTags} from "@/lib/utils/removeEmptyPTags";
import {AgentWorkStrip} from "@/components/ai/AgentWorkStrip";
import { SegmentedControl } from "@/components/ui/segmentedControl"
import TaskStream from "@/components/task/TaskStream"
import { DatesProperty, MoreFields, entranceStyle, usePanelEntrance } from "@/components/task/panelParts"
import { propertyLabel, propertyRow, panelSection } from "@/lib/ui/propertyRow"
import { useSyncedState } from "@/hooks/useSyncedState"
import { PANEL_INCLUDE, seedPanelParts, type PanelParts } from "@/lib/work/panelIncludes"
import { closeRightPanel } from "@/store/slice/desktopRightPanelSlice"
import { useAfterPaint } from "@/lib/ui/afterPaint"

const CONSTANTS = {
    LABEL_PLACEHOLDER: "addLabel",
    STATUS_DONE: "done",
    DEBOUNCE_DELAY: 500,
    THROTTLE_DELAY: 300,
} as const

type UpdateTaskName = { taskUUID: string; taskName: string }
/** Two names are one when they differ only by the spaces around them (updateTaskName trims). */
const sameName = (a: string, b: string) => a.trim() === b.trim()

// What the panel reads from the store for a task that has nothing there yet.
// One value each, made once: a `{}` or `[]` written in the selector is new on
// every call, never equal to the last, so the panel rendered again on every
// change to the store while it was open (a draft keystroke anywhere, a
// message arriving, the typing sweep).
const NO_INPUT = {} as TaskInfoInputState
const NO_COMMENTS: CommentInfoInterface[] = []

interface TaskInfoPanelProps {
    taskUUID: string
    /** On the full task page rather than in the panel: no close, no "open full page". */
    onPage?: boolean
}

type StreamFilter = "all" | "comments" | "history" | "github"

/**
 * The task's history in its stream: the newest lines come with the task,
 * older ones on asking (PROJ-BUG-8). Held here, not by the panel, a page
 * coming in draws the stream, not the whole body (V-1099). It stays mounted
 * while another filter shows, so what was loaded is kept; a page that answers
 * that the task can't be opened is the panel's to say (onCantOpen).
 */
function TaskHistoryFeed({ taskUUID, newest, hasMore, show, comments, renderComments, onCantOpen }: {
    taskUUID: string
    newest: TaskActivityInterface[] | undefined
    hasMore: boolean | undefined
    show: "all" | "history" | undefined
    comments: ComponentProps<typeof TaskStream>["comments"]
    renderComments: ComponentProps<typeof TaskStream>["renderComments"]
    onCantOpen: (error: unknown) => void
}) {
    const history = useEarlierHistory(taskUUID, newest, hasMore)
    const { cantOpen } = history
    // Only an answer that says so: setting the panel's state, even to what it
    // holds, can draw its body once more.
    useEffect(() => {
        if (cantOpen) onCantOpen(cantOpen)
    }, [cantOpen, onCantOpen])
    if (show === "history") return <TaskActivitySection taskActivity={history.activities} earlier={history} />
    if (show === "all") return <TaskStream activities={history.activities} earlier={history} comments={comments} renderComments={renderComments} />
    return null
}

// A date the task has, or none: the server leaves an unset one out or sends the zero time.
const dateOf = (value: string | null | undefined) => (value && !isZeroEpoch(value) ? new Date(value) : undefined)



/**
 * A task's own page (W37): two columns, the work and the properties' sticky
 * rail, centred. The composer under the page takes the same columns, so it
 * sits under the work (TaskCommentComposer's frame).
 */
const PAGE_COLUMNS = "mx-auto w-full max-w-[1080px] lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-x-10 lg:px-8"

// The task's SLA (linear-24 W2): the rows' chip, a chunk drawn only for a task the server sent an SLA for, and
// fetched ahead with the panel's other parts (warmTaskParts), so a task with an SLA opens whole offline.
const SlaChip = lazyPiece(() => import("@/components/task/SlaChip"))
// Only a restricted task, or one the reader may restrict, has the row (WA2b).
const TaskVisibilityRow = lazyPiece(() => import("@/components/task/TaskVisibility").then((m) => ({ default: m.TaskVisibilityRow })))
// The statuses dialog comes when it opens, as on the project's list and board.
const ProjectStatusesDialog = lazyPiece(() => import("@/components/project/ProjectStatusesDialog").then((m) => ({ default: m.ProjectStatusesDialog })))
/**
 * Every part the panel draws on a chunk of its own, fetched ahead (lib/offline/warmAhead's list, which TaskInPlace
 * joins), so a task opens whole with no network (asana-12 (a)). Only the statuses dialog, which a press opens, comes
 * when it opens (taskParts.test). The tooltips' Radix code too (ui/tooltip warmTooltip): the header draws one, and
 * its code comes once a tooltip is on screen, which a phone's board never had (offlineTasks:674).
 */
export const warmTaskParts = () =>
    Promise.all([tagPicker.warm(), cycleField.warm(), milestoneField.warm(), releaseField.warm(), approvalCard.warm(), TaskVisibilityRow.warm(), SlaChip.warm(), requestsPart.warm(), warmTooltip()])

/** The palette's actions on the open task (linear-28): a chunk of their own, fetched once (the browser keeps it). */
// The offer's actions, with the Work Commands' words they read (lib/work/workWords: their one chunk, never the
// task's first screen).
const loadTaskActions = () => Promise.all([import("@/lib/work/taskPaletteEntries"), loadWorkWords()])

/** The task page with this panel in it: the page's client root is this module (components/task/taskRoute.tsx says why). */
export function TaskRoute() {
    return <PanelRoute Panel={TaskInfoPanel} />
}

export default function TaskInfoPanel({ taskUUID, onPage = false }: TaskInfoPanelProps) {
    const dispatch = useDispatch()
    const post = usePost()
    const uploadFile = useUploadFile()
    const router = useAppRouter()
    const { isMobile, isDesktop } = useMedia();
    const { optimisticUpdateTask, revalidateTaskKeys } = useTaskUpdate();
    const { connectionState: mqttState } = useMqtt();
    const isMqttHealthy = mqttState.isConnected;

    const { toast } = useToast()

    const fileTaskInputRef = useRef<HTMLInputElement>(null)
    // Debounce task-list revalidation to batch rapid changes (e.g. user
    // clicking through multiple fields) into a single expensive SWR sweep.
    const revalidateTaskListsTimeout = useRef<ReturnType<typeof setTimeout>|null>(null)

    // The tags as shown. They are saved only from the picker's change
    // (saveLabel, below), never from this state: a save from its changes also
    // ran on mount with the empty first value, and wiped the tags of a task
    // whose details were already cached (PROJ-BUG-1).
    // (The tags as shown are taskLabel, below the task's read: they follow its answer.)
    // The tags as the server has them: its last answer, or the last save it took.
    const savedLabel = useRef("")
    const [managingStatuses, setManagingStatuses] = useState(false)
    // The header's hairline shows once the body has scrolled (W28).
    const [scrolled, setScrolled] = useState(false)
    const [streamFilter, setStreamFilter] = useState<StreamFilter>("all")
    const entrance = usePanelEntrance()
    const taskInfo = useFetch<TaskInfoRawInterface & { included?: PanelParts; partial?: boolean }>(taskUUID ? `${GetEndpointUrl.GetTaskInfo}/${taskUUID}` : "", undefined, {
        // The panel's other reads come with the task (?include=) and go under
        // their own keys before the rows that read them mount (panelIncludes).
        onFetched: (d) => seedPanelParts(taskUUID, d?.data?.task_project?.project_uuid, d?.included),
        // Long-interval fallback refresh. Catches missed MQTT messages
        // and GitHub-side changes (title, status, PR state) without
        // being noisy. Real-time comment/reaction updates come via
        // MQTT, so when MQTT is healthy we lengthen significantly.
        refreshInterval: isMqttHealthy ? 5 * 60 * 1000 : 60 * 1000,
        refreshWhenHidden: false,
        refreshWhenOffline: false,
    }, inReaderZone({ params: { include: PANEL_INCLUDE } }))
    // What the panel shows of the task follows its answer, worked out in the
    // same draw (useSyncedState): an effect copying it into state drew the
    // whole body once more for each answer (V-1099). A change made here holds
    // until the next answer.
    const answer = taskInfo.data?.data
    const [startDate, setStartDate] = useSyncedState<typeof answer, Date | undefined>(answer, (d) => dateOf(d?.task_start_date))
    const [dueDate, setDueDate] = useSyncedState<typeof answer, Date | undefined>(answer, (d) => dateOf(d?.task_due_date))
    // The task's status as it stands (category and custom status); the option
    // shown is derived from it and the project's statuses, which may load later.
    const [statusFields, setStatusFields] = useSyncedState<typeof answer, TaskStatusFields>(answer, (d) => d ? {
        task_status: d.task_status,
        task_custom_status: d.task_custom_status,
        task_custom_status_name: d.task_custom_status_name,
    } : {})
    const [selectedPriority, setSelectedPriority] = useSyncedState<typeof answer, prioritiesInterface | undefined>(answer, (d) => d ? priorities.find((p) => p.value === d.task_priority) : undefined)
    const [taskSubTasks, setTaskSubTasks] = useSyncedState<typeof answer, TaskInfoInterface[]>(answer, (d) => d?.task_sub_tasks || [])
    // The tags as shown. They are saved only from the picker's change
    // (saveLabel, below), never from this state: a save from its changes also
    // ran on mount with the empty first value, and wiped the tags of a task
    // whose details were already cached (PROJ-BUG-1).
    const [taskLabel, setTaskLabel] = useSyncedState<typeof answer, string>(answer, (d) => d?.task_label || "")
    const [taskIsDeleted, setTaskIsDeleted] = useSyncedState<typeof answer, boolean>(answer, (d) => d ? !isZeroEpoch(d.task_deleted_at || '') : false)
    const [taskAttachments, setTaskAttachments] = useSyncedState<typeof answer, AttachmentMediaReq[]>(answer, (d) => d?.task_attachments || [])
    // Its comments and changes come on the project's topic, which goes live
    // with the connection's other topics once the broker answers them: read
    // before then, the task is read again, as an open conversation is (F5).
    useMessageCatchUp(() => void taskInfo.mutate(), !!taskInfo.data)
    // A page built offline from what a board kept (keptPart) reads itself again once the app is back, however it was gone.
    const partial = taskInfo.data?.partial === true
    const refill = taskInfo.mutate
    useEffect(() => {
        if (!partial) return
        if (!isAppOffline()) void refill()
        return subscribeConnectivity(() => {
            if (!isAppOffline()) void refill()
        })
    }, [partial, refill])
    // On its own page the tab says the task's name ("Task · OneCamp" said
    // which section, not which task: PTC-38); in a panel the page beside it
    // keeps its own.
    usePageName(onPage ? taskInfo.data?.data?.task_name : undefined)
    // A page of its history that answers it can't be opened (TaskHistoryFeed),
    // kept with the task it was for.
    const [historyCantOpen, setHistoryCantOpen] = useState<{ task: string; error: unknown }>()
    const onHistoryCantOpen = useCallback((error: unknown) => setHistoryCantOpen({ task: taskUUID, error }), [taskUUID])
    // The task's status as the task states it (the server rewrites a task
    // when its status is renamed or moved): what the panel itself needs. Its
    // colour and the project's other statuses are read by the rows that show
    // them (ProjectStatuses), so their late answer draws those rows, not the
    // panel (V-1099); an action takes them as they are then (statusOptionsNow).
    const selectedStatus = useMemo(() => (statusFields.task_status ? statusOptionOf(statusFields) : undefined), [statusFields])
    const syncStatus = useFetch<{ data: { status: string; error?: string; attempts: number } }>(
        taskUUID && (taskInfo.data?.data?.task_github_issue_url || taskInfo.data?.data?.task_github_pr_url)
            ? `${GetEndpointUrl.GetGitHubSyncStatus}/${taskUUID}`
            : "",
        undefined,
        {
            refreshInterval: (latestData) => {
                // Aggressive while a sync is in flight: the user is actively
                // waiting on it, and even with MQTT we want maximum
                // responsiveness for "pending" / "failed" transitions.
                if (latestData?.data?.status === "pending") return 5000
                if (latestData?.data?.status === "failed") return 10000
                // Stable. MQTT publishes `sync_status_changed`, so the long
                // fallback only catches missed messages or webhook lag.
                // Lengthen significantly when MQTT is healthy.
                return isMqttHealthy ? 5 * 60 * 1000 : 60 * 1000
            },
            // Pause when hidden / offline so a forgotten tab doesn't
            // hit the API every 5s indefinitely.
            refreshWhenHidden: false,
            refreshWhenOffline: false,
        }
    )
    // Read from the feature registry, not /admin/github/status. That route is in
    // the admin router, so every non-admin opening a task got a 403 and the panel
    // read the failure as "not connected" — right by accident, and noisy.
    const githubConnected = useFeature(FEATURE_GITHUB)
    const selfProfile = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile)

    // Debounced task-list revalidation — defined after taskInfo so the
    // dependency array can reference it without temporal dead zone.
    const revalidateTaskListsDebounced = useCallback((delayMs = 2000) => {
        if (revalidateTaskListsTimeout.current) {
            clearTimeout(revalidateTaskListsTimeout.current)
        }
        revalidateTaskListsTimeout.current = setTimeout(() => {
            const projectUUID = taskInfo.data?.data?.task_project?.project_uuid
            if (projectUUID) {
                revalidateTaskKeys(projectUUID)
            }
            revalidateTaskListsTimeout.current = null
        }, delayMs)
    }, [taskInfo.data?.data?.task_project?.project_uuid, revalidateTaskKeys])

    const taskInputState = useSelector(
        (state: RootState) => state.TaskInfo.taskInfoInputState[taskUUID] || NO_INPUT,
    )

    // The task's comments as the store holds them (with live and optimistic
    // ones), or the answer's own until they reach it (the effect below): the
    // store takes that same array, so sending them draws nothing (V-1099).
    const answerComments = answer?.task_comments
    const taskCommentState = useSelector(
        (state: RootState) => state.createTaskComment.taskComments[taskUUID] ?? answerComments ?? NO_COMMENTS,
        shallowEqual,
    )

    // What the reader may do here, as the server says (Work Access, A1):
    // changing this task is its task_access; deleting it, and the project's
    // statuses, are their own.
    const me = selfProfile.data?.data?.user_uuid
    const access = useMemo(() => accessOf(taskInfo.data?.data.task_project), [taskInfo.data?.data.task_project])
    const canEdit = useMemo(() => canEditTask(taskInfo.data?.data, me), [taskInfo.data?.data, me])
    // Each part of it by its own flag: a role of parts (QA's status) changes those alone.
    const may = (can: typeof canSetStatus) => can(taskInfo.data?.data, me)
    const plan = may(canSetPlan), content = may(canSetContent)
    // A viewer reads the task but can't comment: no box that refuses what they type.
    const canComment = useMemo(() => canCommentTask(taskInfo.data?.data), [taskInfo.data?.data])
    const canDelete = useMemo(() => canDeleteTask(taskInfo.data?.data, me), [taskInfo.data?.data, me])

    const canMarkComplete = useMemo(
        () => {

            // Done or any of the project's statuses that count as done.
            return selectedStatus?.category !== CONSTANTS.STATUS_DONE
        },
        [selectedStatus],
    )

    const projectMembers = useMemo(
        () => taskInfo.data?.data.task_project.project_members || [],
        [taskInfo.data?.data.task_project.project_members],
    )
    // The workspace's AI teammates a task can be handed to: one read, which the
    // assignee picker and the palette's Assign to both list (CR-127).
    const aiTeammates = useFetch<{ data: UserProfileDataInterface[] }>(GetEndpointUrl.GetDMableAITargets).data?.data

    const parentTask = useMemo(() => taskInfo.data?.data.task_parent_task, [taskInfo.data?.data.task_parent_task])
    // Where it sits (J-H): an epic's tasks are top-level work; a subtask is under a task that is no epic.
    const subTask = isSubTask(parentTask)
    const epicTask = isEpic(taskInfo.data?.data)
    // Where it sits in the list or board it was opened from, for previous
    // and next (STEP4 #8); J and K there are the list's own keys.
    const place = useTaskPlace(taskUUID)


    const handleChangeTask = useCallback(
        (taskUUID: string) => {
            if (isMobile) {
                router.push(`${app_task_path}/${taskUUID}`)
            }
            if (isDesktop) {
                dispatch(
                    openRightPanel({
                        channelUUID: "",
                        chatMessageUUID: "",
                        chatUUID: "",
                        postUUID: "",
                        taskUUID: taskUUID,
                        groupUUID: "",
                        docUUID:""
                    }),
                )
            }
        },
        [isMobile, isDesktop, router, dispatch],
    )
    // A new type shows at once in the panel, and the lists catch up.
    const taskInfoKey = taskUUID ? `${GetEndpointUrl.GetTaskInfo}/${taskUUID}` : ""
    const showType = useCallback(
        (t: TaskWorkType | undefined) => {
            patchCached<TaskInfoRawInterface>(taskInfoKey, (d) => (d?.data ? { ...d, data: { ...d.data, task_work_type: t } } : d))
            revalidateTaskListsDebounced(800)
        },
        [taskInfoKey, revalidateTaskListsDebounced],
    )

    // WA2b: the panel's lock follows at once, the lists on their next read.
    const showRestricted = useCallback(
        (restricted: boolean) => {
            patchCached<TaskInfoRawInterface>(taskInfoKey, (d) => (d?.data ? { ...d, data: { ...d.data, task_restricted: restricted } } : d))
            revalidateTaskListsDebounced(800)
        },
        [taskInfoKey, revalidateTaskListsDebounced],
    )
    const alwaysIn = useMemo(
        () => [taskInfo.data?.data.task_assignee?.user_uuid, taskInfo.data?.data.task_created_by?.user_uuid].filter((id): id is string => !!id),
        [taskInfo.data?.data.task_assignee?.user_uuid, taskInfo.data?.data.task_created_by?.user_uuid],
    )

    const updateTaskName = useCallback(
        (name: string, id: string) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!name?.trim() || !id || !projectUUID) return Promise.resolve()
            // The name it keeps if refused: the panel's task's, or a subtask's own (renamed in its row).
            const kept = (id === taskUUID ? taskInfo.data?.data.task_name : taskSubTasks.find((t) => t.task_uuid === id)?.task_name)?.trim()

            return post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskName,
                    // Not quiet: the title's tick claims a refusal while it is on screen to say it ("Not saved ·
                    // Retry", hooks/useAutosave), so the shared toast stays out; one refused after the panel closed is
                    // the toast's to say (HOUSE-1, 9 Dec). It was quiet (OWN_ERRORS) while the title was on screen
                    // (DESIGN-REVIEWER-1), since the Offline Store's interceptor toasted before the claim; that
                    // rename, refused once the panel had closed, was said nowhere.
                    // That toast is then its only report, so it names what didn't happen: with the server's own
                    // answer it read "Something went wrong", naming nothing (DESIGN-REVIEWER-10, HOUSE-2, 9 Dec).
                    failureTitle: kept ? `Couldn't rename “${kept}”` : "Couldn't rename the task",
                    payload: {
                        task_uuid: id,
                        task_name: name.trim(),
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    const named = name.trim()
                    dispatch(updateTaskNameInTaskList({taskId: id, value: named}))
                    optimisticUpdateTask({ task_uuid: id, task_name: named }, projectUUID)
                    // And the task as the panel read it (CODE-REVIEWER-900's O1): the title's saved name is the server's
                    // after each rename, not the one the panel opened with, so a re-read can't leave them apart, the
                    // field has nothing to undo, and an emptied title comes back to this name.
                    patchCached<TaskInfoRawInterface>(`${GetEndpointUrl.GetTaskInfo}/${id}`, (d) =>
                        d?.data && d.data.task_name !== named ? { ...d, data: { ...d.data, task_name: named } } : d,
                    )
                    // No list revalidation needed: name changes don't affect
                    // kanban columns or filter visibility.  Optimistic update
                    // is sufficient for all views.
                })
        },
        [post, taskInfo.data?.data.task_project.project_uuid, taskUUID, taskInfo.data?.data.task_name, taskSubTasks, dispatch, optimisticUpdateTask],
    )

    const updateTaskStatus = useCallback(
        (status: string, id: string, patch: TaskStatusFields) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!status || !id || !projectUUID) return Promise.resolve()

            return post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskStatus,
                    payload: {
                        task_status: status,
                        task_uuid: id,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    dispatch(updateTaskStatusInTaskList({taskId: id, value: status, patch}))
                    optimisticUpdateTask({ task_uuid: id, ...patch }, projectUUID)
                    // Status affects kanban columns — debounce so rapid clicks
                    // (e.g. todo → in_progress → done) batch into one sweep.
                    revalidateTaskListsDebounced(1500)
                })
        },
        [post, taskInfo.data?.data.task_project.project_uuid, dispatch, optimisticUpdateTask, revalidateTaskListsDebounced],
    )

    const updateTaskPriority = useCallback(
        (priority: string) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!projectUUID) return Promise.resolve()

            return post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskPriority,
                    payload: {
                        task_priority: priority,
                        task_uuid: taskUUID,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    dispatch(updateTaskPriorityInTaskList({taskId: taskUUID, value: priority}))
                    optimisticUpdateTask({ task_uuid: taskUUID, task_priority: priority }, projectUUID)
                    // No list revalidation: priority doesn't affect columns or filters.
                })
        },
        [post, taskUUID, taskInfo.data?.data.task_project.project_uuid, dispatch, optimisticUpdateTask],
    )

    const updateTaskLabel = useCallback(
        (label: string) => {
            const trimmedLabel = label.trim()

            // The label holds the task's tags ("frontend, needs review"); the
            // picker sends them joined the way the server keeps them.
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (
                !plan ||
                !projectUUID ||
                trimmedLabel === CONSTANTS.LABEL_PLACEHOLDER
            ) {
                return
            }

            // Only when it differs from what the server has. The cached task
            // isn't patched after a save, so its label would still be the old
            // one: changing the tags and then changing them back sent nothing.
            if (trimmedLabel === savedLabel.current) {
                return
            }

            // A refused save puts back the tags the server has (PTC-2).
            void optimistic({
                key: `task:${taskUUID}:label`,
                apply: () => {},
                revert: () => setTaskLabel(savedLabel.current),
                commit: () => post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskLabel,
                    payload: {
                        task_label: trimmedLabel,
                        task_uuid: taskUUID,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    savedLabel.current = trimmedLabel
                    dispatch(updateTaskLabelInTaskList({taskId: taskUUID, value: trimmedLabel}))
                    optimisticUpdateTask({ task_uuid: taskUUID, task_label: trimmedLabel }, projectUUID)
                    // No list revalidation: label doesn't affect columns or filters.
                }),
            })
        },
        [plan, post, taskUUID, taskInfo.data?.data.task_project.project_uuid, dispatch, optimisticUpdateTask],
    )

    const updateTaskStartDate = useCallback(
        (date: Date | undefined, id: string) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!id || !projectUUID) return Promise.resolve()

            const startDate = date ? date.toISOString() : ""
            return post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskStartDate,
                    payload: {
                        task_uuid: id,
                        task_start_date: startDate,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    dispatch(updateTaskStartDateInTaskList({
                        taskId: id,
                        value: startDate
                    }))
                    // The board, the list and the timeline show it at once; no
                    // refetch, as a start date moves no card between columns.
                    optimisticUpdateTask({ task_uuid: id, task_start_date: startDate }, projectUUID)
                })
        },
        [post, taskInfo.data?.data.task_project.project_uuid, dispatch, optimisticUpdateTask],
    )

    const updateTaskDueDate = useCallback(
        (date: Date | undefined, id: string) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!id || !projectUUID) return Promise.resolve()

            const dueDate =  date ? date.toISOString() : ""
            return post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskDueDate,
                    payload: {
                        task_uuid: id,
                        task_due_date: dueDate,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    dispatch(updateTaskDueDateInTaskList({
                        taskId: id,
                        value: dueDate
                    }))
                    // The board, the list and the timeline show it at once; no
                    // refetch, as a due date moves no card between columns.
                    optimisticUpdateTask({ task_uuid: id, task_due_date: dueDate }, projectUUID)
                })
        },
        [post, taskInfo.data?.data.task_project.project_uuid, dispatch, optimisticUpdateTask],
    )

    const updateTaskAssignee = useCallback(
        (
            userInfo: UserProfileDataInterface | undefined,
            id: string,
            before: UserProfileDataInterface | undefined,
            /** Where else it shows: a subtask's row in this panel. */
            alsoShow?: (who: UserProfileDataInterface | undefined) => void,
        ) => {
            const projectUUID = taskInfo.data?.data.task_project.project_uuid
            if (!id || !projectUUID) return Promise.resolve()

            // Shown on every list, board and this panel at once; put back on
            // all of them if the server refuses it (the lists kept the new
            // assignee: PTC-2).
            const show = (who: UserProfileDataInterface | undefined) => {
                alsoShow?.(who)
                dispatch(updateTaskAssigneeInTaskList({ assignee: who, taskId: id }))
                optimisticUpdateTask({ task_uuid: id, task_assignee: who }, projectUUID)
                if (id === taskUUID) {
                    patchCached<TaskInfoRawInterface>(`${GetEndpointUrl.GetTaskInfo}/${taskUUID}`, (d) => ({ ...d, data: { ...d.data, task_assignee: who } }))
                }
            }
            return optimistic({
                key: `task:${id}:assignee`,
                apply: () => show(userInfo),
                revert: () => show(before),
                commit: () => post
                .makeRequest<CreateTaskInterface>({
                    apiEndpoint: PostEndpointUrl.UpdateTaskAssignee,
                    payload: {
                        task_assignee_uuid: userInfo?.user_uuid,
                        task_uuid: id,
                        task_project_uuid: projectUUID,
                    },
                })
                .then(() => {
                    // Assignee affects "my tasks" views — debounce so rapid
                    // re-assignments batch into one sweep.
                    revalidateTaskListsDebounced(2000)
                }),
            })
        },
        [post, taskInfo.data?.data.task_project.project_uuid, taskUUID, dispatch, optimisticUpdateTask, revalidateTaskListsDebounced],
    )

    const handleUndeleteTask = useCallback(() => {
        post
            .makeRequest<CreateTaskInterface>({
                apiEndpoint: PostEndpointUrl.UnArchiveTask,
                payload: {
                    task_uuid: taskUUID,
                },
            })
            .then(() => {
                setTaskIsDeleted(false)
                optimisticUpdateTask({ task_uuid: taskUUID }, taskInfo.data!.data.task_project.project_uuid)
                // Undelete changes list visibility (task re-appears).
                revalidateTaskListsDebounced(500)
            })
    }, [post, taskUUID, taskInfo, optimisticUpdateTask, revalidateTaskListsDebounced])

    const addAttachmentsToTask = useCallback(() => {
        if (!taskInputState?.filesUploaded?.length || !taskInfo.data?.data.task_project.project_uuid) return

        post
            .makeRequest<CreateTaskInterface>({
                apiEndpoint: PostEndpointUrl.AddAttachmentToTask,
                payload: {
                    task_uuid: taskUUID,
                    task_project_uuid: taskInfo.data.data.task_project.project_uuid,
                    task_attachments: taskInputState.filesUploaded,
                },
            })
            .then(() => {

                setTaskAttachments(prevItems => [...prevItems, ...taskInputState.filesUploaded]);
                dispatch(clearTaskInfoInputState({ taskUUID }))
            })
    }, [taskInputState, taskUUID, post, taskInfo, dispatch])

    const handleTaskFileUpload = useCallback(
        (e: React.ChangeEvent<HTMLInputElement>) => {
            if (!content || !taskInfo.data?.data.task_project.project_uuid) return

            const files = e.target.files
            if (!files?.length) return

            uploadFile.makeRequestToUploadToTask(files, taskUUID, taskInfo.data.data.task_project.project_uuid).then(() => {
                if (fileTaskInputRef.current) {
                    fileTaskInputRef.current.value = ""
                }
            })
        },
        [content, uploadFile, taskUUID, taskInfo.data?.data.task_project.project_uuid],
    )

    const openCommentFiles = useCallback(() => dispatch(openUI({ key: 'taskCommentFileUpload' })), [dispatch])

    const handleAttachmentIconClick = useCallback(
        (attachmentMedia: AttachmentMediaReq) => {
            if (!taskInfo.data?.data.task_attachments) return

            dispatch(
                openUI({
                    key: 'attachmentLightbox',
                    data: {
                        allMedia: taskInfo.data.data.task_attachments,
                        media: attachmentMedia,
                        mediaGetUrl: `${GetEndpointUrl.GetProjectMedia}/${taskInfo.data.data.task_project.project_uuid}`,
                    }
                }),
            )
        },
        [taskInfo.data, dispatch],
    )

    const deleteTaskAttachment = useCallback(
        (key: string) => {
            post
                .makeRequest<RemoveTaskAttachmentInterface>({
                    apiEndpoint: PostEndpointUrl.RemoveTaskAttachment,
                    payload: {
                        task_uuid: taskUUID,
                        attachment_obj_key: key,
                    },
                })
                .then(() => {
                    setTaskAttachments(prevItems =>
                        prevItems.filter(item => item.attachment_uuid !== key)
                    );
                })
        },
        [post, taskUUID],
    )

    const removeTaskPreviewFile = useCallback(
        (key: string) => {
            dispatch(deleteTaskInfoPreviewFiles({ key, taskUUID }))
            dispatch(removeTaskInfoUploadedFiles({ key, taskUUID }))
        },
        [dispatch, taskUUID],
    )

    const handleCreateSubtask = useCallback(
        (subtaskData: NewSubTaskDraft) => {
            if (!taskInfo.data?.data.task_project.project_uuid) return

            const postBody: CreateTaskInterface = {
                task_project_uuid: taskInfo.data.data.task_project.project_uuid,
                task_uuid: taskUUID,
                task_assignee_uuid: subtaskData.task_assignee?.user_uuid,
                task_name: subtaskData.task_name,
            }

            if (subtaskData.task_start_date) {
                postBody.task_start_date = subtaskData.task_start_date.toISOString()
            }
            if (subtaskData.task_due_date) {
                postBody.task_due_date = subtaskData.task_due_date.toISOString()
            }

            post
                .makeRequest<CreateTaskInterface,TaskInfoInterface>({
                    apiEndpoint: PostEndpointUrl.CreateSubTask,
                    payload: postBody,
                })
                .then((res) => {

                    if(res) {
                        setTaskSubTasks(prevItems => [...prevItems, res]);
                    }
                })
        },
        [post, taskUUID, taskInfo],
    )

    // Each answer's comments go to the store once it is drawn, read, kept or
    // written into the cache. The panel drew them from the answer already (the
    // selector's fallback), and the store keeps what it holds of them, so
    // sending them draws nothing more (V-1099). Neither sets state.
    // (Merged, addTaskComments: optimistic and live ones are kept.)
    useEffect(() => {
        if (!answer) return
        dispatch(addTaskComments({taskId: taskUUID, comments: answer.task_comments || []}))
        savedLabel.current = answer.task_label || ""
    }, [answer, dispatch, taskUUID])
    useEffect(() => {
        if (
            taskInputState &&
            taskInputState.filesPreview?.length > 0 &&
            taskInputState.filesPreview.length === taskInputState.filesUploaded.length
        ) {
            addAttachmentsToTask()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [taskInputState, taskUUID])

    // The tags and the name are saved from the person's own changes only, half
    // a second after the last (hooks/useSaveOnEdit): never on mount, never
    // the server's own answer echoed back.
    const saveLabel = useSaveOnEdit(updateTaskLabel, { delay: CONSTANTS.DEBOUNCE_DELAY, key: taskUUID })
    const editLabel = useCallback(
        (label: string) => {
            setTaskLabel(label)
            saveLabel(label)
        },
        [saveLabel],
    )
    // A refused rename puts the saved name back: a subtask's own, in the list.
    const saveName = useSaveOnEdit(
        (name: UpdateTaskName) =>
            changeSubtask(name.taskUUID, "name", { task_name: name.taskName }, () => updateTaskName(name.taskName, name.taskUUID)),
        { delay: CONSTANTS.DEBOUNCE_DELAY, key: taskUUID },
    )
    // The title saves as it is typed (hooks/useAutosave): "Saved" once the
    // server has it; a refused rename keeps what was typed, "Not saved ·
    // Retry", sent again on Enter, blur or Retry. An emptied title is never
    // sent, and left empty the saved name comes back (a new key reads it).
    // Escape undoes the edit: the name as last saved comes back (title.restore).
    const [titleKey, setTitleKey] = useState(0)
    const savedName = taskInfo.data?.data.task_name || ""
    // While the title is on screen its tick is the one report of a refused save (DESIGN-REVIEWER-1, 9 Dec: a
    // toast said it again, over the fields on a phone): useAutosave claims the refusal then (V-397), and the shared
    // toast stays out. A save refused once the panel has moved to another task or closed keeps the request's
    // toast, its only word, the field being gone (HOUSE-1: a quiet request had said that one nowhere).
    const title = useAutosave({
        save: (name: string) => updateTaskName(name, taskUUID),
        saved: savedName,
        same: sameName,
        delay: CONSTANTS.DEBOUNCE_DELAY,
        key: taskUUID,
    })
    const { edit: editTitle, flush: flushTitle } = title
    const onTitle = useCallback((name: string) => editTitle(name.trim() ? name : savedName), [editTitle, savedName])
    const onTitleDone = useCallback(
        (name: string) => {
            flushTitle()
            if (!name.trim()) setTitleKey((k) => k + 1)
        },
        [flushTitle],
    )

    // A status or priority shows at once and is taken back if the server
    // refuses it: after a failed Mark complete the panel stayed Done while
    // the list said In progress, and the page raised an error (PTC-2).
    const handleStatusSelect = useCallback(
        (value: string) => {
            const patch = statusPatch(value, statusOptionsNow(answer?.task_project?.project_uuid))
            const before = statusFields
            void optimistic({
                key: `task:${taskUUID}:status`,
                apply: () => setStatusFields(patch),
                revert: () => setStatusFields(before),
                commit: () => updateTaskStatus(value, taskUUID, patch),
            })
        },
        [taskUUID, updateTaskStatus, answer?.task_project?.project_uuid, statusFields],
    )

    const handlePrioritySelect = useCallback(
        (value: string) => {
            const priority = priorities.find((p) => p.value === value)
            const before = selectedPriority
            void optimistic({
                key: `task:${taskUUID}:priority`,
                apply: () => setSelectedPriority(priority),
                revert: () => setSelectedPriority(before),
                commit: () => updateTaskPriority(value),
            })
        },
        [taskUUID, updateTaskPriority, selectedPriority],
    )

    // The palette acts on this task (linear-28) through the handlers above,
    // so a change made there paints, is checked and is put back as one made
    // here. One offer while the panel is open, read as the palette opens.
    // The actions are made in a chunk of their own (lib/ui/paletteSurfaces):
    // the panel's first load carries this offer alone (app/firstLoad.test.ts),
    // and the chunk is fetched once the page is quiet, so the palette lists
    // them as it opens (DESIGN-BUILD-57). Two panels can be open at once (the
    // page, the right panel, a split pane): the one pressed or focused last
    // offers again, and the palette lists the newest offer alone (CR-127).
    const paletteTask = useRef<Omit<TaskForPalette<UserProfileDataInterface>, "words"> | null>(null)
    // The app's own cache (its SWR provider), where the rows keep what they read.
    const { mutate: rowsCache } = useSWRConfig()
    const offerAgain = useRef(() => {})
    const usedHere = () => offerAgain.current()
    useEffect(() => {
        const task = taskInfo.data?.data
        paletteTask.current = task
            ? {
                  taskUUID,
                  taskKey: task.task_key,
                  taskName: task.task_name,
                  link: taskPageUrl(task.task_key, taskUUID),
                  canEdit,
                  status: selectedStatus?.value,
                  get statusOptions() {
                      return statusOptionsNow(task.task_project?.project_uuid)
                  },
                  onStatus: handleStatusSelect,
                  priority: selectedPriority?.value,
                  priorityOptions: priorities,
                  onPriority: handlePrioritySelect,
                  assigneeUUID: task.task_assignee?.user_uuid,
                  members: projectMembers,
                  aiTeammates,
                  nameOf: displayNameOf,
                  onAssignee: (who) => void updateTaskAssignee(who, taskUUID, task.task_assignee),
                  // Tags, cycle and milestone (H1b): their rows' reads, made as a page opens, and their rows' own changes.
                  tags: () => tagCode().then((m) => m.tagChoices(rowsCache, task.task_project.project_uuid, taskLabel)),
                  onTag: (tag) => void tagCode().then((m) => editLabel(m.toggledLabel(taskLabel, tag))),
                  cycles: () => cycleCode().then((m) => m.cycleChoices(rowsCache, taskUUID, task.task_project.project_uuid)),
                  onCycle: (id) => void cycleCode().then((m) => m.pickCycleFor(rowsCache, taskUUID, task.task_project.project_uuid, id)),
                  milestones: () => milestoneCode().then((m) => m.milestoneChoices(rowsCache, taskUUID, task.task_project.project_uuid)),
                  onMilestone: (id) => void milestoneCode().then((m) => m.pickMilestoneFor(rowsCache, taskUUID, task.task_project.project_uuid, id)),
                  copy: (text, message) => void copyToClipboard(text, message),
                  // I: the person themself, when they are one of the project's people (whom the picker lists).
                  take: (() => {
                      const me = projectMembers.find((m) => m.user_uuid === selfProfile.data?.data?.user_uuid)
                      return me ? () => void updateTaskAssignee(me, taskUUID, task.task_assignee) : undefined
                  })(),
                  onDelete: canDelete ? handleDeleteTask : undefined,
              }
            : null
    })
    // The Work Commands' keys on this task, from wherever it was opened (a doc's embed, a chat's card): each opens
    // its entry of the offer above (components/rightPanel/taskPanelKeys, in the list's keys' chunk: fetched as the
    // panel opens, a press before it held, lib/work/workCode onCommandKeys). Bound to the root that is drawn: a failed
    // read draws none (cantOpen, below), and Try again draws a new one, so the keys follow it (a callback ref: it binds
    // as its root is drawn and its cleanup unbinds as that root goes, with no state, so binding draws the panel no
    // extra time: components/rightPanel/taskPanelPasses.test).
    const panelRoot = useCallback((root: HTMLDivElement | null) => {
        if (!root) return
        let keys: ((e: KeyboardEvent) => void) | undefined
        return onCommandKeys(window, (code, e) => (keys ??= code.taskPanelKeys(root))(e))
    }, [])
    useEffect(() => {
        const offer = () =>
            offerPaletteEntries({
                id: "task",
                group: "This task",
                lead: true,
                load: loadTaskActions,
                entries: ([code, words]) => (paletteTask.current ? code.taskPaletteEntries({ ...paletteTask.current, words: words.PALETTE_WORDS }) : []),
            })
        let stop = offer()
        offerAgain.current = () => {
            stop()
            stop = offer()
        }
        const cancel = runWhenQuiet([loadTaskActions])
        return () => {
            cancel()
            stop()
        }
    }, [])

    // A subtask's own change shows in the list of subtasks at once, and is
    // taken back there if the server refuses it.
    const changeSubtask = useCallback(
        (id: string, field: string, patch: Partial<TaskInfoInterface>, commit: () => Promise<unknown>) => {
            const before = taskSubTasks.find((t) => t.task_uuid === id)
            if (!before) return
            const was = Object.fromEntries(Object.keys(patch).map((k) => [k, before[k as keyof TaskInfoInterface]])) as Partial<TaskInfoInterface>
            const set = (p: Partial<TaskInfoInterface>) =>
                setTaskSubTasks((prev) => prev.map((t) => (t.task_uuid === id ? { ...t, ...p } : t)))
            void optimistic({ key: `task:${id}:${field}`, apply: () => set(patch), revert: () => set(was), commit })
        },
        [taskSubTasks],
    )


    const createOrUpdateCommentReaction = (emojiId:string, reactionId:string, commentId:string, commentIdx: number) => {
        post.makeRequest<CreateOrUpdateCommentReaction, CreateOrUpdateCommentReaction>({apiEndpoint: PostEndpointUrl.CreateOrUpdateTaskCommentReaction,
            payload :{
                comment_id: commentId,
                reaction_emoji_id: emojiId,
                reaction_dgraph_id: reactionId
            }})
            .then((res)=>{


                if(reactionId) {
                    dispatch(updateTaskCommentReaction({commentIndex: commentIdx, reactionId, emojiId, taskId: taskUUID}))
                } else if (res?.reaction_dgraph_id && selfProfile.data?.data){
                    dispatch(createTaskCommentReaction({taskId:taskUUID, commentIndex: commentIdx, reactionId: res?.reaction_dgraph_id, emojiId, addedBy: selfProfile.data?.data}))
                }
            })
    }

    const removeCommentReaction = (reactionId:string, commentId: string, commentIdx: number) => {

        post.makeRequest<CreateOrUpdateCommentReaction>({apiEndpoint: PostEndpointUrl.RemoveTaskCommentReaction,
            payload :{
                comment_id: commentId,
                reaction_dgraph_id: reactionId
            }})
            .then(()=>{

                dispatch(removeTaskCommentReaction({commentIndex: commentIdx, reactionId, taskId: taskUUID}))

            })
    }

    const executeDeleteTaskComment = ( commentIndex: number, commentUUID: string) => {

        post.makeRequest<CreateTaskCommentInterface>({
            apiEndpoint: PostEndpointUrl.RemoveTaskComment,
            payload: {
                task_uuid: taskUUID,
                task_comment_uuid: commentUUID,
            },
            showToast: true
        })
            .then(() => {
                dispatch(removeTaskComment({taskId: taskUUID, commentIndex}))
                // dispatch(updateTaskMessageReplyDecrement({messageId: rightPanelState.data.chatMessageUUID, chatId: rightPanelState.data.chatUUID, comment: {comment_uuid: commentUUID, comment_text: ''}}))
            })

    }

    const handleDeleteTaskComment = (commentUUID: string, commentIndex: number) => {

        if(!commentUUID) return

        setTimeout(() => {
            dispatch(openUI({
                key: 'confirmAlert',
                data: {
                    title: "Delete this comment?",
                    description: "It's removed from the task for everyone. This can't be undone.",
                    confirmText: "Delete comment",
                    destructive: true,
                    onConfirm: ()=>{executeDeleteTaskComment(commentIndex, commentUUID)}
                }
            }));
        }, 500);


    }

    const handleUpdateTaskComment = ( commentUUID: string, commentHTMLText: string, commentIndex: number) => {

        const trimmedHtml = removeEmptyPTags(commentHTMLText)
        if (!trimmedHtml) return

        post.makeRequest<CreateTaskCommentInterface>({
            apiEndpoint: PostEndpointUrl.UpdateTaskComment,
            payload: {
                task_uuid: taskUUID,
                task_comment_uuid: commentUUID,
                task_comment_body: trimmedHtml,
            },
            showToast: true
        })
            .then((res)=>{

                if(res) {
                    dispatch(updateTaskComment({
                        commentIndex: commentIndex,
                        taskId: taskUUID,
                        htmlText: trimmedHtml,
                    }))
                }

            })
    }

    // Deleted with Undo, as everywhere (hooks/useDeleteTasks); the banner
    // under the header stays for whoever comes back to it.
    const deleteTasks = useDeleteTasks(taskInfo.data?.data.task_project?.project_uuid)
    const handleDeleteTask = useCallback(() => {
        const task = taskInfo.data?.data
        if (!task) return
        void deleteTasks([task]).then((r) => {
            if (r.done.length > 0) setTaskIsDeleted(true)
        })
    }, [taskInfo.data?.data, deleteTasks])

    // The header and title paint with the task's answer, all under the title
    // once that frame has (fluid-18); no spacer, so nothing painted moves.
    const settled = useAfterPaint(!!taskInfo.data)

    const hasGitHub = !!(taskInfo.data?.data?.task_github_issue_url || taskInfo.data?.data?.task_github_pr_url || taskInfo.data?.data?.task_github_branch)
    const streamOptions = useMemo(
        () => [
            { value: "all" as const, label: "All" },
            { value: "comments" as const, label: taskCommentState.length ? `Comments ${taskCommentState.length}` : "Comments" },
            { value: "history" as const, label: "History" },
            ...(hasGitHub ? [{ value: "github" as const, label: "GitHub" }] : []),
        ],
        [taskCommentState.length, hasGitHub],
    )

    // A comment's "Add as a request" starts on this task (linear-25, lib/customers/source).
    const taskName = taskInfo.data?.data?.task_name ?? ""
    const requestTask = useMemo(() => (taskUUID ? { uuid: taskUUID, name: taskName } : null), [taskUUID, taskName])

    // A run of comments, drawn by the comments' own list with their real
    // indexes, so reacting, editing and deleting reach the right one.
    const renderComments = (start: number, end: number) => (
        <RequestTask.Provider value={requestTask}>
        <CommentsList
            comments={start === 0 && end === taskCommentState.length ? taskCommentState : taskCommentState.slice(start, end)}
            removeReaction={(reactionId, commentId, idx) => removeCommentReaction(reactionId, commentId, idx + start)}
            addOrUpdateReaction={(emojiId, reactionId, commentId, idx) => createOrUpdateCommentReaction(emojiId, reactionId, commentId, idx + start)}
            removeComment={(id, idx) => handleDeleteTaskComment(id, idx + start)}
            updateComment={(id, body, idx) => handleUpdateTaskComment(id, body, idx + start)}
            getMediaURL={`${GetEndpointUrl.GetProjectMedia}/${taskInfo.data?.data.task_project.project_uuid}`}
            canReact={canComment}
        />
        </RequestTask.Provider>
    )

    // The panel's shape, not a spinner: it fills in place (taskPanelSkeleton).
    if(taskInfo.isLoading) return <TaskPanelSkeleton />

    // A task that isn't there for this person says so, with the way back: an id that names nothing, a task deleted
    // for good and one in a project they aren't in all answer 404, and only a failed read offers Try again (PTC-4).
    // A page of its history that answers so (deleted, or they left its project, while open) is the same answer.
    const cantOpen = !taskInfo.data?.data && taskInfo.isError ? taskInfo.isError : historyCantOpen?.task === taskUUID ? historyCantOpen.error : undefined
    if (cantOpen) {
        return (
            <div className="flex h-full flex-col">
                <LoadFailureState
                    error={cantOpen}
                    noun="task"
                    onRetry={() => void taskInfo.mutate()}
                    back={onPage ? { label: "Back to My Tasks", href: app_my_task_path } : isDesktop ? { label: "Close", onClick: () => dispatch(closeRightPanel()) } : undefined}
                    goneDetail="If someone sent you the link, it may be in a project you're not in, or kept to a few people."
                    noAccessDetail="It's in a project you're not in. Ask one of the project's admins to add you."
                    className="m-auto pt-0"
                />
            </div>
        )
    }

    const projectUUID = taskInfo.data?.data.task_project?.project_uuid || ""
    const isDone = selectedStatus?.category === CONSTANTS.STATUS_DONE

    return (
        <div ref={panelRoot} className="flex flex-col h-full" data-task-panel="" onPointerDownCapture={usedHere} onFocusCapture={usedHere}>
            <div>
                <RightPanelTaskHeader
                    isAdmin={canEdit}
                    canDelete={canDelete}
                    canSetStatus={may(canSetStatus)}
                    canMarkComplete={canMarkComplete}
                    onMarkComplete={() => handleStatusSelect(CONSTANTS.STATUS_DONE)}
                    onReopen={() => handleStatusSelect("todo")}
                    onDeleteTask={handleDeleteTask}
                    taskUUID={taskUUID}
                    taskName={taskInfo.data?.data.task_name}
                    projectName={taskInfo.data?.data.task_project?.project_name}
                    projectUUID={projectUUID}
                    scrolled={scrolled}
                    onPage={onPage}
                    deleted={taskIsDeleted}
                    parent={parentTask && isTaskThere(parentTask) ? (parentTask.task_hidden ? { name: HIDDEN_TASK_NAME } : { name: parentTask.task_name, onOpen: () => handleChangeTask(parentTask.task_uuid) }) : undefined}
                    taskKey={taskInfo.data?.data.task_key}
                    place={place}
                    onOpenTask={handleChangeTask}
                    hasGitHubLink={!!(taskInfo.data?.data.task_github_issue_url || taskInfo.data?.data.task_github_pr_url || taskInfo.data?.data.task_github_branch)}
                />
                {taskIsDeleted && (
                    // A danger-tint strip, not a solid red bar (W28).
                    <div data-task-deleted="" className="flex h-10 items-center justify-between gap-2 bg-destructive/10 pl-5 pr-2.5 text-ui-sm text-danger-ink">
                        <span className="flex items-center gap-2">
                            <Trash2 className="h-3.5 w-3.5" />
                            This task is deleted
                        </span>
                        {canDelete && (
                            <Button data-tone="danger" variant="ghost" size="sm" onClick={handleUndeleteTask} className="h-7 text-danger-ink hover:text-danger-ink">
                                Undelete
                            </Button>
                        )}
                    </div>
                )}
                {partial && (
                    <div data-task-partial="" role="status" className="flex items-start gap-2 border-b bg-muted/40 px-5 py-2.5 text-ui-sm text-ink-3">
                        <WifiOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                        <span>Offline, this is what this device kept of the task. Its comments, sub-tasks and history load once you&apos;re back online.</span>
                    </div>
                )}
            </div>

            <div
                className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden"
                onScroll={(e) => {
                    const past = e.currentTarget.scrollTop > 0
                    if (past !== scrolled) setScrolled(past)
                }}
            >
                {/* On the full page (W37) the body is two columns: the work on the
                    left, the properties as a sticky 280px rail on the right. */}
                <div
                    data-task-body={onPage ? "page" : "panel"}
                    className={cn(
                        "px-6 pb-6 pt-[18px]",
                        onPage && cn(PAGE_COLUMNS, "lg:pt-8 lg:[&>*]:col-start-1"),
                        // A phone reads the title, then what the task is, then its properties (design-23).
                        "max-sm:flex max-sm:flex-col",
                    )}
                    style={entranceStyle(entrance, "body")}
                >

                    {/* The title: title-2, edited in place, a hover ground behind it (W29).
                        Read only, it is text in the title's ink, not a disabled field's ink-3.
                        In the phone's sheet it names the sheet (V-111). */}
                    <OverlaySheetTitle
                        className={cn("relative -mx-1 mb-4 rounded-md max-sm:order-[-2]", content && "transition-colors hover:bg-hover focus-within:bg-transparent")}
                        style={entranceStyle(entrance, "title")}
                        // In the margin under the title, and no part of the sheet's name.
                        after={content ? <div className="absolute left-1 top-full flex h-4 items-center"><AutosaveTick status={title.status} onRetry={flushTitle} /></div> : undefined}
                    >
                        {content ? (
                            <ResizeableTextInput
                                key={titleKey}
                                aria-label="Task name"
                                content={savedName}
                                textUpdate={onTitle}
                                onCommit={onTitleDone}
                                restore={title.restore}
                                className="!min-h-0 !border-0 !bg-transparent !px-1 !py-0.5 !text-title-2 !shadow-none"
                            />
                        ) : (
                            <p className="whitespace-pre-wrap break-words px-1 py-0.5 text-title-2">{taskInfo.data?.data.task_name}</p>
                        )}
                    </OverlaySheetTitle>

                    {/* All of it a frame later (a phone puts the description first). */}
                    {settled && (<>
                    <TaskApprovalCard taskUUID={taskUUID} members={projectMembers} status={selectedStatus} />

                    {/* The six properties that always show, then the rest (W29). */}
                    <div
                        data-task-properties=""
                        className={cn("mb-6", onPage && "lg:sticky lg:top-6 lg:!col-start-2 lg:row-[1/span_40] lg:mb-0 lg:self-start lg:rounded-lg lg:bg-raised lg:p-4 lg:shadow-e1")}
                    >
                    <ProjectStatuses projectUUID={projectUUID}>
                        {(statusOptions) => (
                            <TaskStatusPriorityControl
                                isAdmin={plan}
                                canSetStatus={may(canSetStatus)}
                                selectedStatus={statusFields.task_status ? statusOptionOf(statusFields, statusOptions) : undefined}
                                statusOptions={statusOptions}
                                selectedPriority={selectedPriority}
                                onSelectStatus={handleStatusSelect}
                                onSelectPriority={handlePrioritySelect}
                                onManageStatuses={access.manage && projectUUID ? () => setManagingStatuses(true) : undefined}
                            />
                        )}
                    </ProjectStatuses>
                    {access.manage && projectUUID && managingStatuses && (
                        <Suspense fallback={null}>
                            <ProjectStatusesDialog
                                projectId={projectUUID}
                                open={managingStatuses}
                                onOpenChange={setManagingStatuses}
                            />
                        </Suspense>
                    )}
                    {projectUUID && (
                        <TaskTypeField
                            taskUUID={taskUUID}
                            projectUUID={projectUUID}
                            type={taskInfo.data?.data.task_work_type}
                            canEdit={canEdit && !taskIsDeleted}
                            onChanged={showType}
                        />
                    )}
                    {projectUUID && !epicTask && !subTask && (
                        <TaskEpicField taskUUID={taskUUID} projectUUID={projectUUID} epic={parentTask && isEpic(parentTask) ? parentTask : null} canEdit={canEdit && !taskIsDeleted} />
                    )}

                    <TaskAssigneePicker
                        isAdmin={may(canSetAssignee)}
                        label="Assignee"
                        members={projectMembers}
                        assignee={taskInfo.data?.data.task_assignee}
                        onChange={(uid) => void updateTaskAssignee(uid, taskUUID, taskInfo.data?.data.task_assignee)}
                        aiTeammates={aiTeammates}
                    />

                    <DatesProperty
                        isAdmin={may(canSetDates)}
                        start={startDate}
                        due={dueDate}
                        done={isDone}
                        sla={taskInfo.data?.data?.task_sla && <SlaChip sla={taskInfo.data.data.task_sla} hidden={taskInfo.data.data.task_hidden} done={isDone} className="ml-1" />}
                        onStart={(d) => {
                            const before = startDate
                            void optimistic({ key: `task:${taskUUID}:start`, apply: () => setStartDate(d), revert: () => setStartDate(before), commit: () => updateTaskStartDate(d, taskUUID) })
                        }}
                        onDue={(d) => {
                            const before = dueDate
                            void optimistic({ key: `task:${taskUUID}:due`, apply: () => setDueDate(d), revert: () => setDueDate(before), commit: () => updateTaskDueDate(d, taskUUID) })
                        }}
                    />
                    {projectUUID && (
                        <TaskLoggedTime taskUUID={taskUUID}>
                            {(loggedSeconds) => (
                                <TaskEstimateField
                                    taskUUID={taskUUID}
                                    projectUUID={projectUUID}
                                    minutes={taskInfo.data?.data.task_estimate_minutes}
                                    loggedSeconds={loggedSeconds}
                                    canEdit={plan}
                                />
                            )}
                        </TaskLoggedTime>
                    )}
                    {projectUUID && (
                        <TaskPointsRow taskUUID={taskUUID} projectUUID={projectUUID} points={taskInfo.data?.data.task_estimate_points} canEdit={plan} />
                    )}
                    {/* Tags: chips for everyone, the picker for whoever can edit. */}
                    {(plan || taskLabel.trim() !== "") && (
                        <div className={propertyRow()} data-property="labels">
                            <span className={propertyLabel}>Labels</span>
                            <div className="min-w-0">
                                <tagPicker.Part projectId={projectUUID} label={taskLabel} canEdit={plan} onChange={editLabel} />
                            </div>
                        </div>
                    )}
                    {projectUUID && !taskIsDeleted && (taskInfo.data?.data.task_restricted || taskInfo.data?.data.task_access?.restrict) && (
                        <Suspense fallback={<div className="h-8" />}>
                        <TaskVisibilityRow
                            taskUUID={taskUUID}
                            taskName={taskInfo.data?.data.task_name || ""}
                            restricted={!!taskInfo.data?.data.task_restricted}
                            canChange={!!taskInfo.data?.data.task_access?.restrict}
                            members={projectMembers}
                            alwaysIn={alwaysIn}
                            onChanged={showRestricted}
                            onOpenTask={handleChangeTask}
                        />
                        </Suspense>
                    )}
                    {projectUUID && <TaskTimeSection taskUUID={taskUUID} estimateMinutes={taskInfo.data?.data.task_estimate_minutes} />}

                    <MoreFields>
                        <TaskRepeatField
                            taskUUID={taskUUID}
                            isAdmin={canEdit && may(canSetDates)}
                            isSubtask={subTask}
                            dueDate={dueDate}
                        />
                        <TaskCycleField taskUUID={taskUUID} projectId={projectUUID} isAdmin={plan} />
                        <TaskReleaseField taskUUID={taskUUID} projectId={projectUUID} http={axiosInstance} toast={toast} />
                        <TaskMilestoneField taskUUID={taskUUID} projectId={projectUUID} canEdit={plan} />
                        {projectUUID && (
                            <TaskFieldsSection
                                key={taskUUID}
                                taskUUID={taskUUID}
                                projectUUID={projectUUID}
                                values={taskInfo.data?.data.task_fields}
                                canEdit={may(canSetFields)}
                                members={projectMembers}
                            />
                        )}
                        <TaskClientReview taskUUID={taskUUID} />
                    </MoreFields>
                    </div>

                    {/* Its own component: typing renders the editor, not the panel. */}
                    <div className="max-sm:order-[-1] max-sm:mb-5">
                        <TaskDescription
                            taskUUID={taskUUID}
                            projectUUID={taskInfo.data?.data.task_project?.project_uuid || ""}
                            html={taskInfo.data?.data.task_description || ""}
                            canEdit={content}
                        />
                    </div>

                    {/* An epic's tasks show their own statuses (J-H). */}
                    <ProjectStatuses projectUUID={epicTask ? projectUUID : undefined}>
                        {(statusOptions) => (
                            <SubtasksSection
                                isAdmin={canEdit}
                                restricted={!!taskInfo.data?.data.task_restricted}
                                subtasks={taskSubTasks}
                                projectMembers={projectMembers}
                                onToggleStatus={(id, newStatus) => {
                                        const patch = statusPatch(newStatus, statusOptionsNow(projectUUID))
                                        changeSubtask(id, "status", patch, () => updateTaskStatus(newStatus, id, patch))
                                    }
                                }
                                onRename={(id, name) => saveName({ taskName: name, taskUUID: id })}
                                onDropRename={(id) => saveName.cancel((name) => name.taskUUID === id)}
                                onUpdateStart={(id, d) => changeSubtask(id, "start", { task_start_date: d?.toISOString() || "" }, () => updateTaskStartDate(d, id))}
                                onUpdateDue={(id, d) => changeSubtask(id, "due", { task_due_date: d?.toISOString() || "" }, () => updateTaskDueDate(d, id))}
                                onUpdateAssignee={(id, userInfo) => {
                                        const before = taskSubTasks.find((t) => t.task_uuid === id)?.task_assignee
                                        void updateTaskAssignee(userInfo, id, before, (who) =>
                                            setTaskSubTasks((prev) => prev.map((t) => (t.task_uuid === id ? { ...t, task_assignee: who } : t))),
                                        )
                                    }
                                }
                                onOpen={handleChangeTask}
                                onCreateSubtask={handleCreateSubtask}
                                canAdd={canEdit && !subTask}
                                epic={epicTask ? statusOptions : undefined}
                            />
                        )}
                    </ProjectStatuses>

                    {/* A project's top-level tasks wait on one another, an epic's among them; subtasks are steps inside a task. */}
                    {taskUUID && taskInfo.data?.data.task_project?.project_uuid && !subTask && (
                        <TaskDependencies
                            taskUUID={taskUUID}
                            taskName={taskInfo.data.data.task_name}
                            projectUUID={taskInfo.data.data.task_project.project_uuid}
                            canEdit={canEdit}
                            waitingOn={taskInfo.data.data.task_blocked_by ?? []}
                            blocking={taskInfo.data.data.task_blocks ?? []}
                            onOpen={handleChangeTask}
                        />
                    )}
                    {taskUUID && projectUUID && <TaskLinks taskUUID={taskUUID} projectUUID={projectUUID} canEdit={canEdit && !taskIsDeleted} onOpen={handleChangeTask} />}
                    {taskUUID && projectUUID && <TaskCustomerRequests taskUUID={taskUUID} canAdd={!taskIsDeleted} />}

                    <TaskAttachmentsSection
                        isAdmin={content}
                        attachments={taskAttachments}
                        previewFiles={taskInputState?.filesPreview || []}
                        projectUUID={taskInfo.data?.data.task_project.project_uuid || ""}
                        fileInputRef={fileTaskInputRef}
                        onFileSelect={handleTaskFileUpload}
                        onRemoveAttachment={deleteTaskAttachment}
                        onAttachmentClick={handleAttachmentIconClick}
                        onRemovePreview={removeTaskPreviewFile}
                    />

                    {taskUUID && (
                        <LinkedItemsSection sourceType="task" sourceUUID={taskUUID} canEdit={canEdit} />
                    )}

                    {taskInfo.data?.data && (
                        <div className="mb-4">
                            <TaskGitHubSection
                                task={taskInfo.data.data}
                                isAdmin={canEdit}
                                taskUUID={taskUUID}
                                syncStatus={syncStatus.data?.data}
                                githubConnected={githubConnected}
                                onRetrySync={async () => {
                                    try {
                                        await post.makeRequest({
                                            apiEndpoint: PostEndpointUrl.GitHubRetrySync,
                                            appendToUrl: `/${taskUUID}`,
                                            showToast: true,
                                        })
                                        syncStatus.mutate()
                                    } catch {
                                        // Error toast handled by usePost
                                    }
                                }}
                                onRefresh={async () => {
                                    try {
                                        await post.makeRequest({
                                            apiEndpoint: PostEndpointUrl.GitHubRefresh,
                                            appendToUrl: `/${taskUUID}`,
                                            showToast: true,
                                        })
                                        syncStatus.mutate()
                                        mutate(`${GetEndpointUrl.GetTaskInfo}/${taskUUID}`)
                                    } catch {
                                        // Error toast handled by usePost
                                    }
                                }}
                                onBackfill={async () => {
                                    try {
                                        await post.makeRequest({
                                            apiEndpoint: PostEndpointUrl.GitHubRefresh,
                                            appendToUrl: `/${taskUUID}?backfill=true`,
                                            showToast: true,
                                        })
                                        syncStatus.mutate()
                                        mutate(`${GetEndpointUrl.GetTaskInfo}/${taskUUID}`)
                                    } catch {
                                        // Error toast handled by usePost
                                    }
                                }}
                                onUnlink={async () => {
                                    try {
                                        await post.makeRequest({
                                            apiEndpoint: PostEndpointUrl.GitHubUnlinkTask,
                                            appendToUrl: `/${taskUUID}`,
                                            showToast: true,
                                        })
                                        mutate(`${GetEndpointUrl.GetTaskInfo}/${taskUUID}`)
                                    } catch {
                                        // Error toast handled by usePost
                                    }
                                }}
                                onCreatePR={async () => {
                                    try {
                                        const res = await post.makeRequest<{ title: string; body: string }, { pr_number: number }>({
                                            apiEndpoint: PostEndpointUrl.GitHubCreatePR,
                                            appendToUrl: `/${taskUUID}`,
                                            payload: {
                                                title: taskInfo.data?.data.task_name || "",
                                                body: `Related task: ${window.location.origin}/app/task/${taskUUID}`,
                                            },
                                            showErrorToast: true,
                                        })
                                        toast({ title: "PR Created", description: `Draft PR #${res?.pr_number} created.` })
                                        mutate(`${GetEndpointUrl.GetTaskInfo}/${taskUUID}`)
                                    } catch {
                                        // Error toast handled by usePost
                                    }
                                }}
                                onLinkGitHub={() => dispatch(openUI({ key: 'githubLinkTask', data: { taskId: taskUUID } }))}
                            />
                        </div>
                    )}

                    {/* One stream: comments and history in time order, filtered (W32). */}
                    <section className="mt-8" data-task-stream="">
                        <div className="mb-2 flex items-center justify-between gap-2">
                            <h3 className={panelSection}>Activity</h3>
                            <SegmentedControl
                                aria-label="Show"
                                value={streamFilter}
                                onValueChange={setStreamFilter}
                                options={streamOptions}
                                className="p-0.5"
                                itemClassName="h-6 px-2 text-xs md:h-6"
                            />
                        </div>
                        {taskInfo.isError && !taskInfo.data?.data ? (
                            // Not "no comments yet" on a failed fetch: that invites a
                            // comment onto a thread that may already have one. A
                            // refresh that fails under the task on screen (offline,
                            // say) says nothing: its activity is the one shown.
                            <ErrorState subject="the activity" onRetry={() => void taskInfo.mutate()} className="py-8" />
                        ) : streamFilter === "github" ? (
                            <GitHubActivityTab taskUUID={taskUUID} />
                        ) : streamFilter === "comments" ? (
                            taskCommentState.length ? renderComments(0, taskCommentState.length) : (
                                <p className="py-6 text-center text-ui-sm text-ink-3">No comments yet. Ask a question or share where it stands.</p>
                            )
                        ) : null}
                        <TaskHistoryFeed
                            taskUUID={taskUUID}
                            newest={taskInfo.data?.data?.task_activities}
                            hasMore={taskInfo.data?.data?.task_activity_has_more}
                            show={taskInfo.isError && !taskInfo.data?.data ? undefined : streamFilter === "history" || streamFilter === "all" ? streamFilter : undefined}
                            comments={taskCommentState}
                            renderComments={renderComments}
                            onCantOpen={onHistoryCantOpen}
                        />
                    </section>
                    </>)}
                </div>
            </div>

            {/* An AI teammate working on THIS task, with the control to stop it.
                Sits directly above the composer — the same place a person types a
                correction — and renders nothing when no agent is working. */}
            {settled && (
            <div className="px-4 pb-2 sm:px-6">
                <AgentWorkStrip entityId={taskUUID} revalidateKey={taskCommentState.length} />
            </div>
            )}

            {!settled ? null : !canComment ? <TaskCommentNote frame={onPage ? PAGE_COLUMNS : undefined} later={accessHeldBack(taskUUID, taskInfo.data?.data, partial)} /> : <TaskCommentBox
                taskUUID={taskUUID}
                frame={onPage ? PAGE_COLUMNS : undefined}
                projectUUID={taskInfo.data?.data.task_project.project_uuid || ""}
                onAttachmentClick={openCommentFiles}
                onActionFiles={async (files) => {
                    if (!files?.length || !taskInfo.data?.data.task_project.project_uuid) return;
                    const dt = new DataTransfer();
                    files.forEach(f => dt.items.add(f));
                    await uploadFile.makeRequestToUploadToTaskComment(dt.files, taskInfo.data.data.task_project.project_uuid, taskUUID);
                }}
            />}
        </div>
    )
}
