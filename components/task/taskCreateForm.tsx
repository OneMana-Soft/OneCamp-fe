import { displayNameOf } from "@/lib/personName"
import React, { useEffect, useRef, useState } from "react";
import { useModEnter } from "@/hooks/useModKey";
import { fieldKeyDown } from "@/lib/keys/ime";
import { useProjectsForNewTask } from "@/hooks/useProjectsForNewTask";
import { ProjectsForNewTaskNote } from "@/components/task/ProjectsForNewTaskNote";
import { botSubtitle } from "@/lib/botCopy";
import { priorities } from "@/types/table";
import { useUploadFile } from "@/hooks/useUploadFile";
import { useDispatch, useSelector } from "react-redux";
import { usePost } from "@/hooks/usePost";
import { RootState } from "@/store/store";
import { useFetch, useFetchOnlyOnce } from "@/hooks/useFetch";
import type { UserProfileInterface } from "@/types/user";
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints";
import { useForm, Controller, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { CreateTaskInterface } from "@/types/task";
import { type CreateTaskFormData, createTaskFormSchema } from "@/lib/validation/taskForm";
import { useTaskUpdate } from "@/hooks/useTaskUpdate";
import { taskFromCreate } from "@/lib/tasks/fromCreate";
import { madeOffline } from "@/lib/offline/offlineId";
import {
  clearCreateTaskInputState,
  deleteCreateTaskDialogPreviewFiles,
  removeCreateTaskUploadedFiles,
} from "@/store/slice/createTaskDailogSlice";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { QuietEditor } from "@/components/task/QuietEditor";
import { cn } from "@/lib/utils/helpers/cn";
import { CalendarDays, ChevronDown, GitBranch, MoreHorizontal, Paperclip, Tag, Timer, X } from "@/lib/icons";
import { IdentityMark } from "@/components/ui/graphics/IdentityMark";
import { avatarSeed } from "@/lib/utils/getAvatarColor";
import { ProjectTile } from "@/components/ui/graphics/ProjectTile";
import { PriorityGlyph, StatusGlyph } from "@/components/ui/graphics/glyphs";
import { Switch } from "@/components/ui/switch";
import { PriorityMenuContent, StatusMenuContent, menuSurface } from "@/components/task/StatusMenu";
import { ErrorState } from "@/components/ui/error-state";
import { statusKindOf } from "@/components/task/taskStatusCell";
import { priorityLevel } from "@/lib/tasks/priority";
import { useProjectStatuses } from "@/hooks/useProjectStatuses";
import { splitTags } from "@/lib/tags";
import { formatDuration, parseWorkDuration } from "@/lib/tasks/time";
import { app_task_path } from "@/types/paths";
import { FileTypeIcon } from "@/components/fileIcon/fileTypeIcon";
import { shortDate } from "@/lib/utils/date/shortDate";
import { Calendar } from "@/components/ui/calendar";
import type { TaskDraft } from "@/lib/task/messageToTask";
import { lastTaskProject, rememberTaskProject, startingProject } from "@/lib/task/startingProject";
import { meFirst } from "@/lib/people/meFirst";
import { myTaskAssignee } from "@/lib/task/myTaskAssignee";
import type { PlacedAddress } from "@/lib/task/newTaskAddress";
import { AgentWho, LeftOff, TemplateAsks, TemplateChip, TemplateNote, TypeChip, templateKit, type FieldAnswer } from "@/components/task/taskTemplateChips";
import { toast } from "@/hooks/use-toast";
import { OWN_ERRORS } from "@/lib/axiosInstance";
import type { ProjectType } from "@/lib/work/keysApi";
import type { Filled, Prefill, TaskTemplate, TemplateList } from "@/lib/work/taskTemplates";
import { taskTemplatesPath } from "@/lib/work/taskTemplatesApi";

type TaskCreateFormProps = {
  submitLabel?: string;
  onSuccess?: () => void;
  /** Starting name and description, e.g. drafted from a message. */
  prefill?: TaskDraft;
  /** What a link to a new task names (hooks/useTaskAddress). */
  address?: PlacedAddress;
  /** Called with the new task once the server has made it; triage when it was sent to its project's triage. */
  onCreated?: (task: { taskUUID: string; name: string; triage?: boolean }) => void;
  /** The message the task can be sent to its project's triage from (the chat door): "Send to triage" shows beside
   *  Create where the project picked takes triage, and Create still makes it on the board. */
  sendToTriage?: { kind: "post" | "chat"; id: string };
  /** Shown under the name, e.g. a suggested name; `use` puts one in the field. */
  renderNameHint?: (current: string, use: (name: string) => void) => React.ReactNode;
  /** Assign the task to the person making it, once a project they're in is picked. */
  assignToMe?: boolean;
  /** The project to start with, e.g. the one the person is looking at. */
  defaultProjectId?: string;
  /** Open on the template picker (Alt+C on a project's list; linear-09). */
  pickTemplate?: boolean;
};

// The form's own names for what a template fills (lib/work/taskTemplates Prefill), but the status, which is state.
const FORM_KEYS = {
  name: "task_name",
  description: "task_description",
  priority: "task_priority",
  tags: "task_label",
  assignee: "task_assignee_uuid",
  start: "task_start_date",
  due: "task_due_date",
} as const satisfies Record<Exclude<keyof Prefill, "status">, keyof CreateTaskFormData>;
const FILLS: (keyof Prefill)[] = ["name", "description", "priority", "tags", "status", "assignee", "start", "due"];

const TaskCreateForm: React.FC<TaskCreateFormProps> = ({ submitLabel = "Create task", onSuccess, prefill, address, onCreated, renderNameHint, assignToMe: fromMyTasks, defaultProjectId, pickTemplate, sendToTriage }) => {
  // A link's assignee=me is My Tasks' rule.
  const assignToMe = fromMyTasks || !!address?.toMe;
  const [popOpenProjectName, setPopOpenProjectName] = useState(false);
  const [popOpenUserName, setPopOpenUserName] = useState(false);
  const [popOpenPriority, setPopOpenPriority] = useState(false);
  const [popOpenStatus, setPopOpenStatus] = useState(false);
  const [popOpenDue, setPopOpenDue] = useState(false);
  const [popOpenLabels, setPopOpenLabels] = useState(false);
  const [popOpenEstimate, setPopOpenEstimate] = useState(false);
  const [popOpenMore, setPopOpenMore] = useState(false);
  const [popOpenGitHub, setPopOpenGitHub] = useState(false);
  // What the form holds beyond the schema: the status it starts in, and an
  // estimate, set once the task exists (its own endpoint).
  const [status, setStatus] = useState("todo");
  const [estimate, setEstimate] = useState(address?.estimate ?? "");
  // "Create more" keeps the dialog and its chips for the next task (W36).
  const [createMore, setCreateMore] = useState(false);
  const [created, setCreated] = useState<{ taskUUID: string; name: string; leftOff?: string[] } | null>(null);
  const titleRef = useRef<HTMLInputElement | null>(null);
  
  const uploadFile = useUploadFile();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const saveKeys = useModEnter();
  const dispatch = useDispatch();
  const post = usePost();
  
  // We only read initial state from Redux if needed, but we stop syncing every keystroke back to Redux
  const dialogInputState = useSelector((state: RootState) => state.createTaskDialog.dialogInputState);
  // The projects you may add tasks to, a member's as well as an admin's (UX-PROJECTS-H2).
  const { projects: projectChoices, status: projectsStatus, retry: retryProjects } = useProjectsForNewTask();

  const {
    register,
    handleSubmit,
    control,
    formState: { errors },
    setValue,
    getValues,
    watch,
  } = useForm<CreateTaskFormData>({
    resolver: zodResolver(createTaskFormSchema),
    mode: "onChange",
    defaultValues: {
      task_name: prefill?.name ?? address?.name ?? "",
      task_assignee_uuid: "",
      task_description: prefill?.description ?? address?.description ?? "",
      task_project_uuid: defaultProjectId ?? "",
      task_attachments: [],
      task_due_date: address?.due,
      task_start_date: undefined,
      task_label: address?.tags ?? "",
      // None until one is picked (PROJECTS-14), as Linear's.
      task_priority: address?.priority || "",
    },
  });

  const taskProjectUUID = watch("task_project_uuid");
  const taskAssigneeUUID = watch("task_assignee_uuid");

  // The project picked, as the latest list has it: its name, and its members
  // for the assignee picker. A copy kept in state stayed as an older list had
  // it (SWR shows its cached answer while it asks again).
  const selectedProject = projectChoices?.find((p) => p.project_uuid === taskProjectUUID) ?? null

  // From My Tasks a task is yours, or it would vanish from the list you made
  // it in. Applied once a project you belong to is picked; you can change it.
  // The rule is myTaskAssignee, which a pick that finishes Create also applies.
  // Who you are is the shell's own read (the same key), so it asks nothing new:
  // the people list shows you first, as Me, and I gives you the task.
  const self = useFetchOnlyOnce<UserProfileInterface>(GetEndpointUrl.SelfProfile);
  const selfUUID = self.data?.data?.user_uuid;
  useEffect(() => {
    if (!taskProjectUUID) return;
    const project = projectChoices?.find((p) => p.project_uuid === taskProjectUUID);
    const assignee = myTaskAssignee({ assignToMe, selfUUID, assignee: taskAssigneeUUID, project });
    if (assignee && assignee !== taskAssigneeUUID) {
      setValue("task_assignee_uuid", assignee, { shouldValidate: true });
    }
  }, [assignToMe, selfUUID, taskAssigneeUUID, taskProjectUUID, projectChoices, setValue]);

  // Opened from outside a project, start where the task most likely goes: the
  // project a task was last made in here, or the only one there is. That pick
  // can come from an older list, so when the list that comes back no longer
  // has the project picked (deleted, or no longer one you run), it's picked
  // again the same way. The caller's project stays: the list holds only the
  // projects you may add tasks to. A link's project starts it when it's one of them; any
  // other starts empty, so Create asks.
  useEffect(() => {
    if (!projectChoices) return
    const gone = !!taskProjectUUID && taskProjectUUID !== defaultProjectId && !projectChoices.some((p) => p.project_uuid === taskProjectUUID)
    if (taskProjectUUID && !gone) return
    const start = address?.project
      ? (address.projectAmong(projectChoices)?.project_uuid ?? "")
      : startingProject(projectChoices, lastTaskProject())
    if (start || gone) setValue("task_project_uuid", start, { shouldValidate: !!start })
  }, [projectChoices, taskProjectUUID, defaultProjectId, address, setValue]);

  // Uploads live in Redux (for their progress), keyed by the project picked in
  // this form; copy the finished ones into the form so they are sent with the
  // task. This read a projectUUID field nothing ever set, so every file
  // attached while creating a task was uploaded and then silently dropped.
  const uploadedForProject = taskProjectUUID ? dialogInputState.filesUploaded[taskProjectUUID] : undefined;
  useEffect(() => {
    if (!taskProjectUUID) return;
    const attachments = (uploadedForProject || []).map(file => ({
      attachment_file_name: file.attachment_file_name,
      attachment_obj_key: file.attachment_obj_key,
      attachment_uuid: "",
      attachment_type: file.attachment_type,
      attachment_size: 0,
      attachment_created_at: new Date().toISOString(),
    }));
    setValue("task_attachments", attachments);
  }, [uploadedForProject, taskProjectUUID, setValue]);


  const handleFileUpload = React.useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      // We need a project UUID to upload files. 
      // If the user hasn't selected a project yet, we can't upload.
      if (!files?.length || !taskProjectUUID) return;

      await uploadFile.makeRequestToUploadToCreateTask(files, taskProjectUUID);

      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    },
    [taskProjectUUID, uploadFile]
  );

  const removePreviewFile = (key: string) => {
    if (!taskProjectUUID) return;
    
    dispatch(
      deleteCreateTaskDialogPreviewFiles({
        key,
        projectUUID: taskProjectUUID,
      })
    );
    dispatch(
      removeCreateTaskUploadedFiles({
        key,
        projectUUID: taskProjectUUID,
      })
    );
  };

  const { optimisticCreateTask, optimisticDeleteTask, revalidateTaskKeys } = useTaskUpdate();

  const handleCreateTask = async (data: CreateTaskFormData) => {
    // Send to triage (the chat door) is Create with the message: the same
    // task and what follows it (its type, its estimate, the reply under the
    // message). It waits in triage, off the board, so no row goes on the lists
    // ahead of the server, which says whether it waits (a full triage makes it
    // the team's work at once).
    const triage = toTriage.current && triageHere ? sendToTriage : undefined;
    toTriage.current = false;
    if (template && data.task_project_uuid) return makeFromChosen(data, data.task_project_uuid, template);
    const payload: CreateTaskInterface = {
      task_name: data.task_name,
      task_assignee_uuid: data.task_assignee_uuid,
      task_description: data.task_description,
      task_project_uuid: data.task_project_uuid,
      task_attachments: data.task_attachments || [],
      task_label: data.task_label,
      task_priority: data.task_priority,
      task_due_date: data.task_due_date ? data.task_due_date.toISOString() : undefined,
      task_start_date: data.task_start_date ? data.task_start_date.toISOString() : undefined,
      task_github_issue_url: data.task_github_issue_url || undefined,
      task_status: status,
      task_send_to_triage: triage,
    };
    // Sent to triage, its words come with the request (lib/task/sentToTriage), off every first load.
    const words = triage && import("@/lib/task/sentToTriage").catch(() => null);
    // On the lists at once, as the server will make it.
    const tempTask = triage ? null : taskFromCreate(`temp-${Date.now()}`, payload as unknown as Record<string, unknown>);
    if (tempTask) optimisticCreateTask(tempTask, data.task_project_uuid);

    post
      .makeRequest<CreateTaskInterface, { task_uuid?: string; triage?: boolean }>({
        apiEndpoint: PostEndpointUrl.CreateTask,
        showToast: !triage,
        showErrorToast: true,
        payload,
      })
      .then((res) => {
        // Kept on this device with no network (lib/offline): the lists show
        // it under the id it waits under, so this row goes.
        const kept = madeOffline(res?.task_uuid);
        if (kept && tempTask) optimisticDeleteTask(tempTask.task_uuid, data.task_project_uuid);
        if (words && !kept) void words.then((m) => m?.saySent(toast, !!res?.triage, selectedProject?.project_name));
        // A type other than Task is set once the task exists (a template's make sets its own).
        const made = !kept && type?.builtin !== "task" && type ? res?.task_uuid : undefined;
        if (made && type) {
          const failed = () => toast({ variant: "destructive", title: `${type.name} wasn't set as its type`, description: "The task was made as a Task. Set its type on the task." });
          void kit().then((k) => k?.setTaskType(made, type.id).catch(failed));
        }
        afterMade(res?.task_uuid, kept, data, undefined, triage && !!res?.triage);
        // Refused: its toast has said why, and the form stays as it was.
      }, () => undefined);
  };

  // What follows a task made, plain or through a template (with what the
  // project couldn't take of it); says whether the form stays open.
  const afterMade = (taskUUID: string | undefined, kept: boolean, data: CreateTaskFormData, leftOff?: string[], triage?: boolean): boolean => {
    dispatch(clearCreateTaskInputState());
    revalidateTaskKeys(data.task_project_uuid);
    rememberTaskProject(data.task_project_uuid);
    // A reply under the message would link a task only this device has yet.
    if (taskUUID && onCreated && !kept) onCreated({ taskUUID, name: data.task_name, triage });
    // An estimate has its own endpoint: set once the task exists.
    const minutes = estimateMinutes(estimate);
    if (taskUUID && minutes) {
      void post
        .makeRequest({ apiEndpoint: PostEndpointUrl.UpdateTaskEstimate, payload: { task_uuid: taskUUID, task_estimate_minutes: minutes } })
        .catch(() => undefined);
    }
    // With Create more on, or what the project couldn't take to be read, the
    // form stays: the title and description clear, the chips keep their
    // values, and focus goes back to the title for the next one.
    if (createMore || leftOff?.length) {
      setValue("task_name", "", { shouldValidate: false });
      setValue("task_description", "");
      setDescriptionKey((k) => k + 1);
      setCreated(taskUUID ? { taskUUID, name: data.task_name, leftOff } : null);
      titleRef.current?.focus();
      return true;
    }
    if (onSuccess) onSuccess();
    return false;
  };

  // Create, pressed with the project all that's missing, opens the picker,
  // and then a pick there is the answer it asked for: it finishes the create,
  // so Create isn't pressed twice. Closing the picker without a pick drops it,
  // and a pick in the picker opened by hand only picks.
  const createOnPick = useRef(false);
  const submitCreate = handleSubmit(handleCreateTask, (invalid: FieldErrors<CreateTaskFormData>) => {
    // A refused Send to triage ends here: the next Create is a plain one.
    toTriage.current = false;
    // The GitHub link sits behind an icon: a mistake in it opens it.
    if (invalid.task_github_issue_url) setPopOpenGitHub(true);
    if (invalid.task_project_uuid && Object.keys(invalid).length === 1) {
      createOnPick.current = true;
      setPopOpenProjectName(true);
    }
  });
  const onProjectPickerOpenChange = (open: boolean) => {
    if (!open) createOnPick.current = false;
    setPopOpenProjectName(open);
  };
  const onProjectPicked = (projectUUID: string) => {
    if (!createOnPick.current) return;
    createOnPick.current = false;
    // From My Tasks the task must go out as yours. The effect that makes it
    // yours runs once this pick has rendered, after the request has left
    // with nobody on it, and the task would not be on the list it was made in.
    const assignee = myTaskAssignee({
      assignToMe,
      selfUUID,
      assignee: getValues("task_assignee_uuid"),
      project: projectChoices?.find((p) => p.project_uuid === projectUUID),
    });
    if (assignee) setValue("task_assignee_uuid", assignee, { shouldValidate: true });
    void submitCreate();
  };

  const startDateWatch = watch("task_start_date");
  const dueDateWatch = watch("task_due_date");
  const nameWatch = watch("task_name") ?? "";
  const labelWatch = watch("task_label") ?? "";
  const priorityWatch = watch("task_priority");
  const githubWatch = watch("task_github_issue_url");

  const needsProject = !selectedProject;
  // None to add a task to: the top bar says why, and Create can't open an empty picker.
  const noProjects = projectsStatus === "ready" && !projectChoices?.length;
  const pickProjectFirst = needsProject ? "Pick a project first" : undefined;
  // Read quietly: the Status menu says a failure itself (ErrorState, Try again), as the Type menu does.
  const { options: statusOpts, isLoading: statusesLoading, isError: statusesFailed, refresh: readStatuses } = useProjectStatuses(taskProjectUUID || undefined, OWN_ERRORS);
  const statusOption = statusOpts.find((o) => o.value === status) ?? statusOpts.find((o) => o.value === "todo");
  const [descriptionKey, setDescriptionKey] = useState(0);

  // A task from a template (linear-09): the one chosen and whether by hand
  // (a default never replaces that), the type shown (the template's, until
  // one is picked by hand), what it filled, what make asks for and what the
  // project couldn't take. The pieces and calls are a chunk (taskTemplateChips).
  const [template, setTemplate] = useState<TaskTemplate | null>(null);
  const byHand = useRef(false);
  const [type, setType] = useState<ProjectType | undefined>(undefined);
  // The chat door: offered where the project picked takes triage (New task's list says, the server decides), a template aside.
  const triageHere = !!sendToTriage && !template && !!selectedProject?.project_triage?.on
  // Which button sent the form: Send to triage, or Create.
  const toTriage = useRef(false)
  const typeByHand = useRef(false);
  const typeFromTemplate = useRef<string | undefined>(undefined);
  const filled = useRef<Filled>({});
  const prefilled = useRef<Prefill | undefined>(undefined);
  const picks = useRef(0);
  const [leftOff, setLeftOff] = useState<string[]>([]);
  const [popOpenTemplate, setPopOpenTemplate] = useState(false);
  const [popOpenType, setPopOpenType] = useState(false);
  const [asks, setAsks] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, FieldAnswer>>({});
  const [askError, setAskError] = useState<string | undefined>(undefined);
  // Who the Assignee chip shows: one of the project's people, or a template's
  // preset who isn't (an AI teammate), as the server names them (assignee_who).
  const preset = template?.assignee_who;
  const who = !taskAssigneeUUID ? undefined : selectedProject?.project_members.find((m) => m.user_uuid === taskAssigneeUUID) ?? (preset?.user_uuid === taskAssigneeUUID ? preset : undefined);
  const templates = useFetch<{ data: TemplateList }>(taskProjectUUID ? taskTemplatesPath(taskProjectUUID) : "", undefined, { revalidateOnFocus: false }, OWN_ERRORS).data?.data;
  const hasDefaults = Object.keys(templates?.defaults ?? {}).length > 0;
  const kit = () => templateKit.use(() => setAskError("Templates couldn't load. Check your connection and try again."));

  // Another project has its own templates and types: what was chosen goes.
  const templatesOf = useRef(taskProjectUUID);
  useEffect(() => {
    if (templatesOf.current === taskProjectUUID) return;
    templatesOf.current = taskProjectUUID;
    byHand.current = false;
    typeByHand.current = false;
    typeFromTemplate.current = undefined;
    filled.current = {};
    picks.current++;
    setTemplate(null);
    setType(undefined);
    setAsks([]);
    setAnswers({});
    setAskError(undefined);
    setLeftOff([]);
  }, [taskProjectUUID]);

  // The form's values by a template's names for them (Prefill): read, and set.
  const valueOf = (key: keyof Prefill): unknown => (key === "status" ? status : getValues(FORM_KEYS[key]));
  const put = (key: keyof Prefill, value: unknown) => {
    if (key === "status") return setStatus((value as string) || "todo");
    setValue(FORM_KEYS[key], value as never, { shouldValidate: key === "assignee" });
    if (key === "description") setDescriptionKey((k) => k + 1);
  };
  // What the opener set (My Tasks' "yours", a link's words): a default template never replaces it.
  const opened = (key: keyof Prefill): unknown => {
    const set: Partial<Record<keyof Prefill, unknown>> = {
      assignee: assignToMe || address?.memberAmong(selectedProject?.project_members),
      priority: address?.priority,
      tags: address?.tags,
      due: address?.due,
      status: address?.statusAmong(statusOpts),
    };
    return set[key];
  };
  // Fills the form from a template, the latest pick winning: first what the
  // last one filled and the maker hasn't changed goes back (its type too),
  // then the title and description only if empty, the rest as the template
  // sets it, and its type unless one was picked by hand.
  const applyTemplate = async (id: string | null, hand: boolean) => {
    const pick = ++picks.current;
    byHand.current = hand;
    setAsks([]);
    setAnswers({});
    setLeftOff([]);
    setAskError(undefined);
    const k = await kit();
    const read = id && taskProjectUUID ? await k?.readTemplate(taskProjectUUID, id) : null;
    if (!k || pick !== picks.current) return;
    if (read && "error" in read) return setAskError(read.error);
    const now = Object.fromEntries(FILLS.map((key) => [key, valueOf(key)])) as Record<keyof Prefill, unknown>;
    const set = (key: keyof Prefill, value: unknown) => {
      now[key] = value;
      put(key, value);
    };
    const back = k.unfilled(filled.current, now);
    for (const key of Object.keys(back) as (keyof Prefill)[]) set(key, back[key]);
    filled.current = {};
    prefilled.current = read?.prefill;
    if (!typeByHand.current && typeFromTemplate.current) {
      typeFromTemplate.current = undefined;
      setType(undefined);
    }
    if (!read) return setTemplate(null);
    setTemplate(read.template);
    for (const key of Object.keys(read.prefill) as (keyof Prefill)[]) {
      if (((key === "name" || key === "description") && now[key]) || (!hand && opened(key))) continue;
      filled.current[key] = { was: now[key], set: read.prefill[key] };
      set(key, read.prefill[key]);
    }
    if (read.type && !typeByHand.current) {
      typeFromTemplate.current = read.type.id;
      setType(read.type);
    }
  };
  // Create more cleared the title and description: they come from the template again.
  const refill = () => {
    for (const key of ["name", "description"] as const) {
      const value = prefilled.current?.[key];
      if (!value) continue;
      filled.current[key] = { was: "", set: value };
      put(key, value);
    }
  };
  const pickType = (t: ProjectType) => {
    typeByHand.current = true;
    setType(t);
  };
  // A new task starts from its type's default unless one was chosen by hand;
  // a type with none drops the last type's. The type a template set picks none.
  const typeId = type?.id;
  const chosenId = template?.id;
  useEffect(() => {
    if (byHand.current || !hasDefaults || !taskProjectUUID || (typeId && typeId === typeFromTemplate.current)) return;
    void kit().then(async (k) => {
      const wanted = await k?.defaultTemplate(taskProjectUUID, templates?.defaults, typeId);
      if (k && !byHand.current && wanted !== chosenId) void applyTemplate(wanted ?? null, false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- applyTemplate and kit read the form as it is at the time
  }, [templates, typeId, chosenId, taskProjectUUID]);
  // Opened to pick a template (Alt+C): the picker opens once the list is in.
  const pickerAsked = useRef(!!pickTemplate);
  useEffect(() => {
    if (!pickerAsked.current || !templates?.templates.length) return;
    pickerAsked.current = false;
    setPopOpenTemplate(true);
  }, [templates]);
  // An ask for one of the form's own properties opens its chip.
  const openAsk = (prop: string) => {
    const open: Record<string, () => void> = {
      priority: () => setPopOpenPriority(true),
      due: () => setPopOpenDue(true),
      start: () => setPopOpenMore(true),
      tags: () => setPopOpenLabels(true),
      assignee: () => setPopOpenUserName(true),
      type: () => setPopOpenType(true),
      description: () => document.querySelector<HTMLElement>("[data-create-task] [contenteditable='true']")?.focus(),
    };
    open[prop]?.();
  };
  // Makes it through the template, the form typed over it; an ask keeps the form.
  const makeFromChosen = async (data: CreateTaskFormData, projectId: string, chosen: TaskTemplate) => {
    const values = { name: data.task_name, description: data.task_description, priority: data.task_priority, tags: data.task_label, status, assignee: data.task_assignee_uuid, type: type?.id, start: data.task_start_date, due: data.task_due_date };
    const res = await (await kit())?.makeThrough(projectId, chosen, values, answers);
    if (!res) return;
    if ("error" in res) return setAskError(res.error);
    setAskError(undefined);
    setLeftOff("asks" in res ? res.leftOff : []);
    if ("asks" in res) return setAsks(res.asks);
    setAsks([]);
    setAnswers({});
    if (afterMade(res.made.task_id, false, data, res.made.left_off)) refill();
  };

  // A link's status and assignee, found in its project once that and its
  // statuses load; set once, so a later pick keeps the person's own.
  const addressPlaced = useRef(false);
  useEffect(() => {
    if (addressPlaced.current || !address || !selectedProject || statusesLoading) return;
    addressPlaced.current = true;
    const named = address.statusAmong(statusOpts);
    if (named) setStatus(named);
    const member = address.memberAmong(selectedProject.project_members);
    if (member) setValue("task_assignee_uuid", member, { shouldValidate: true });
  }, [address, selectedProject, statusesLoading, statusOpts, setValue]);
  // The "Created · Open" line under the chips goes after three seconds, but
  // not while it says what the project couldn't take.
  useEffect(() => {
    if (!created || created.leftOff?.length) return;
    const t = setTimeout(() => setCreated(null), 3000);
    return () => clearTimeout(t);
  }, [created]);

  // The chips' keys (W36, as Linear's): S, P, A, D, L and E open their
  // pickers, I gives the task to you, while focus is on the dialog rather than in the title or the
  // description. Cmd or Ctrl and Enter creates from anywhere in it.
  const onKeyDown = (e: React.KeyboardEvent<HTMLFormElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void submitCreate();
      return;
    }
    const t = e.target as HTMLElement;
    if (e.metaKey || e.ctrlKey || e.altKey || t.closest("input, textarea, [contenteditable='true'], [role='dialog'] [cmdk-root]")) return;
    const open: Record<string, () => void> = {
      s: () => setPopOpenStatus(true),
      t: () => { if (templates?.templates.length) setPopOpenTemplate(true); },
      p: () => setPopOpenPriority(true),
      a: () => !needsProject && setPopOpenUserName(true),
      // I: the task is yours, when the project has you (Linear's).
      i: () => { if (selfUUID && selectedProject?.project_members.some((m) => m.user_uuid === selfUUID)) setValue("task_assignee_uuid", selfUUID, { shouldValidate: true }); },
      d: () => setPopOpenDue(true),
      l: () => setPopOpenLabels(true),
      e: () => setPopOpenEstimate(true),
    };
    const fn = open[e.key.toLowerCase()];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const titleField = register("task_name");
  const tags = splitTags(labelWatch);
  const estimateText = estimateMinutes(estimate) ? formatDuration(estimateMinutes(estimate)! * 60) : "";

  return (
    <div data-create-task="">
      {/* A composer, not a form (design v3, W36): the title and description
          fill it, and the properties are chips in one row. Create is never a
          dead end: pressed with only the project missing, it opens the
          project picker, and the pick there finishes the create. */}
      <form onSubmit={submitCreate} onKeyDown={onKeyDown} className="flex flex-col">
        {/* The top bar: the project chip, then where this is. */}
        <div className={cn("flex items-center gap-1.5 pl-3 pr-12", projectChoices?.length || projectsStatus === "loading" ? "h-11" : "min-h-11 py-1")}>
          {projectChoices?.length ? (
            <Controller
              control={control}
              name="task_project_uuid"
              render={({ field }) => (
                <Popover open={popOpenProjectName} onOpenChange={onProjectPickerOpenChange}>
                  <PopoverTrigger asChild>
                    <button type="button" className={cn(chip, "h-7 pr-1.5", !selectedProject && "text-ink-3")} aria-label={selectedProject ? `Project: ${selectedProject.project_name}` : "Pick a project"}>
                      {selectedProject ? (
                        <>
                          <ProjectTile id={selectedProject.project_uuid} size={16} />
                          <span className="max-w-[16rem] truncate text-foreground">{selectedProject.project_name}</span>
                        </>
                      ) : (
                        <>Pick a project</>
                      )}
                      <ChevronDown className="size-3.5 text-ink-3" aria-hidden />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent className={menuSurface} side="bottom" align="start" portalled={false}>
                    <Command>
                      <CommandInput placeholder="Select project…" className="h-8" />
                      <CommandList>
                        <CommandEmpty>No project found</CommandEmpty>
                        <CommandGroup className="p-0">
                          {projectChoices.map((project) => (
                            <CommandItem
                              key={project.project_uuid}
                              value={project.project_uuid}
                              keywords={[project.project_name, project.project_team.team_name]}
                              className="h-[30px] gap-2 rounded-md"
                              onSelect={(value) => {
                                field.onChange(value);
                                setPopOpenProjectName(false);
                                onProjectPicked(value);
                              }}
                            >
                              <ProjectTile id={project.project_uuid} size={16} />
                              <span className="truncate">{project.project_name}</span>
                              <span className="ml-auto truncate pl-2 text-meta text-ink-3">{project.project_team.team_name}</span>
                            </CommandItem>
                          ))}
                        </CommandGroup>
                      </CommandList>
                    </Command>
                  </PopoverContent>
                </Popover>
              )}
            />
          ) : projectsStatus === "loading" ? (
            <span className="text-ui-sm text-ink-3">Loading your projects…</span>
          ) : (
            <ProjectsForNewTaskNote status={projectsStatus} none={noProjects} retry={retryProjects} className="min-w-0 flex-1" />
          )}
          {templates && templates.templates.length > 0 && (
            <TemplateChip chip={chip} list={templates.templates} chosen={template} open={popOpenTemplate} onOpenChange={setPopOpenTemplate} onPick={(id) => void applyTemplate(id, true)} />
          )}
          <span className="truncate text-ui-sm text-ink-3">› {submitLabel === "Create task" ? "New task" : submitLabel}</span>
        </div>

        {/* The title: borderless, 20/28 590. */}
        <input
          {...titleField}
          ref={(el) => {
            titleField.ref(el);
            titleRef.current = el;
          }}
          id="task_name"
          aria-label="Task title"
          placeholder="Task title"
          autoComplete="off"
          autoFocus
          className="w-full bg-transparent px-4 py-1 text-title-2 text-foreground outline-none placeholder:text-ink-3"
        />
        {renderNameHint && <div className="px-4">{renderNameHint(nameWatch, (name) => setValue("task_name", name, { shouldValidate: true, shouldDirty: true }))}</div>}

        {/* The description: borderless, growing to 320px, then scrolling. */}
        <Controller
          control={control}
          name="task_description"
          render={({ field }) => (
            <QuietEditor
              key={descriptionKey}
              value={field.value}
              placeholder="Add description…"
              onFiles={async (files) => {
                if (!files?.length || !taskProjectUUID) return;
                await uploadFile.makeRequestToUploadToCreateTask(files as unknown as FileList, taskProjectUUID);
              }}
              className="px-4"
              contentClassName="max-h-80 min-h-[72px] overflow-auto text-body"
              onChange={(html) => field.onChange(html)}
            />
          )}
        />

        {/* The property chips (W36): each opens its picker; keys S P A D L E.
            They scroll sideways on a phone; a cut-off one fades (PTC-28: "Due d"). */}
        <div className="flex gap-1.5 overflow-x-auto px-4 py-2 no-scrollbar sm:flex-wrap" data-create-chips="" data-edge-fade="">
          {taskProjectUUID && <TypeChip chip={chip} projectId={taskProjectUUID} type={type} open={popOpenType} onOpenChange={setPopOpenType} onPick={pickType} />}
          <Popover open={popOpenStatus} onOpenChange={setPopOpenStatus}>
            <PopoverTrigger asChild>
              <button type="button" className={cn(chip, status !== "todo" && "text-foreground")} aria-label={`Status: ${statusOption?.label ?? "To do"}`} aria-keyshortcuts="S">
                {statusOption ? <StatusGlyph status={statusKindOf(statusOption)} hue={statusOption.hue} size={14} /> : null}
                {statusOption?.label ?? "To do"}
              </button>
            </PopoverTrigger>
            <PopoverContent className={menuSurface} align="start" portalled={false}>
              {statusesFailed ? (
                // The project's statuses didn't read: the options are only the built-in six, so say it with Try again (UX review A27).
                <ErrorState compact subject="this project's statuses" onRetry={() => void readStatuses()} className="px-2" />
              ) : (
                <StatusMenuContent
                  options={statusOpts}
                  current={status}
                  onSelect={(v) => {
                    setStatus(v);
                    setPopOpenStatus(false);
                  }}
                />
              )}
            </PopoverContent>
          </Popover>

          <Controller
            control={control}
            name="task_priority"
            render={({ field }) => (
              <Popover open={popOpenPriority} onOpenChange={setPopOpenPriority}>
                <PopoverTrigger asChild>
                  <button type="button" className={cn(chip, priorityWatch && "text-foreground")} aria-label={`Priority: ${priorities.find((p) => p.value === field.value)?.label ?? "No priority"}`} aria-keyshortcuts="P">
                    <PriorityGlyph level={priorityLevel(field.value)} size={14} />
                    {priorities.find((p) => p.value === field.value)?.label ?? "Priority"}
                  </button>
                </PopoverTrigger>
                <PopoverContent className={menuSurface} align="start" portalled={false}>
                  <PriorityMenuContent
                    current={field.value}
                    onSelect={(v) => {
                      field.onChange(v);
                      setPopOpenPriority(false);
                    }}
                  />
                </PopoverContent>
              </Popover>
            )}
          />

          <Controller
            control={control}
            name="task_assignee_uuid"
            render={({ field }) => (
              <Popover open={popOpenUserName} onOpenChange={setPopOpenUserName}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    disabled={needsProject}
                    title={pickProjectFirst}
                    aria-label={who ? `Assignee: ${displayNameOf(who)}${who.is_bot ? `, ${botSubtitle(who.user_bot_kind)}` : ""}` : "Pick someone"}
                    aria-keyshortcuts="A"
                    className={cn(chip, who && "text-foreground")}
                  >
                    {who?.is_bot ? (
                      <AgentWho who={who} />
                    ) : who ? (
                      <>
                        <IdentityMark variant="avatar" id={avatarSeed(who)} label={displayNameOf(who)} size={18} />
                        {displayNameOf(who)}
                      </>
                    ) : (
                      <>
                        <span aria-hidden className="size-3.5 rounded-full border border-dashed border-line-3" />
                        Assignee
                      </>
                    )}
                  </button>
                </PopoverTrigger>
                <PopoverContent className={menuSurface} side="bottom" align="start" portalled={false}>
                  <Command>
                    <CommandInput placeholder="Select member" className="h-8" />
                    <CommandList>
                      <CommandEmpty>No member found</CommandEmpty>
                      <CommandGroup className="p-0">
                        {/* You first, as Me (I), then the rest by name; a name finds its row. */}
                        {meFirst(selectedProject?.project_members ?? [], selfUUID).map((member) => {
                          const me = member.user_uuid === selfUUID;
                          return (
                            <CommandItem
                              key={member.user_uuid}
                              value={member.user_uuid}
                              keywords={me ? [displayNameOf(member), "me"] : [displayNameOf(member)]}
                              className="h-[30px] gap-2 rounded-md"
                              onSelect={(value) => {
                                field.onChange(value);
                                setPopOpenUserName(false);
                              }}
                            >
                              <IdentityMark variant="avatar" id={avatarSeed(member)} label={displayNameOf(member)} size={18} />
                              <span>{me ? "Me" : displayNameOf(member)}</span>
                              {me && <kbd className="kbd ml-auto pointer-coarse:hidden">I</kbd>}
                            </CommandItem>
                          );
                        })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            )}
          />

          <Controller
            control={control}
            name="task_due_date"
            render={({ field }) => (
              <Popover open={popOpenDue} onOpenChange={setPopOpenDue}>
                <PopoverTrigger asChild>
                  <button type="button" className={cn(chip, dueDateWatch && "text-foreground")} aria-label={dueDateWatch ? `Due date: ${shortDate(dueDateWatch)}` : "Due date"} aria-keyshortcuts="D">
                    <CalendarDays className="size-3.5" aria-hidden />
                    {dueDateWatch ? shortDate(dueDateWatch) : "Due date"}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto rounded-lg p-0 shadow-e3" align="start" portalled={false}>
                  <DayPicker
                    value={field.value ?? undefined}
                    onPick={(d) => {
                      field.onChange(d);
                      setPopOpenDue(false);
                    }}
                    clearLabel="Clear due date"
                  />
                </PopoverContent>
              </Popover>
            )}
          />
          {dueDateWatch && (
            <button type="button" aria-label="Clear due date" className={cn(chip, "px-1.5")} onClick={() => setValue("task_due_date", undefined)}>
              <X className="size-3" />
            </button>
          )}

          <Popover open={popOpenLabels} onOpenChange={setPopOpenLabels}>
            <PopoverTrigger asChild>
              <button type="button" className={cn(chip, tags.length > 0 && "text-foreground")} aria-label={tags.length ? `Labels: ${tags.join(", ")}` : "Labels"} aria-keyshortcuts="L">
                <Tag className="size-3.5" aria-hidden />
                {tags.length ? (tags.length > 2 ? `${tags.slice(0, 2).join(", ")} +${tags.length - 2}` : tags.join(", ")) : "Labels"}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72 rounded-lg p-3 shadow-e3" align="start" portalled={false}>
              <label htmlFor="task_label" className="mb-1.5 block text-meta font-[510] text-ink-3">
                Labels
              </label>
              <Input id="task_label" {...register("task_label")} placeholder="frontend, needs review" autoComplete="off" className="h-8" />
              <p className="mt-1.5 text-meta text-ink-3">Separate them with commas.</p>
            </PopoverContent>
          </Popover>

          <Popover open={popOpenEstimate} onOpenChange={setPopOpenEstimate}>
            <PopoverTrigger asChild>
              <button type="button" className={cn(chip, estimateText && "text-foreground")} aria-label={estimateText ? `Estimate: ${estimateText}` : "Estimate"} aria-keyshortcuts="E">
                <Timer className="size-3.5" aria-hidden />
                {estimateText || "Estimate"}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-60 rounded-lg p-3 shadow-e3" align="start" portalled={false}>
              <label htmlFor="task_estimate" className="mb-1.5 block text-meta font-[510] text-ink-3">
                How long will it take?
              </label>
              <Input
                id="task_estimate"
                value={estimate}
                onChange={(e) => setEstimate(e.target.value)}
                onKeyDown={fieldKeyDown((e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    setPopOpenEstimate(false);
                  }
                })}
                placeholder="2h 30m"
                autoComplete="off"
                className="h-8 tabular-nums"
                aria-invalid={estimate.trim() !== "" && !estimateMinutes(estimate)}
              />
            </PopoverContent>
          </Popover>

          {/* The rest: the start date. */}
          <Popover open={popOpenMore} onOpenChange={setPopOpenMore}>
            <PopoverTrigger asChild>
              <button type="button" className={cn(chip, "px-2", startDateWatch && "text-foreground")} aria-label={startDateWatch ? `Start date: ${shortDate(startDateWatch)}` : "Start date and more"}>
                {startDateWatch ? (
                  <>
                    <CalendarDays className="size-3.5" aria-hidden />
                    From {shortDate(startDateWatch)}
                  </>
                ) : (
                  <MoreHorizontal className="size-4" aria-hidden />
                )}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto rounded-lg p-0 shadow-e3" align="start" portalled={false}>
              <p className="px-3 pt-2.5 text-meta font-[510] text-ink-3">Start date</p>
              <Controller
                control={control}
                name="task_start_date"
                render={({ field }) => (
                  <DayPicker
                    value={field.value ?? undefined}
                    onPick={(d) => {
                      field.onChange(d);
                      setPopOpenMore(false);
                    }}
                    clearLabel="Clear start date"
                  />
                )}
              />
            </PopoverContent>
          </Popover>
          {startDateWatch && (
            <button type="button" aria-label="Clear start date" className={cn(chip, "px-1.5")} onClick={() => setValue("task_start_date", undefined)}>
              <X className="size-3" />
            </button>
          )}
        </div>

        {selectedProject && (dialogInputState.filePreview[selectedProject.project_uuid]?.length ?? 0) > 0 && (
          <div className="flex flex-wrap gap-2 px-4 pb-2">
            {dialogInputState.filePreview[selectedProject.project_uuid]?.map((file, index) => (
              <div key={index} className="relative flex items-center gap-2 rounded-md bg-raised p-1.5 pr-3 shadow-e1">
                <button aria-label={`Remove ${file.fileName}`} type="button" className="absolute -right-1.5 -top-1.5 rounded-full bg-pop p-0.5 shadow-e1" onClick={() => removePreviewFile(file.key)}>
                  <X className="size-3" />
                </button>
                <FileTypeIcon name={file.fileName} fileType={file.attachmentType} />
                <div className="min-w-0">
                  <div className="max-w-40 truncate text-meta">{file.fileName}</div>
                  <div className="text-meta text-ink-3">Uploading {file.progress}%</div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* What went wrong, in one place above the foot. */}
        {(errors.task_name || errors.task_project_uuid || errors.task_github_issue_url || errors.task_label || errors.task_description) && (
          <div className="grid gap-0.5 px-4 pb-2" role="alert">
            {[errors.task_name, errors.task_project_uuid, errors.task_github_issue_url, errors.task_label, errors.task_description].map((e, i) =>
              e ? (
                <p key={i} className="text-ui-sm text-danger-ink">
                  {e.message}
                </p>
              ) : null,
            )}
          </div>
        )}
        {template && <TemplateNote template={template} />}
        {asks.length > 0 && <TemplateAsks projectId={taskProjectUUID} asks={asks} answers={answers} members={selectedProject?.project_members} leftOff={leftOff} onAnswer={(a) => setAnswers((s) => ({ ...s, [a.field.id]: a }))} onAsk={openAsk} />}
        {askError && (
          <p className="px-4 pb-2 text-ui-sm text-danger-ink" role="alert">
            {askError}
          </p>
        )}
        {created && (
          <p className="px-4 pb-2 text-ui-sm text-success-ink [animation:work-rise-in_180ms_var(--ease-out)_both]" role="status">
            Created &ldquo;{created.name}&rdquo; ·{" "}
            <a href={`${app_task_path}/${created.taskUUID}`} className="font-[510] underline-offset-2 hover:underline">
              Open
            </a>
          </p>
        )}
        {created && <LeftOff lines={created.leftOff} />}

        {/* The foot: attach and GitHub on the left; Create more and Create on the right. With
            Send to triage beside Create, a phone gives the two a row of their own at the foot. */}
        <div className={cn("flex h-[52px] items-center gap-1 border-t border-line pl-3 pr-3", triageHere && "max-sm:h-auto max-sm:flex-wrap max-sm:gap-y-2 max-sm:py-2.5")}>
          {/* Files go to the project, so they wait for one, and say so in
              the layer's tip while the button keeps its focus (disabledReason). */}
          <Button type="button" variant="ghost" size="icon" className="size-8 text-ink-3 hover:text-foreground" disabled={needsProject} disabledReason={pickProjectFirst} title={needsProject ? undefined : "Attach a file"} aria-label="Attach a file" onClick={() => fileInputRef.current?.click()}>
            <Paperclip className="size-4" aria-hidden />
          </Button>
          <Popover open={popOpenGitHub} onOpenChange={setPopOpenGitHub}>
            <PopoverTrigger asChild>
              <Button type="button" variant="ghost" size="icon" className={cn("size-8 text-ink-3 hover:text-foreground", (githubWatch || errors.task_github_issue_url) && "text-foreground")} aria-label="Link a GitHub issue or pull request">
                <GitBranch className="size-4" aria-hidden />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 rounded-lg p-3 shadow-e3" align="start" side="top" portalled={false}>
              <label htmlFor="github-url" className="mb-1.5 block text-meta font-[510] text-ink-3">
                GitHub issue or pull request (optional)
              </label>
              <Controller
                control={control}
                name="task_github_issue_url"
                render={({ field }) => (
                  <Input
                    id="github-url"
                    ref={field.ref}
                    placeholder="https://github.com/owner/repo/issues/123"
                    value={field.value || ""}
                    onChange={(e) => field.onChange(e.target.value || undefined)}
                    onBlur={field.onBlur}
                    aria-invalid={!!errors.task_github_issue_url}
                    autoComplete="off"
                    spellCheck={false}
                    inputMode="url"
                    className="h-8"
                  />
                )}
              />
            </PopoverContent>
          </Popover>
          <Input
            type="file"
            key={selectedProject ? (dialogInputState.filePreview[selectedProject.project_uuid]?.length || 0) : 0}
            id="file-upload"
            multiple
            ref={fileInputRef}
            onChange={handleFileUpload}
            className="hidden"
            tabIndex={-1}
            aria-hidden
          />
          <span className="flex-1" />
          {/* Labelled on a phone too: a bare switch said nothing (PTC-28). */}
          <label className="mr-2 flex items-center gap-2 text-ui-sm text-ink-2">
            <Switch checked={createMore} onCheckedChange={setCreateMore} aria-label="Create more" />
            <span>Create more</span>
          </label>
          <div className={cn("flex gap-1", triageHere && "max-sm:w-full max-sm:*:h-9 max-sm:*:flex-1")}>
            {triageHere && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={post.isSubmitting || noProjects}
                onClick={() => {
                  toTriage.current = true;
                  void submitCreate();
                }}
              >
                Send to triage
              </Button>
            )}
            <Button type="submit" size="sm" busy={post.isSubmitting} disabled={noProjects} className="gap-2">
              {submitLabel}
              {/* The platform's own chord: Ctrl on Linux and Windows (PTC-27). */}
              <span className="kbd hidden h-4 min-w-0 border-0 bg-white/20 px-1 text-[inherit] shadow-none sm:inline-flex" aria-hidden>
                {saveKeys}
              </span>
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
};

/** A property chip (W36): 28px, r8, raised with e1, 13/510 ink-2; ink once it has a value. */
const chip =
  "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md bg-raised px-2.5 text-ui-sm font-[510] text-ink-2 shadow-e1 transition-colors hover:bg-hover hover:text-foreground disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

/** "2h 30m" in minutes, or null when it isn't one (a bare number is hours). */
function estimateMinutes(text: string): number | null {
  return text.trim() ? parseWorkDuration(text, 1000 * 60) : null;
}

/** A day picker with the quick days (W29): Today, Tomorrow, Next week, then the calendar. */
function DayPicker({ value, onPick, clearLabel }: { value?: Date; onPick: (d: Date | undefined) => void; clearLabel: string }) {
  const day = (n: number) => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return d;
  };
  return (
    <div>
      <div className="flex flex-wrap gap-1 border-b border-line p-2">
        {[
          ["Today", 0],
          ["Tomorrow", 1],
          ["Next week", 7],
        ].map(([label, n]) => (
          <button key={label} type="button" className="chip h-6 cursor-pointer hover:bg-press hover:text-foreground" onClick={() => onPick(day(n as number))}>
            {label}
          </button>
        ))}
        {value && (
          <button type="button" className="chip h-6 cursor-pointer hover:bg-press hover:text-foreground" onClick={() => onPick(undefined)} aria-label={clearLabel}>
            No date
          </button>
        )}
      </div>
      <Calendar
        mode="single"
        selected={value}
        onSelect={(d) => onPick(d)}
        initialFocus
        className="p-3"
        classNames={{
          day_today: "ring-[1.5px] ring-inset ring-brand font-[510] text-foreground",
          day_selected: "bg-brand text-brand-foreground hover:bg-brand hover:text-brand-foreground focus:bg-brand focus:text-brand-foreground",
        }}
      />
    </div>
  );
};

export default TaskCreateForm;



