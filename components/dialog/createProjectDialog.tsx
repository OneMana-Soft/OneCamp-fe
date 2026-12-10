"use client"

import {Button} from "@/components/ui/button";
import {Controller, useForm} from "react-hook-form";
import {z} from "zod";
import {zodResolver} from "@hookform/resolvers/zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {Label} from "@/components/ui/label";
import {Input} from "@/components/ui/input";
import { DateField } from "@/components/ui/date-field"
import {usePost} from "@/hooks/usePost";
import { GetEndpointUrl, PostEndpointUrl } from "@/services/endPoints";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList} from "@/components/ui/command";
import { PartLater, PartRetry } from "@/components/ui/part-retry";
import {useEffect, useMemo, useState} from "react";
import {useRouter} from "next/navigation";
import {openUI} from "@/store/slice/uiSlice";
import type { UserProfileInterface } from "@/types/user";
import { useFetchOnlyOnce } from "@/hooks/useFetch";
import { NO_PROJECT_TEAM, useProjectTeams } from "@/hooks/useProjectTeams";
import {useDispatch} from "react-redux";
import {addUserProjectList} from "@/store/slice/userSlice";
import {ProjectInfoInterface} from "@/types/project";
import { nameSchema } from "@/lib/validation/names";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { TemplatePicker } from "@/components/projectTemplates/TemplatePicker";
import { ANY_TEMPLATE } from "@/lib/projectTemplateStart";
import { AI_DRAFT, appliedNotice, BLANK, taskCount, type AppliedTemplate, type ProjectTemplate, type TemplateSummary } from "@/lib/projectTemplates";
import { browserTZ, localDay } from "@/lib/utils/timeZone";

const createProjectFormSchema = z.object({
  project_name: nameSchema("workspace", "Project name"),
  project_team_uuid: z
      .string()
      .min(1, "Pick a team")
});

// Infer the type for the form values
type CreateTeamFormValues = z.infer<typeof createProjectFormSchema>;

interface CreateProjectDialogProps {
  dialogOpenState: boolean;
  setOpenState: (state: boolean) => void;
  /** A template to start from, chosen before the dialog opened. */
  initialTemplateId?: string;
}

// What starting from a template adds to the request (business/ProjectTemplate).
interface TemplateChoice {
  template_id?: string;
  /** A plan the AI drafted, sent whole since it isn't saved. */
  template?: ProjectTemplate;
  start_date?: string;
  tz?: string;
  skip_weekends?: boolean;
}

const CreateProjectDialog: React.FC<CreateProjectDialogProps> = ({
                                                             dialogOpenState,
                                                             setOpenState,
                                                             initialTemplateId,
                                                           }) => {

  const {
    control,
    handleSubmit,
    reset,
    setValue,
    getValues,
    formState: { isValid },
  } = useForm<CreateTeamFormValues>({
    resolver: zodResolver(createProjectFormSchema),
    mode: "onChange",
    defaultValues: {
      project_team_uuid: "",
      project_name: "",
    },

  });

  const { makeRequest, isSubmitting } = usePost();

  const [teamPopoverOpenState, setTeamPopoverOpenState] = useState(false)
  const [templateId, setTemplateId] = useState(initialTemplateId ?? BLANK)
  const [chosen, setChosen] = useState<TemplateSummary | null>(null)
  const [draft, setDraft] = useState<ProjectTemplate | null>(null)
  const [startDate, setStartDate] = useState(() => localDay())
  const [skipWeekends, setSkipWeekends] = useState(true)
  const { toast } = useToast()

  // The teams the server lets this person start a project in, by "Who can make
  // projects" (V-1270: it listed the ones they admin, so a member the rule
  // allowed had none to pick). The create is checked by the same rule.
  const { teams: listed, status: teamsStatus, retry: retryTeams } = useProjectTeams()

  const dispatch = useDispatch()
  const router = useRouter()
  const teams = useMemo(() => listed ?? [], [listed])
  const noTeams = teamsStatus === "ready" && teams.length === 0
  // Making a team is a workspace admin's (the server's CreateTeam), so only one
  // is offered to: asked only when there's no team to pick (the shell has it).
  const self = useFetchOnlyOnce<UserProfileInterface>(noTeams ? GetEndpointUrl.SelfProfile : "")
  const mayMakeTeam = !!self.data?.data?.user_is_admin

  // With one team there is nothing to choose.
  useEffect(() => {
    if (dialogOpenState && teams.length === 1 && !getValues("project_team_uuid")) {
      setValue("project_team_uuid", teams[0].team_uuid, { shouldValidate: true })
    }
  }, [dialogOpenState, teams, getValues, setValue])


  const onSubmit = async (data: CreateTeamFormValues) => {
    const dates = { start_date: startDate, tz: browserTZ(), skip_weekends: skipWeekends }
    const template: TemplateChoice =
      // Any template not resolved yet (templates unread, or their read failed) is none: never sent.
      templateId === BLANK || templateId === ANY_TEMPLATE ? {}
        : templateId === AI_DRAFT && draft ? { template: draft, ...dates }
        : { template_id: templateId, ...dates }
    let res: (ProjectInfoInterface & { template?: AppliedTemplate }) | undefined
    try {
      res = await makeRequest<CreateTeamFormValues & TemplateChoice, ProjectInfoInterface & { template?: AppliedTemplate }>({
        payload: { ...data, ...template },
        apiEndpoint: PostEndpointUrl.CreateProject
      })
    } catch {
      // Kept open, so what was typed isn't lost; the server's reason is shown as a toast.
      return
    }
    if (!res) return
    const { template: applied, ...project } = res
    dispatch(addUserProjectList({ projectUser: project }));
    const notice = appliedNotice(applied)
    if (notice) toast({ variant: "destructive", ...notice })
    closeModal()
    if (project.project_uuid) router.push(`/app/project/${project.project_uuid}`)
  };

  // Close the dialog
  const closeModal = () => {
    reset()
    setTemplateId(BLANK)
    setDraft(null)
    setOpenState(false);
  };

  return (
      <Dialog onOpenChange={closeModal} open={dialogOpenState}>
        <DialogContent id="create-project-dialog" className="max-w-[95vw] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-start">New project</DialogTitle>
            <DialogDescription>
              A project holds tasks, boards, forms and the time spent on them, for one team.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)}>
            <div className="grid gap-5 py-4">
              <div className="grid gap-2 ">
                <Label htmlFor="projectName">Name</Label>
                <Controller
                    name="project_name"
                    control={control}
                    render={({ field, fieldState: { error } }) => (
                        <>
                          <Input
                              {...field}
                              id="projectName"
                              placeholder="Website redesign"
                              autoFocus
                          />

                            {error && (
                                <p className="text-sm text-danger-ink">{error.message}</p>
                            )}
                        </>
                    )}
                />
              </div>

              {noTeams && (
                  <div className="rounded-md border border-dashed p-3 text-sm">
                    <p>{NO_PROJECT_TEAM}</p>
                    {mayMakeTeam ? (
                      <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="mt-2"
                          onClick={() => {
                            closeModal()
                            dispatch(openUI({ key: "createTeam", data: { then: "createProject" } }))
                          }}
                      >
                        Create a team first
                      </Button>
                    ) : (
                      <p className="mt-1 text-ink-2">Projects belong to a team. Ask a team&apos;s admin to make it for you.</p>
                    )}
                  </div>
              )}
              {/* A read not answered yet, failed, or waiting for the network says so in the Team row: never "no team", and nothing moves when the picker comes. */}
              {teamsStatus !== "ready" && (
                  <div className="flex items-center gap-4">
                    <Label>Team</Label>
                    {teamsStatus === "failed"
                      ? <PartRetry what="your teams" retry={retryTeams} />
                      : teamsStatus === "offline"
                        ? <PartLater>Your teams load when you&apos;re back online</PartLater>
                        : <span role="status" className="inline-flex min-h-8 items-center text-meta text-ink-3">Loading your teams…</span>}
                  </div>
              )}
              { teams.length > 0 && (
                  <div className="flex items-center space-x-4">
                    <Label>Team</Label>
                    <Controller
                        name="project_team_uuid"
                        control={control}
                        render={({ field, fieldState: { error } }) => (
                          <>
                            <Popover open={teamPopoverOpenState} onOpenChange={setTeamPopoverOpenState}>
                              <PopoverTrigger asChild>
                                <Button type="button" variant="outline" className=" justify-start">
                                  {field.value ? (
                                      <>
                                        {teams.find(
                                            (team) => team.team_uuid === field.value
                                        )?.team_name || "Unknown Team"}
                                      </>
                                  ) : (
                                      <>{'Select team'}</>
                                  )}
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent
                                container={typeof document !== "undefined" ? document.getElementById("create-project-dialog") ?? undefined : undefined}
                                className="p-0"
                                side="right"
                                align="start"
                              >
                                <Command>
                                  <CommandInput placeholder="Change team…" />
                                  <CommandList>
                                    <CommandEmpty>No results found.</CommandEmpty>
                                    <CommandGroup>
                                      {teams.map((team) => (
                                          <CommandItem
                                              key={team.team_uuid}
                                              value={team.team_uuid}
                                              keywords={[team.team_name]}
                                              onSelect={(value) => {
                                                field.onChange(
                                                    teams.find(
                                                        (t) => t.team_uuid === value
                                                    )?.team_uuid || null
                                                );
                                                setTeamPopoverOpenState(false);
                                              }}
                                          >
                                            <span>{team.team_name}</span>
                                          </CommandItem>
                                      ))}
                                    </CommandGroup>
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                            <div className='h-4'>
                              {error && (
                                <p className="text-sm text-danger-ink">{error.message}</p>
                              )}
                            </div>
                          </>
                        )}
                    />

                  </div>
              )}

              <TemplatePicker value={templateId} onChange={setTemplateId} onChosen={setChosen} draft={draft} onDraft={setDraft} />

              {templateId !== BLANK && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex items-center gap-2">
                      <Label htmlFor="projectStart">Starts on</Label>
                      <DateField id="projectStart" value={startDate} onChange={setStartDate} className="h-8 w-auto" required />
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <Checkbox checked={skipWeekends} onCheckedChange={(v) => setSkipWeekends(v === true)} />
                      Nothing due on a weekend
                    </label>
                  </div>
              )}
            </div>
            {/* The dialog scrolls when the window is short; Create stays in view. */}
            <DialogFooter>
              <Button variant="default" type="submit" disabled={!isValid} busy={isSubmitting}>
                {isSubmitting ? "Creating…" : chosen ? `Create with ${taskCount(chosen.task_count)}` : "Create project"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
  );
};

export default CreateProjectDialog;