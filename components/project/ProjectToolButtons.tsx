"use client"

// A project's tools that open in a dialog: its time, its links, its intake
// forms, sharing it with a client and saving it as a template. One hook for
// the desktop header's menu and the phone's buttons, so neither layout lacks
// one. Time, rules and links are for members (a link is changed by the
// project's admins only, as the server says); the rest are for its admins.
//
// ?tool=time opens the project's time, so a link (the demo's landing for
// people leaving Toggl, a doc) can show logged hours rather than a header
// with a clock icon somewhere in it (?tool=access, who can change tasks;
// ?tool=links, from the links on the project's home). Only
// for someone it would open for; the parameter is dropped once used.

import { useCallback, useEffect, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { Button } from "@/components/ui/button"
import { useContainerCalendar } from "@/lib/calendar/useContainerCalendar"
import { Archive, Bell, Bookmark, Calendar, CalendarClock, ClipboardList, Clock, Globe, Hash, Layers, LayoutTemplate, Inbox, Link2, MoreHorizontal, Pencil, RotateCcw, ShieldCheck, Timer, Users, Workflow } from "@/lib/icons"
import type { WorkAccess } from "@/lib/work/types"
import { useArchiveProject } from "@/hooks/useArchiveProject"
import { useLatch } from "@/hooks/useLatch"
import { useProjectLinks } from "@/hooks/useProjectLinks"
import { useSlaView } from "@/hooks/useSlaView"
import axiosInstance from "@/lib/axiosInstance"
import { appMutate } from "@/lib/swrMutate"
import { GetEndpointUrl } from "@/services/endPoints"
import { useProjectCalls } from "@/hooks/useProjectCalls"
import { app_project_path } from "@/types/paths"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { NotificationLevelItems, notificationLevelLabel } from "@/components/Notification/notificationLevels"
import { lazyDialog } from "@/lib/lazy/lazyDialog"
import { useRemindMe } from "@/components/later/useRemindMe"

// The project's tools are dialogs nobody needs until they are asked for, so
// each is its own chunk, fetched on first open (the project route's script
// grew 80 KB with them in it, 11 Oct). Each comes through lazyDialog, which
// never suspends (a suspended chunk sent the whole page to the route's loading
// skeleton, and the list behind came back empty: components/task/lazyBoundary.test.ts),
// and says "Couldn't open …" when its chunk can't come, where next/dynamic threw
// to the page's error boundary (lib/lazy/overlayRegistryGuard). They start
// loading as soon as the menu's button or the time button is pointed at, so
// they open at once.
const ProjectFormsDialog = lazyDialog(() => import("@/components/project/ProjectFormsDialog").then((m) => m.ProjectFormsDialog), "the project's forms")
const ProjectShareDialog = lazyDialog(() => import("@/components/project/ProjectShareDialog").then((m) => m.ProjectShareDialog), "the project's sharing")
const ProjectTimeDialog = lazyDialog(() => import("@/components/project/ProjectTimeDialog").then((m) => m.ProjectTimeDialog), "the project's time")
const SaveAsTemplateDialog = lazyDialog(() => import("@/components/projectTemplates/SaveAsTemplateDialog").then((m) => m.SaveAsTemplateDialog), "the template form")
// The rules, the SLAs and triage come from one module, one lazy group (projectRuleDialogs), through one loader that
// the warm-up and the Triage tab call too: an import() of it inside a dynamic call and another outside rooted two
// groups (app/slaLazy.test).
export const loadRuleDialogs = () => import("@/components/project/projectRuleDialogs")
const ProjectRulesDialog = lazyDialog(() => loadRuleDialogs().then((m) => m.ProjectRulesDialog), "the project's rules")
const ProjectSlaDialog = lazyDialog(() => loadRuleDialogs().then((m) => m.ProjectSlaDialog), "the project's SLAs")
const TriageSettings = lazyDialog(() => loadRuleDialogs().then((m) => m.TriageSettings), "the triage settings")
const ProjectAccessDialog = lazyDialog(() => import("@/components/project/ProjectAccessDialog").then((m) => m.ProjectAccessDialog), "the project's access")
const ProjectKeyTypesDialog = lazyDialog(() => import("@/components/project/ProjectKeyTypesDialog").then((m) => m.ProjectKeyTypesDialog), "the project's key and types")
const ProjectLinksDialog = lazyDialog(() => import("@/components/project/ProjectLinksDialog").then((m) => m.ProjectLinksDialog), "the project's links")
const TemplatesDialog = lazyDialog(() => import("@/components/task/TaskTemplatesManager").then((m) => m.default), "the task templates")

/** Starts the menu's dialogs loading, so the one chosen opens without a wait. */
function warmTools() {
  void import("@/components/project/ProjectFormsDialog")
  void import("@/components/project/ProjectShareDialog")
  void import("@/components/projectTemplates/SaveAsTemplateDialog")
  void import("@/components/project/ProjectAccessDialog")
  void import("@/components/project/ProjectKeyTypesDialog")
  void import("@/components/project/ProjectLinksDialog")
  void loadRuleDialogs()
}
const warmTime = () => void import("@/components/project/ProjectTimeDialog")

type ToolKey = "time" | "rules" | "links" | "sla" | "forms" | "share" | "template" | "access" | "keys" | "templates" | "triage"
export interface ProjectTool {
  key: ToolKey
  label: string
  Icon: typeof Clock
  open: () => void
}

/**
 * The project's dialog tools, as data plus their dialogs: the phone draws them
 * as icon buttons (ProjectToolButtons), the desktop header lists them in its
 * "⋯" menu (ProjectActionsMenu). Either way the dialogs live outside the
 * trigger, so a menu closing does not take the dialog with it. `drawn`: shown
 * at once, no menu; else `look` when someone is about to.
 */
export function useProjectTools({ projectId, projectName, isAdmin, isMember, drawn = false }: { projectId: string; projectName?: string; isAdmin: boolean; isMember: boolean; drawn?: boolean }) {
  const [open, setOpen] = useState<ToolKey | null>(null)
  const params = useSearchParams()
  const router = useRouter()
  const pathname = usePathname()
  const asked = params?.get("tool")
  const allowed = isAdmin || isMember
  // SLAs (linear-24 W2): offered once the project's SLA settings came back, on or off; a guest's 403 offers none.
  // Read once the tools are looked at or ?tool=sla asks, never on the page's first load (CR-346 F1).
  const [pointed, setPointed] = useState(false)
  const look = useCallback(() => setPointed(true), [])
  const looked = useLatch(drawn || pointed || asked === "sla")
  const sla = useSlaView(projectId, allowed && looked)
  // What the lazy settings dialogs read and write through: their chunks import none of the shared core (app/slaLazy.test).
  const calls = useProjectCalls(projectId)
  useEffect(() => {
    // Waits for the project's info: until it says who this is, it's nobody.
    const opens = ((asked === "time" || asked === "rules" || asked === "links") && allowed) || (asked === "sla" && sla.read) || ((asked === "access" || asked === "triage") && isAdmin)
    if (!opens) return
    setOpen(asked as ToolKey)
    const rest = new URLSearchParams(params?.toString() ?? "")
    rest.delete("tool")
    const q = rest.toString()
    router.replace(q ? `${pathname}?${q}` : pathname, { scroll: false })
  }, [asked, allowed, isAdmin, sla.read, params, pathname, router])

  const set = (which: ToolKey) => (o: boolean) => setOpen(o ? which : null)
  // The project's links (basecamp-16): the home's strip reads the same list, so it is asked for once.
  const links = useProjectLinks(allowed ? projectId : undefined)
  // A dialog renders (and its chunk loads) from its first opening on.
  const [opened, setOpened] = useState<Set<ToolKey>>(() => new Set())
  useEffect(() => {
    if (open && !opened.has(open)) setOpened((s) => new Set(s).add(open))
  }, [open, opened])
  const was = (k: ToolKey) => open === k || opened.has(k)
  const tool = (key: ToolKey, label: string, Icon: typeof Clock): ProjectTool => ({ key, label, Icon, open: () => setOpen(key) })
  const tools: ProjectTool[] = !allowed ? [] : [
    tool("time", "Time logged on this project", Clock),
    tool("rules", "Rules that run work", Workflow),
    tool("links", "Links", Link2),
    ...(sla.read ? [tool("sla", "SLAs", Timer)] : []),
    ...(isAdmin ? [
      tool("forms", "Intake forms", ClipboardList),
      tool("share", "Share with a client", Globe),
      tool("template", "Save as a template", LayoutTemplate),
      tool("access", "Who can change tasks", ShieldCheck),
      // Triage (linear-21 H3): its admins switch it here, since the tab is drawn only while it is on.
      tool("triage", "Triage", Inbox),
      tool("keys", "Key and types", Hash),
      tool("templates", "Task templates", Layers),
    ] : []),
  ]
  const dialogs = !allowed ? null : (
    <>
      {was("time") && <ProjectTimeDialog projectId={projectId} projectName={projectName} isAdmin={isAdmin} open={open === "time"} onOpenChange={set("time")} />}
      {open === "rules" && <ProjectRulesDialog projectId={projectId} onClose={() => setOpen(null)} />}
      {open === "links" && <ProjectLinksDialog projectId={projectId} links={links} onClose={() => setOpen(null)} />}
      {isAdmin && was("forms") && <ProjectFormsDialog projectId={projectId} open={open === "forms"} onOpenChange={set("forms")} />}
      {isAdmin && was("share") && <ProjectShareDialog projectId={projectId} open={open === "share"} onOpenChange={set("share")} />}
      {isAdmin && was("template") && <SaveAsTemplateDialog projectId={projectId} projectName={projectName} open={open === "template"} onOpenChange={set("template")} />}
      {sla.read && was("sla") && <ProjectSlaDialog projectId={projectId} calls={calls} open={open === "sla"} onOpenChange={set("sla")} />}
      {isAdmin && was("access") && <ProjectAccessDialog projectId={projectId} calls={calls} open={open === "access"} onOpenChange={set("access")} />}
      {isAdmin && was("triage") && <TriageSettings projectId={projectId} calls={calls} open={open === "triage"} onOpenChange={set("triage")} />}
      {isAdmin && was("keys") && <ProjectKeyTypesDialog projectId={projectId} open={open === "keys"} onOpenChange={set("keys")} />}
      {open === "templates" && <TemplatesDialog http={axiosInstance} projectId={projectId} onClose={() => setOpen(null)} />}
    </>
  )
  return { allowed, tools, dialogs, look }
}

export function ProjectToolButtons(props: { projectId: string; projectName?: string; isAdmin: boolean; isMember: boolean }) {
  const { allowed, tools, dialogs } = useProjectTools({ ...props, drawn: true })
  if (!allowed) return null
  return (
    <>
      {tools.map(({ key, label, Icon, open }) => (
        <Button key={key} size="icon" variant="ghost" className="h-11 w-11" aria-label={label} title={label} onClick={open}>
          <Icon className="h-4 w-4" />
        </Button>
      ))}
      {dialogs}
    </>
  )
}

/**
 * The desktop project header's tools: the project's time stays a button (it is
 * the one people come for, and links and the journey audit open it by name),
 * and everything else is one "⋯" menu: forms, sharing, saving as a template,
 * then renaming the project and its members for its admins. Seven unlabelled
 * icons in a row read as a toolbar nobody could parse; in a menu each one has
 * its name.
 */
/** A row the menu's caller adds after the project's tools. */
export interface ProjectMenuExtra {
  key: string
  label: string
  /** A short value on the row's right ("All messages"). */
  detail?: string
  Icon: React.ComponentType<{ className?: string }>
  onSelect: () => void
}

export function ProjectActionsMenu({
  projectId,
  projectName,
  isAdmin,
  isMember,
  access,
  onRename,
  onMembers,
  compact = false,
  extra,
  archived = false,
  notifications,
}: {
  projectId: string
  projectName?: string
  isAdmin: boolean
  isMember: boolean
  /** What the server says the reader may do; else isAdmin. */
  access?: WorkAccess
  onRename?: () => void
  onMembers?: () => void
  /** Archived: its admins see Restore project in place of Archive project. */
  archived?: boolean
  /** The person's notification level and how to change it: a Notifications item whose levels are picked, not cycled. */
  notifications?: { level: string; onChoose: (level: string) => void }
  /** The phone: every tool in the one menu (work.md W53), none as a bare icon. */
  compact?: boolean
  /**
   * More rows after the tools (the phone's notifications, rename and
   * members, which the top bar's own "⋯" sheet held until the two met).
   */
  extra?: ProjectMenuExtra[]
}) {
  const manage = access?.manage ?? isAdmin
  const people = access?.manage_people ?? isAdmin
  const calendar = useContainerCalendar("project", projectId)
  const archives = access?.archive ?? isAdmin
  const { allowed, tools: allTools, dialogs, look } = useProjectTools({ projectId, projectName, isAdmin: manage, isMember })
  // The SLAs entry waits for the SLA settings: asked as a pointer or the focus comes (code warmed too), or it opens.
  const warm = () => (warmTools(), look())
  const tools = allowed ? allTools : []
  // Archive from the project itself (PTC-13); it was only on the team's page
  // and the phone's long press. An archived project leaves the person's
  // projects, so they go back to them.
  const router = useRouter()
  const { archive, restore } = useArchiveProject()
  const archiveIt = () =>
    archive(projectId, {
      name: projectName,
      done: () => {
        void appMutate(GetEndpointUrl.SelfProfile)
        router.push(app_project_path)
      },
    })
  // The page reads "archived" from the project's own answer: read it again.
  const restoreIt = () =>
    restore(projectId, {
      name: projectName,
      done: () => {
        void appMutate(GetEndpointUrl.SelfProfile)
        void appMutate(`${GetEndpointUrl.GetProjectInfo}/${projectId}`)
      },
    })
  // Later (linear-45 #1), the member's own.
  const mine = isMember || isAdmin
  const later = useRemindMe({ itemType: "project", itemId: projectId, link: `${app_project_path}/${projectId}`, title: projectName ?? "" })
  if (!allowed && !extra?.length) return null
  // Sharing with a client is a word in the header bar (design v3, work.md
  // W16); the time button is the clock beside it; the rest is one menu.
  const share = compact ? undefined : tools.find((t) => t.key === "share")
  const listed = tools.filter((t) => t.key !== "share" || compact)
  const first = compact ? undefined : listed[0]
  const rest = compact ? listed : listed.slice(1)
  return (
    <>
      {share && (
        <Button size="sm" variant="ghost" className="text-ui-sm" onClick={share.open}>
          <Link2 className="size-3.5" />
          Share
        </Button>
      )}
      {first && (
        <Button size="icon-sm" variant="ghost" aria-label={first.label} title={first.label} onClick={first.open} onPointerEnter={warmTime} onFocus={warmTime}>
          <first.Icon className="size-4" />
        </Button>
      )}
      {(rest.length > 0 || manage || people || archives || mine || !!extra?.length || !!notifications) && (<>
      {/* Not modal: an item opens a dialog, and a modal menu closing over it
          can leave the page unclickable. */}
      <DropdownMenu modal={false} onOpenChange={(o) => o && look()}>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant="ghost" aria-label="Project actions" title="Project actions" onPointerEnter={warm} onFocus={warm}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          {rest.map(({ key, label, Icon, open }) => (
            <DropdownMenuItem key={key} onSelect={open}>
              <Icon className="h-4 w-4 text-muted-foreground" />
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={() => void calendar.open()} disabled={calendar.busy}>
            <Calendar className="h-4 w-4 text-muted-foreground" />
            Project calendar
          </DropdownMenuItem>
          {(manage || people) && onRename && onMembers && (
            <>
              {rest.length > 0 && <DropdownMenuSeparator />}
              {manage && <DropdownMenuItem onSelect={onRename}>
                <Pencil className="h-4 w-4 text-muted-foreground" />
                Edit project name
              </DropdownMenuItem>}
              {people && <DropdownMenuItem onSelect={onMembers}>
                <Users className="h-4 w-4 text-muted-foreground" />
                Manage project members
              </DropdownMenuItem>}
            </>
          )}
          {mine && (
            <>
              {rest.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem onSelect={later.toggle}>
                <Bookmark className="h-4 w-4 text-muted-foreground" />
                {later.saved ? "Saved for later" : "Save for later"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={later.remindMe}>
                <CalendarClock className="h-4 w-4 text-muted-foreground" />
                Remind me…
              </DropdownMenuItem>
            </>
          )}
          {notifications && (
            <>
              {rest.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>
                  <Bell className="h-4 w-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">Notifications</span>
                  <span className="shrink-0 text-meta text-ink-3">{notificationLevelLabel(notifications.level)}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-64">
                  <NotificationLevelItems level={notifications.level} onChoose={notifications.onChoose} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            </>
          )}
          {extra?.length ? (
            <>
              {(rest.length > 0 || !!notifications) && <DropdownMenuSeparator />}
              {extra.map(({ key, label, detail, Icon, onSelect }) => (
                <DropdownMenuItem key={key} onSelect={onSelect}>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{label}</span>
                  {detail ? <span className="shrink-0 text-meta text-ink-3">{detail}</span> : null}
                </DropdownMenuItem>
              ))}
            </>
          ) : null}
          {/* What takes the project away is alone, and last (design v3, mobile C7). */}
          {archives && (
            <>
              <DropdownMenuSeparator />
              {archived ? (
                <DropdownMenuItem onSelect={restoreIt}>
                  <RotateCcw className="h-4 w-4 text-muted-foreground" />
                  Restore project
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={archiveIt} variant="destructive">
                  <Archive className="h-4 w-4" />
                  Archive project…
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      </>)}
      {dialogs}
      {later.picker}
    </>
  )
}
